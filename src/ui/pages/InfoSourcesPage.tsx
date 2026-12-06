import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import type { Advice } from '../../domain/advice/Advice';
import type { AdviceChecklistRef, AdviceForList } from '../../application/advice/AdviceService';
import { dayLabelText } from '../../domain/advice/targetDate';
import type { InfoSource } from '../../domain/info/InfoSource';
import { BottomActionBar } from '../components/BottomActionBar';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { ChevronRightIcon, PlusIcon, TrashIcon } from '../components/icons';
import { PageHeader } from '../components/PageHeader';
import { StatusMessage } from '../components/StatusMessage';
import { adviceHeading, targetDayText } from '../format/adviceFormat';
import { errorMessage } from '../format/errorMessage';
import { formatTime } from '../format/formatRelativeDateTime';
import { entryCountText, periodText, sourceByText } from '../format/infoFormat';
import { useChecklists } from '../hooks/useChecklists';
import { LastLoaded } from '../hooks/lastLoaded';
import { useInfoLibrary } from '../hooks/useInfoLibrary';
import { useMemberNames } from '../hooks/useMemberNames';
import { useNavNotice } from '../hooks/useNavNotice';
import { FORWARD } from '../navigation';
import { useServices } from '../ServiceContext';

/** S8 登録情報の一覧（design-advice.md 5.5）。共有モードでは世帯の資料 */
export function InfoSourcesPage() {
  const { advice, shared } = useServices();
  const state = useInfoLibrary();
  const names = useMemberNames();
  const notice = useNavNotice('infoNotice');
  const [deleting, setDeleting] = useState<InfoSource | null>(null);

  return (
    <div className="page page--with-bar">
      <PageHeader title="登録情報" back={{ parent: '/settings', label: '設定' }} />
      <main className="page__content">
        {notice === 'deleted' && (
          <p className="notice" role="status">
            この資料は削除されました
          </p>
        )}
        <AdviceRegenerationSection
          latestUpdate={state.status === 'ready' ? latestUpdateOf(state.data.sources()) : null}
        />

        <section aria-labelledby="sources-title">
          <h2 id="sources-title" className="section-title">
            登録した資料
          </h2>
          {state.status === 'loading' && <div aria-busy="true" />}
          {state.status === 'error' && <StatusMessage>{errorMessage(state.error)}</StatusMessage>}
          {state.status === 'ready' &&
            (state.data.isEmpty ? (
              <div className="empty-state">
                <p className="empty-state__title">まだ登録がありません</p>
                <p>おたよりや献立表などの PDF・写真を登録しましょう</p>
              </div>
            ) : (
              <ul className="info-sources">
                {state.data.sources().map((s) => {
                  const by = sourceByText(s, names);
                  return (
                    <li key={s.id} className="info-source-row">
                      <Link to={`/info/${s.id}`} state={FORWARD} className="info-source-row__link">
                        <span className="info-source-row__title">{s.title}</span>
                        <span className="info-source-row__meta">
                          {periodText(s.period)}・{entryCountText(state.data.entriesOf(s.id))}
                        </span>
                        {by !== null && <span className="info-source-row__meta">{by}</span>}
                        <ChevronRightIcon className="info-source-row__chevron" />
                      </Link>
                      <button
                        type="button"
                        className="icon-button info-source-row__delete"
                        aria-label={`「${s.title}」を削除`}
                        onClick={() => setDeleting(s)}
                      >
                        <TrashIcon />
                      </button>
                    </li>
                  );
                })}
              </ul>
            ))}
        </section>
      </main>

      <BottomActionBar>
        <Link to="/info/new" state={FORWARD} className="button button--primary">
          <PlusIcon />
          登録
        </Link>
      </BottomActionBar>

      <ConfirmDialog
        open={deleting !== null}
        title={`「${deleting?.title ?? ''}」を削除しますか？`}
        message={shared ? '夫婦どちらの画面からも消えます。' : '登録した項目もすべて消えます。'}
        confirmLabel="削除"
        danger
        onConfirm={async () => {
          if (deleting !== null) await advice.library.delete(deleting.id);
          setDeleting(null);
        }}
        onCancel={() => setDeleting(null)}
      />
    </div>
  );
}

/** 一番新しい資料の登録・更新日時 */
function latestUpdateOf(sources: readonly InfoSource[]): Date | null {
  const times = sources.map((s) => s.updatedAt.getTime());
  return times.length === 0 ? null : new Date(Math.max(...times));
}

type AdviceListState =
  | { status: 'loading' }
  | { status: 'ready'; rows: AdviceForList[] }
  | { status: 'error'; error: unknown };

/** 最後に読めたアドバイスの一覧（アドバイスのサービスとリストの一覧ごと）。開き直したときは前の一覧をすぐ出す */
const lastRows = new LastLoaded<object, AdviceForList[]>();

/**
 * 対象日に作ったアドバイスの一覧と作り直し（design-advice.md 5.5、Q-A16）。
 * 対象日はリストごと（お休みの日を飛ばすと変わる。Q-A38）。まだ作っていないリストは出さない。リスト・対象日ごとに上限まで
 */
function AdviceRegenerationSection({ latestUpdate }: { latestUpdate: Date | null }) {
  const { advice } = useServices();
  const lists = useChecklists();
  const [target, setTarget] = useState<{ id: string; name: string; count: number; day: string } | null>(null);
  const refs = lists.status === 'ready' ? lists.data.map((l) => ({ id: l.id, name: l.name })) : null;
  const refsKey = refs === null ? null : JSON.stringify(refs);
  const [loaded, setState] = useState<AdviceListState>({ status: 'loading' });
  // 読み直すまでは、前に読めた一覧を出す（リストの一覧がそろってから探す）
  const last = loaded.status === 'loading' && refsKey !== null ? lastRows.peek(advice.advice, refsKey) : null;
  const state: AdviceListState = last === null ? loaded : { status: 'ready', rows: last };

  useEffect(() => {
    if (refsKey === null) return;
    const checklists = JSON.parse(refsKey) as AdviceChecklistRef[];
    let alive = true;
    let generation = 0;
    const load = () => {
      const current = ++generation;
      lastRows.load(advice.advice, () => advice.advice.listForTargets(checklists), refsKey).then(
        (rows) => {
          if (alive && current === generation) setState({ status: 'ready', rows });
        },
        (error: unknown) => {
          if (alive && current === generation) setState({ status: 'error', error });
        },
      );
    };
    load();
    const off = advice.advice.subscribe(load);
    return () => {
      alive = false;
      off();
    };
  }, [advice, refsKey]);

  if (state.status === 'error') return null;
  // 読み込むまでも枠を出しておく（あとから節が出て、下の「登録した資料」がずれないように。design-advice.md 5.5）
  if (state.status === 'loading') {
    return (
      <section className="card" aria-labelledby="regenerate-title" aria-busy="true">
        <h2 id="regenerate-title" className="card__title">
          アドバイス
        </h2>
        <p className="card__text card__text--muted regen-status">読み込み中…</p>
      </section>
    );
  }
  const limit = advice.advice.regenerationLimit;
  const made = state.rows.flatMap((r) => (r.advice === null ? [] : [{ ...r, advice: r.advice }]));
  const nameOf = (a: Advice) => refs?.find((l) => l.id === a.checklistId)?.name ?? a.basis.listName;
  // 対象日がすべてのリストで同じなら見出しに出し、違えば行ごとに出す
  const first = state.rows[0];
  const sameDay = first !== undefined && state.rows.every((r) => r.date.equals(first.date) && r.dayLabel === first.dayLabel);
  // 資料を登録・直したあとに作ったアドバイスでなければ、作り直しを案内する
  const showHint = latestUpdate !== null && made.some((r) => r.advice.generatedAt.getTime() < latestUpdate.getTime());

  return (
    <section className="card" aria-labelledby="regenerate-title">
      <h2 id="regenerate-title" className="card__title">
        {sameDay ? adviceHeading(first.date, first.dayLabel) : 'アドバイス'}
      </h2>
      {showHint && <p className="card__text info-hint">登録した情報をアドバイスに反映するには作り直してください</p>}
      {made.length === 0 ? (
        <p className="card__text regen-status">まだ作っていません（準備OKになると作ります）</p>
      ) : (
        <ul className="advice-rows">
          {made.map(({ advice: a, date, dayLabel }) => {
            const left = limit - a.regenerationCount;
            const name = nameOf(a);
            const day = targetDayText(date, dayLabel);
            return (
              <li key={a.checklistId} className="advice-row">
                <div className="advice-row__body">
                  <span className="advice-row__name">{name}</span>
                  <span className="advice-row__text">{a.sections[0]?.text ?? ''}</span>
                  <span className="advice-row__meta">
                    {!sameDay && `${day}・`}
                    {formatTime(a.generatedAt)} 作成・作り直し {a.regenerationCount}/{limit}
                  </span>
                </div>
                <button
                  type="button"
                  className="button button--secondary advice-row__button"
                  disabled={left <= 0}
                  onClick={() => setTarget({ id: a.checklistId, name, count: left, day: dayLabelText(dayLabel) })}
                >
                  作り直す
                </button>
                {left <= 0 && <span className="advice-row__meta">今日はこれ以上作り直せません</span>}
              </li>
            );
          })}
        </ul>
      )}
      <ConfirmDialog
        open={target !== null}
        title={`${target?.name ?? ''}の${target?.day ?? ''}のアドバイスを作り直しますか？`}
        message={`天気と登録情報を取り直して作ります（今日あと${target?.count ?? 0}回）。`}
        confirmLabel="作り直す"
        onConfirm={async () => {
          if (target !== null) await advice.advice.regenerate({ id: target.id, name: target.name });
          setTarget(null);
        }}
        onCancel={() => setTarget(null)}
      />
    </section>
  );
}
