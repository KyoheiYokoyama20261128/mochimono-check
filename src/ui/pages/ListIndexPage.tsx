import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import type { Checklist } from '../../domain/checklist/Checklist';
import { NewerDataVersionError, type SkippedDataReport } from '../../domain/checklist/ChecklistRepository';
import { BottomActionBar } from '../components/BottomActionBar';
import { CreateChecklistSheet } from '../components/CreateChecklistSheet';
import { CheckCircleIcon, ChevronRightIcon, GearIcon, PlusIcon } from '../components/icons';
import { LastCheckedLabel } from '../components/LastCheckedLabel';
import { PageHeader } from '../components/PageHeader';
import { StatusMessage } from '../components/StatusMessage';
import { errorMessage } from '../format/errorMessage';
import { memberNameOf } from '../format/formatCheckCaption';
import { formatRemainingItems } from '../format/remainingItems';
import { checklistTargetDay, noItemsOnDayText } from '../format/weekdays';
import { useChecklists } from '../hooks/useChecklists';
import { useMemberNames } from '../hooks/useMemberNames';
import { useNow } from '../hooks/useNow';
import { FORWARD, type NavState } from '../navigation';
import { useServices } from '../ServiceContext';

/** S1 リスト一覧 */
export function ListIndexPage() {
  const { checklistService } = useServices();
  const state = useChecklists();
  const now = useNow();
  const names = useMemberNames();
  const navigate = useNavigate();
  const [creating, setCreating] = useState(false);
  const location = useLocation();
  const navState = location.state as NavState | null;
  // 復元件数は履歴の state で受け取り、画面の state に移してから履歴からは消す
  // （戻る・再読み込みで「復元しました」がまた出ないように）
  const [restoredCount] = useState(() => navState?.restoredCount);
  useEffect(() => {
    if (navState?.restoredCount === undefined) return;
    void navigate(location.pathname, { replace: true, state: { ...navState, restoredCount: undefined } satisfies NavState });
  }, [navState, location.pathname, navigate]);
  const [skipped, setSkipped] = useState<SkippedDataReport | null>(null);
  const loaded = state.status === 'ready';

  // 読み込みで壊れたデータを読み飛ばしていたら一度だけ知らせる（design.md 5.2）
  useEffect(() => {
    if (!loaded) return;
    // 報告は1回しか取れないので、StrictMode の再実行で null が返っても前の結果を消さない
    void checklistService.takeSkippedDataReport().then((report) => {
      if (report) setSkipped(report);
    });
  }, [loaded, checklistService]);

  const created = (checklist: Checklist) => {
    setCreating(false);
    // 空のリストのチェック画面を見せても意味がないので、持ち物の編集へ（完了でチェック画面に置き換わる）
    void navigate(`/lists/${checklist.id}/edit`, { state: { replaceWithParent: true } satisfies NavState });
  };

  return (
    <div className="page page--with-bar">
      <PageHeader
        title="持ち物チェック"
        action={
          <Link to="/settings" state={FORWARD} className="header-button header-button--icon" aria-label="アプリの設定">
            <GearIcon />
          </Link>
        }
      />
      <main className="page__content">
        {restoredCount !== undefined && (
          <p className="notice" role="status">
            バックアップから{restoredCount}件のリストを復元しました
          </p>
        )}
        {skipped && (
          <p className="notice notice--warning" role="status">
            {skipped.backedUp ? '読み込めないデータがありました（バックアップ済み）' : '読み込めないデータがありました'}
          </p>
        )}
        {state.status === 'loading' && <div aria-busy="true" />}
        {state.status === 'error' && (
          <StatusMessage>
            <p>{errorMessage(state.error)}</p>
            {state.error instanceof NewerDataVersionError && (
              <button type="button" className="button button--primary" onClick={() => window.location.reload()}>
                再読み込み
              </button>
            )}
          </StatusMessage>
        )}
        {state.status === 'ready' &&
          (state.data.length === 0 ? (
            <div className="empty-state">
              <p className="empty-state__title">リストがまだありません</p>
              <p>「保育園」「旅行」など、持ち物のリストを作りましょう</p>
            </div>
          ) : (
            <ul className="card-list" aria-label="リスト">
              {state.data.map((checklist) => (
                <li key={checklist.id}>
                  <ChecklistCard checklist={checklist} now={now} names={names} />
                </li>
              ))}
            </ul>
          ))}
      </main>

      <BottomActionBar>
        <button type="button" className="button button--primary" onClick={() => setCreating(true)}>
          <PlusIcon />
          リストを作成
        </button>
      </BottomActionBar>

      <CreateChecklistSheet open={creating} onClose={() => setCreating(false)} onCreated={created} />
    </div>
  );
}

function ChecklistCard({
  checklist,
  now,
  names,
}: {
  checklist: Checklist;
  now: Date;
  /** 共有モードだけ。ローカルモードは null（名前を出さない） */
  names: ReadonlyMap<string, string> | null;
}) {
  const total = checklist.items.length;
  // 対象日（12時前は今日、12時以降は明日）に使う持ち物で数える（design.md 5.9）
  const target = checklistTargetDay(now);
  const neededCount = checklist.neededCount(target.date);
  const checkedCount = checklist.checkedCount(target.date);
  const lastChecked = checklist.lastChecked();
  const ready = checklist.isReady(target.date);
  // 残りが少ないときは名前を出す（開かずに分かるように。design.md 4.1 S1）
  const remaining = formatRemainingItems(
    checklist.uncheckedItems(target.date).map((i) => i.name),
    checkedCount,
  );
  const progress =
    total === 0 ? '持ち物なし' : neededCount === 0 ? noItemsOnDayText(target.dayLabel) : `${checkedCount} / ${neededCount}`;
  return (
    <Link to={`/lists/${checklist.id}`} state={FORWARD} className={`list-card ${ready ? 'list-card--ready' : ''}`}>
      <div className="list-card__main">
        <div className="list-card__top">
          <span className="list-card__name">{checklist.name}</span>
          {ready && (
            <span className="badge">
              <CheckCircleIcon width={16} height={16} />
              準備OK
            </span>
          )}
        </div>
        <div className="list-card__meta">
          <span className="list-card__progress">{progress}</span>
          {total > 0 && (
            <LastCheckedLabel
              at={lastChecked?.at ?? null}
              now={now}
              memberName={memberNameOf(names, lastChecked?.by ?? null)}
              compact
            />
          )}
        </div>
        {remaining !== null && <p className="list-card__remaining">{remaining}</p>}
      </div>
      <ChevronRightIcon className="list-card__chevron" />
    </Link>
  );
}
