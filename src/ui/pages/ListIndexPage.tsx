import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import type { Checklist } from '../../domain/checklist/Checklist';
import { NewerDataVersionError, type SkippedDataReport } from '../../domain/checklist/ChecklistRepository';
import { BottomActionBar } from '../components/BottomActionBar';
import { CreateChecklistSheet } from '../components/CreateChecklistSheet';
import { ArrowDownIcon, ArrowUpIcon, CheckCircleIcon, ChevronRightIcon, GearIcon, PlusIcon } from '../components/icons';
import { LastCheckedLabel } from '../components/LastCheckedLabel';
import { PageHeader } from '../components/PageHeader';
import { StampBookSheet } from '../components/StampBookSheet';
import { StampMark } from '../components/StampMark';
import { StatusMessage } from '../components/StatusMessage';
import { formatBackupSummary } from '../format/backupFormat';
import { errorMessage } from '../format/errorMessage';
import { memberNameOf } from '../format/formatCheckCaption';
import { formatRemainingItems } from '../format/remainingItems';
import { checklistRoundStart, checklistTargetDay, noItemsOnDayText } from '../format/weekdays';
import { usePrefetchAdviceSettings } from '../hooks/useAdvice';
import { useChecklists } from '../hooks/useChecklists';
import { useMemberNames } from '../hooks/useMemberNames';
import { useNow } from '../hooks/useNow';
import { useStampBook } from '../hooks/useStampBook';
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
  // リストを開いた直後から「準備OK」の横の「アドバイス」ボタンが出るよう、設定を先に読んでおく（design-advice.md 5.2）
  usePrefetchAdviceSettings();
  // スタンプ帳の入口（design.md 5.15）。まだ1つも無ければ出さない
  const stampBook = useStampBook();
  const [stampBookOpen, setStampBookOpen] = useState(false);
  const latestStamp = stampBook?.stamps.at(-1) ?? null;
  // 復元の結果は履歴の state で受け取り、画面の state に移してから履歴からは消す
  // （戻る・再読み込みで「復元しました」がまた出ないように）
  const [restored] = useState(() => navState?.restored);
  useEffect(() => {
    if (navState?.restored === undefined) return;
    void navigate(location.pathname, { replace: true, state: { ...navState, restored: undefined } satisfies NavState });
  }, [navState, location.pathname, navigate]);
  const [skipped, setSkipped] = useState<SkippedDataReport | null>(null);
  const loaded = state.status === 'ready';

  // 並べ替えモード（design.md 5.11）。リストが2つ以上のときだけ。1つ以下になったら（相手が消したなど）抜ける
  const [reordering, setReordering] = useState(false);
  const [moveError, setMoveError] = useState<string | null>(null);
  const canReorder = state.status === 'ready' && state.data.length >= 2;
  if (reordering && state.status === 'ready' && !canReorder) {
    setReordering(false);
    setMoveError(null);
  }
  const toggleReordering = () => {
    setReordering((r) => !r);
    setMoveError(null);
  };
  const move = (id: string, toIndex: number) => {
    // 押すたびに保存する。失敗したら上にエラーを出す（並びは通知で元に戻る）
    checklistService.moveChecklist(id, toIndex).then(
      () => setMoveError(null),
      (e: unknown) => setMoveError(errorMessage(e)),
    );
  };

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
        leading={
          canReorder && (
            <button type="button" className="header-button" onClick={toggleReordering} aria-pressed={reordering}>
              {reordering ? '完了' : '並べ替え'}
            </button>
          )
        }
        action={
          <Link to="/settings" state={FORWARD} className="header-button header-button--icon" aria-label="アプリの設定">
            <GearIcon />
          </Link>
        }
      />
      <main className="page__content">
        {restored !== undefined && (
          <p className="notice" role="status">
            バックアップから復元しました（{formatBackupSummary(restored)}）
          </p>
        )}
        {skipped && (
          <p className="notice notice--warning" role="status">
            {skipped.backedUp ? '読み込めないデータがありました（バックアップ済み）' : '読み込めないデータがありました'}
          </p>
        )}
        {moveError && (
          <p className="form-error form-error--block" role="alert">
            {moveError}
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
        {state.status === 'ready' && !reordering && stampBook !== null && latestStamp !== null && (
          <button type="button" className="stamp-entry" onClick={() => setStampBookOpen(true)}>
            <StampMark day={latestStamp.day} size="small" />
            <span className="stamp-entry__label">スタンプ帳 {stampBook.count}こ</span>
            <ChevronRightIcon />
          </button>
        )}
        {state.status === 'ready' &&
          (state.data.length === 0 ? (
            <div className="empty-state">
              <p className="empty-state__title">リストがまだありません</p>
              <p>「保育園」「旅行」など、持ち物のリストを作りましょう</p>
            </div>
          ) : (
            <ul className="card-list" aria-label="リスト">
              {state.data.map((checklist, index) => (
                <li key={checklist.id}>
                  <ChecklistCard
                    checklist={checklist}
                    now={now}
                    names={names}
                    reorder={
                      reordering
                        ? {
                            onUp: index === 0 ? null : () => move(checklist.id, index - 1),
                            onDown: index === state.data.length - 1 ? null : () => move(checklist.id, index + 1),
                          }
                        : null
                    }
                  />
                </li>
              ))}
            </ul>
          ))}
      </main>
      <StampBookSheet open={stampBookOpen} onClose={() => setStampBookOpen(false)} book={stampBook} />

      <BottomActionBar>
        {reordering ? (
          <button type="button" className="button button--primary" onClick={toggleReordering}>
            完了
          </button>
        ) : (
          <button type="button" className="button button--primary" onClick={() => setCreating(true)}>
            <PlusIcon />
            リストを作成
          </button>
        )}
      </BottomActionBar>

      <CreateChecklistSheet open={creating} onClose={() => setCreating(false)} onCreated={created} />
    </div>
  );
}

/** 並べ替えモードのカードの↑↓（先頭の↑・末尾の↓は null で押せない） */
interface CardReorder {
  onUp: (() => void) | null;
  onDown: (() => void) | null;
}

function ChecklistCard({
  checklist,
  now,
  names,
  reorder,
}: {
  checklist: Checklist;
  now: Date;
  /** 共有モードだけ。ローカルモードは null（名前を出さない） */
  names: ReadonlyMap<string, string> | null;
  /** 並べ替えモードなら↑↓。カードはリンクにしない（design.md 5.11） */
  reorder: CardReorder | null;
}) {
  const total = checklist.items.length;
  // 対象日（12時前は今日、12時以降は明日）に使う持ち物で数える（design.md 5.9）
  const target = checklistTargetDay(now);
  const neededCount = checklist.neededCount(target.date);
  const checkedCount = checklist.checkedCount(target.date);
  const lastChecked = checklist.lastChecked();
  // 前回（前の対象日）の準備のまま準備OKなら「準備OK」ではなく「前回のまま」（design.md 5.16・Q27）
  const roundStart = checklistRoundStart(target.date);
  const ready = checklist.isReadyThisRound(target.date, roundStart);
  const readyFromEarlierRound = checklist.isReady(target.date) && checklist.isFromEarlierRound(roundStart);
  // 残りが少ないときは名前を出す（開かずに分かるように。design.md 4.1 S1）
  const remaining = formatRemainingItems(
    checklist.uncheckedItems(target.date).map((i) => i.name),
    checkedCount,
  );
  const progress =
    total === 0 ? '持ち物なし' : neededCount === 0 ? noItemsOnDayText(target.dayLabel) : `${checkedCount} / ${neededCount}`;
  const main = (
    <div className="list-card__main">
      <div className="list-card__top">
        <span className="list-card__name">{checklist.name}</span>
        {ready && (
          <span className="badge">
            <CheckCircleIcon width={16} height={16} />
            準備OK
          </span>
        )}
        {readyFromEarlierRound && <span className="badge badge--warning">前回のまま</span>}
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
  );
  const className = `list-card ${ready ? 'list-card--ready' : ''}`;
  if (reorder !== null) {
    return (
      <div className={`${className} list-card--reordering`}>
        {main}
        <button
          type="button"
          className="icon-button"
          onClick={reorder.onUp ?? undefined}
          disabled={reorder.onUp === null}
          aria-label={`「${checklist.name}」を上へ`}
        >
          <ArrowUpIcon />
        </button>
        <button
          type="button"
          className="icon-button"
          onClick={reorder.onDown ?? undefined}
          disabled={reorder.onDown === null}
          aria-label={`「${checklist.name}」を下へ`}
        >
          <ArrowDownIcon />
        </button>
      </div>
    );
  }
  return (
    <Link to={`/lists/${checklist.id}`} state={FORWARD} className={className}>
      {main}
      <ChevronRightIcon className="list-card__chevron" />
    </Link>
  );
}
