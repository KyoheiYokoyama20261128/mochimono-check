import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import type { AudienceKeywords } from '../../domain/info/AudienceKeywords';
import type { InfoEntry } from '../../domain/info/InfoEntry';
import type { InfoLibrary } from '../../domain/info/InfoLibrary';
import { BottomActionBar } from '../components/BottomActionBar';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { PencilIcon, TrashIcon } from '../components/icons';
import { PageHeader } from '../components/PageHeader';
import { StatusMessage } from '../components/StatusMessage';
import { errorMessage } from '../format/errorMessage';
import { entryCountText, METHOD_LABELS, periodText, shortDateText, sourceByText, undatedLabel } from '../format/infoFormat';
import { ListToggles } from '../components/ListToggles';
import { useAdviceSettings } from '../hooks/useAdvice';
import { useChecklists } from '../hooks/useChecklists';
import { useInfoLibrary } from '../hooks/useInfoLibrary';
import { useLeaveWhenSourceGone } from '../hooks/useLeaveWhenSourceGone';
import { useMemberNames } from '../hooks/useMemberNames';
import { FORWARD } from '../navigation';
import { useServices } from '../ServiceContext';

/** S10 資料の中身（参照。design-advice.md 5.5） */
export function InfoSourcePage() {
  const { id = '' } = useParams();
  const state = useInfoLibrary();
  const leaving = useLeaveWhenSourceGone(id, state);
  if (leaving) return <div className="page" aria-busy="true" />;
  if (state.status === 'loading') return <div className="page" aria-busy="true" />;
  if (state.status === 'error') return <Fallback text={errorMessage(state.error)} />;
  if (state.data.find(id) === null) return <Fallback text="この資料は見つかりません" />;
  return <SourceView library={state.data} sourceId={id} />;
}

function Fallback({ text }: { text: string }) {
  return (
    <div className="page">
      <PageHeader title="登録情報" back={{ parent: '/info', label: '一覧' }} />
      <main className="page__content">
        <StatusMessage>{text}</StatusMessage>
      </main>
    </div>
  );
}

/** 日付ごとのまとまり（日付なしは最後） */
function groupByDate(entries: readonly InfoEntry[]): { key: string; label: string; entries: InfoEntry[] }[] {
  const groups: { key: string; label: string; entries: InfoEntry[] }[] = [];
  for (const e of entries) {
    const key = e.date?.toString() ?? 'none';
    let g = groups.find((x) => x.key === key);
    if (g === undefined) {
      g = { key, label: e.date === null ? '日付なし' : shortDateText(e.date), entries: [] };
      groups.push(g);
    }
    g.entries.push(e);
  }
  return groups;
}

function SourceView({ library, sourceId }: { library: InfoLibrary; sourceId: string }) {
  const { advice, shared } = useServices();
  const navigate = useNavigate();
  const names = useMemberNames();
  const settings = useAdviceSettings();
  const lists = useChecklists();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const source = library.source(sourceId);
  if (source === null) return null;
  const entries = library.entriesOf(sourceId);
  const by = sourceByText(source, names);

  return (
    <div className="page page--with-bar">
      <PageHeader title={source.title} back={{ parent: '/info', label: '一覧' }} />
      <main className="page__content">
        <section className="card info-summary" aria-label="資料の情報">
          <p className="card__text">
            {periodText(source.period)}・{entryCountText(entries)}
          </p>
          <p className="card__text info-summary__meta">
            {METHOD_LABELS[source.method]}
            {source.fileName !== null && `（${source.fileName}）`}
            {by !== null && `・${by}`}
          </p>
        </section>

        {/* リストが2つ以上あるときだけ、この資料を使うリストを選べる（Q-A29） */}
        {settings !== null && lists.status === 'ready' && lists.data.length >= 2 && (
          <section className="card" aria-labelledby="source-lists-title">
            <h2 id="source-lists-title" className="card__title">
              この資料を使うリスト
            </h2>
            <p className="card__text">オフにしたリストのアドバイスには、この資料を使いません。</p>
            {error && (
              <p className="form-error form-error--block" role="alert">
                {error}
              </p>
            )}
            <ListToggles
              label="この資料を使うリスト"
              lists={lists.data}
              isOn={(listId) => settings.usesSource(sourceId, listId)}
              onToggle={(listId, on) => {
                setError(null);
                advice.settings.setSourceUsed(sourceId, listId, on).catch((e: unknown) => setError(errorMessage(e)));
              }}
            />
          </section>
        )}

        {groupByDate(entries).map((g) => (
          <section key={g.key} className="info-group" aria-label={g.label}>
            <h2 className="section-title">{g.label}</h2>
            <ul className="info-entries">
              {g.entries.map((e) => (
                <EntryRow key={e.id} entry={e} audience={settings?.audience ?? null} />
              ))}
            </ul>
          </section>
        ))}
      </main>

      <BottomActionBar>
        <button type="button" className="button button--danger-outline" onClick={() => setConfirming(true)}>
          <TrashIcon />
          削除
        </button>
        {advice.importer.canRead && (
          <Link to={`/info/${sourceId}/replace`} state={FORWARD} className="button button--secondary">
            差し替え
          </Link>
        )}
        <Link to={`/info/${sourceId}/edit`} state={FORWARD} className="button button--primary">
          <PencilIcon />
          直す
        </Link>
      </BottomActionBar>

      <ConfirmDialog
        open={confirming}
        title={`「${source.title}」を削除しますか？`}
        message={shared ? '夫婦どちらの画面からも消えます。' : '登録した項目もすべて消えます。'}
        confirmLabel="削除"
        danger
        onConfirm={async () => {
          await advice.library.delete(sourceId);
          setConfirming(false);
          void navigate('/info', { replace: true });
        }}
        onCancel={() => setConfirming(false)}
      />
    </div>
  );
}

function EntryRow({ entry, audience }: { entry: InfoEntry; audience: AudienceKeywords | null }) {
  // 自分向けの語での絞り込みで表示されない項目は薄く出す
  const excluded = audience !== null && !audience.isTargetOf(entry.targets);
  return (
    <li className={`info-entry${excluded ? ' info-entry--excluded' : ''}`}>
      <div className="info-entry__head">
        {entry.date === null && <span className="badge">{undatedLabel(entry)}</span>}
        {entry.heading !== '' && <span className="info-entry__heading">{entry.heading}</span>}
        {entry.targets.length > 0 && <span className="info-entry__targets">対象：{entry.targets.join('、')}</span>}
        {excluded && <span className="badge badge--muted">対象外</span>}
      </div>
      <p className="info-entry__content">{entry.content}</p>
    </li>
  );
}
