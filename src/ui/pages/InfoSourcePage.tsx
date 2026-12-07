import { useId, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import type { AdviceSettings } from '../../domain/advice/AdviceSettings';
import type { AudienceKeywords } from '../../domain/info/AudienceKeywords';
import type { InfoEntry } from '../../domain/info/InfoEntry';
import type { InfoLibrary } from '../../domain/info/InfoLibrary';
import type { LocalDate } from '../../domain/shared/LocalDate';
import { BottomActionBar } from '../components/BottomActionBar';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { PencilIcon, TrashIcon } from '../components/icons';
import type { ItemDraft } from '../../application/ChecklistService';
import { InfoItemAddSheet, type InfoItemAddRequest } from '../components/InfoItemAddSheet';
import type { ItemEditorValues } from '../components/ItemEditorSheet';
import { PageHeader } from '../components/PageHeader';
import { StatusMessage } from '../components/StatusMessage';
import { infoLine } from '../format/adviceFormat';
import { errorMessage } from '../format/errorMessage';
import { entryCountText, METHOD_LABELS, periodText, shortDateText, sourceByText, undatedLabel } from '../format/infoFormat';
import { addedOnlyOnNotice, checklistTargetDay } from '../format/weekdays';
import { ListToggles } from '../components/ListToggles';
import { useAdviceSettings } from '../hooks/useAdvice';
import { useChecklists } from '../hooks/useChecklists';
import { useInfoLibrary } from '../hooks/useInfoLibrary';
import { useLeaveWhenSourceGone } from '../hooks/useLeaveWhenSourceGone';
import { useMemberNames } from '../hooks/useMemberNames';
import { useNow } from '../hooks/useNow';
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

/**
 * 「この先1週間の情報に出す」（design-advice.md 5.5・Q-A41）。既定はオフ。世帯で共有。
 * リストの数によらず出す
 */
function UpcomingCard({ settings, sourceId }: { settings: AdviceSettings; sourceId: string }) {
  const { advice } = useServices();
  const inputId = useId();
  const [error, setError] = useState<string | null>(null);
  return (
    <section className="card" aria-labelledby="source-upcoming-title">
      <h2 id="source-upcoming-title" className="card__title">
        この先1週間の情報
      </h2>
      {error && (
        <p className="form-error form-error--block" role="alert">
          {error}
        </p>
      )}
      <label className="switch-row" htmlFor={inputId}>
        <span className="switch-row__label">この先1週間の情報に出す</span>
        <input
          id={inputId}
          type="checkbox"
          role="switch"
          className="switch"
          checked={settings.showsUpcoming(sourceId)}
          onChange={(e) => {
            setError(null);
            advice.settings.setUpcomingShown(sourceId, e.currentTarget.checked).catch((err: unknown) => setError(errorMessage(err)));
          }}
        />
      </label>
      <p className="card__text">
        オンにすると、準備OKのときのシートの「この先1週間の情報」に、この資料の日付のある項目を出します。前もって準備が要る行事のある資料（おたより・行事予定など）におすすめです。
      </p>
    </section>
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
  const { advice, shared, checklistService } = useServices();
  const navigate = useNavigate();
  const names = useMemberNames();
  const settings = useAdviceSettings();
  const lists = useChecklists();
  const now = useNow();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // 前もって今回だけの持ち物に足す（design.md 5.10・Q21）。情報から持ち物を追加するシート（design-advice.md 5.2・Q-A43）と
  // 追加先のリスト、足したあとの知らせ
  const [infoAdd, setInfoAdd] = useState<InfoItemAddRequest | null>(null);
  const [addListId, setAddListId] = useState<string | null>(null);
  const [added, setAdded] = useState<{ names: readonly string[]; date: LocalDate; listName: string } | null>(null);
  const source = library.source(sourceId);
  if (source === null) return null;
  const entries = library.entriesOf(sourceId);
  const by = sourceByText(source, names);
  // 対象日（12時前は今日、12時以降は明日）より前の日付の項目には「持ち物に追加」を付けない
  const day = checklistTargetDay(now).date;
  const allLists = lists.status === 'ready' ? lists.data : [];
  // 追加先が相手に消されていたら1つ目のリストにする
  const addList = allLists.find((l) => l.id === addListId) ?? allLists[0] ?? null;

  const openAdd = (entry: InfoEntry, date: LocalDate) => {
    // 最初に選ぶのは、この資料を使うリストの1つ目（無ければ1つ目のリスト）
    const first = allLists.find((l) => settings?.usesSource(sourceId, l.id) ?? true) ?? allLists[0];
    if (first === undefined) return;
    setAddListId(first.id);
    setAdded(null);
    setInfoAdd({ entry: { heading: entry.heading, content: entry.content }, date });
  };

  // リストが1つも無くなっていたら、見つからないエラーをシートに出す
  const addListIdNow = () => addList?.id ?? addListId ?? '';

  const addOne = async (values: ItemEditorValues) => {
    await checklistService.addItem(addListIdNow(), values.name, values.quantity, values.icon, values.weekdays, values.onlyOn);
  };

  const addMany = async (drafts: ItemDraft[]) => {
    await checklistService.addItems(addListIdNow(), drafts);
  };

  const reportAdded = (names: readonly string[], date: LocalDate) => {
    if (addList !== null) setAdded({ names, date, listName: addList.name });
  };

  return (
    <div className="page page--with-bar">
      <PageHeader title={source.title} back={{ parent: '/info', label: '一覧' }} />
      <main className="page__content">
        {added !== null && (
          <p className="notice" role="status">
            {addedOnlyOnNotice(added, now)}
          </p>
        )}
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

        {settings !== null && <UpcomingCard settings={settings} sourceId={sourceId} />}

        {groupByDate(entries).map((g) => (
          <section key={g.key} className="info-group" aria-label={g.label}>
            <h2 className="section-title">{g.label}</h2>
            <ul className="info-entries">
              {g.entries.map((e) => (
                <EntryRow
                  key={e.id}
                  entry={e}
                  audience={settings?.audience ?? null}
                  onAdd={allLists.length > 0 && e.date !== null && e.date.compareTo(day) >= 0 ? openAdd : undefined}
                />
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

      <InfoItemAddSheet
        request={infoAdd}
        targetDay={day}
        checklist={addList}
        onClose={() => setInfoAdd(null)}
        onAddOne={addOne}
        onAddMany={addMany}
        onAdded={reportAdded}
        listChoice={
          addList === null
            ? undefined
            : { lists: allLists.map((l) => ({ id: l.id, name: l.name })), selectedId: addList.id, onChange: setAddListId }
        }
      />
    </div>
  );
}

function EntryRow({
  entry,
  audience,
  onAdd,
}: {
  entry: InfoEntry;
  audience: AudienceKeywords | null;
  /** 「持ち物に追加」（日付が対象日以降の項目だけ。design.md 5.10・Q21） */
  onAdd?: ((entry: InfoEntry, date: LocalDate) => void) | undefined;
}) {
  // 自分向けの語での絞り込みで表示されない項目は薄く出す
  const excluded = audience !== null && !audience.isTargetOf(entry.targets);
  const date = entry.date;
  const addable = onAdd !== undefined && date !== null;
  return (
    <li className={`info-entry${excluded ? ' info-entry--excluded' : ''}${addable ? ' info-entry--addable' : ''}`}>
      <div className="info-entry__body">
        <div className="info-entry__head">
          {entry.date === null && <span className="badge">{undatedLabel(entry)}</span>}
          {entry.heading !== '' && <span className="info-entry__heading">{entry.heading}</span>}
          {entry.targets.length > 0 && <span className="info-entry__targets">対象：{entry.targets.join('、')}</span>}
          {excluded && <span className="badge badge--muted">対象外</span>}
        </div>
        <p className="info-entry__content">{entry.content}</p>
      </div>
      {addable && (
        <button
          type="button"
          className="button button--secondary info-entry__add"
          onClick={() => onAdd(entry, date)}
          aria-label={`「${infoLine(entry)}」を持ち物に追加`}
        >
          持ち物に追加
        </button>
      )}
    </li>
  );
}
