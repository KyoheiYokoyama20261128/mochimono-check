import { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import type { ItemDraft } from '../../application/ChecklistService';
import { hornOf } from '../../config/vehicles';
import { PrepTimer, type PrepTimerMinutes } from '../../domain/timer/PrepTimer';
import type { Checklist, ResetUndo } from '../../domain/checklist/Checklist';
import type { Item } from '../../domain/checklist/Item';
import { birthdayMessage, birthdaysOn } from '../../domain/advice/birthdays';
import { stampMilestoneMessage } from '../format/stampFormat';
import type { LocalDate } from '../../domain/shared/LocalDate';
import { seasonalDecorationOf } from '../../domain/weather/seasonalScene';
import type { AddItemFromInfo } from '../components/AdvicePanel';
import { AdviceSheet } from '../components/AdviceSheet';
import { TrainParade } from '../components/TrainParade';
import { UndoToast } from '../components/UndoToast';
import { BottomActionBar } from '../components/BottomActionBar';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { EarlierRoundNotice } from '../components/EarlierRoundNotice';
import { GearIcon, PencilIcon, ResetIcon, SmileIcon, TimerIcon } from '../components/icons';
import { InfoItemAddSheet, type InfoItemAddRequest } from '../components/InfoItemAddSheet';
import { KidsExitButton } from '../components/KidsExitButton';
import { PrepTimerBar } from '../components/PrepTimerBar';
import { PrepTimerSheet } from '../components/PrepTimerSheet';
import { stampVehicleOf } from '../components/StampMark';
import type { ItemEditorValues } from '../components/ItemEditorSheet';
import { ItemRow } from '../components/ItemRow';
import { LastCheckedLabel } from '../components/LastCheckedLabel';
import { LastResetLabel } from '../components/LastResetLabel';
import { PageHeader } from '../components/PageHeader';
import { SkipSheet, type SkipTarget } from '../components/SkipSheet';
import { StampBookSheet } from '../components/StampBookSheet';
import { StampSummary } from '../components/StampSummary';
import { Progress } from '../components/Progress';
import { ReadyBanner } from '../components/ReadyBanner';
import { targetDayText } from '../format/adviceFormat';
import { becameReady, checkFeedback } from '../format/checkFeedback';
import { errorMessage } from '../format/errorMessage';
import { formatCheckCaption, memberNameOf } from '../format/formatCheckCaption';
import { resetConfirmText } from '../format/resetConfirm';
import {
  addedOnlyOnNotice,
  checklistRoundStart,
  checklistTargetDay,
  earlierRoundText,
  isShownLater,
  notNeededText,
  ONLY_ON_MARK,
  unusedItemsText,
  weekdaysMark,
} from '../format/weekdays';
import { useAdviceSettings } from '../hooks/useAdvice';
import { useChecklist } from '../hooks/useChecklist';
import { useLeaveOnListNotFound } from '../hooks/useLeaveOnListNotFound';
import { useLeaveWhenListGone } from '../hooks/useLeaveWhenListGone';
import { useMemberNames } from '../hooks/useMemberNames';
import { useNow } from '../hooks/useNow';
import { useStampBook } from '../hooks/useStampBook';
import { FORWARD, type NavState } from '../navigation';
import { useServices } from '../ServiceContext';
import { ChecklistLoadFallback } from './ChecklistLoadFallback';

/** リセットのあと「元に戻す」を出しておく時間（design.md 5.12） */
export const RESET_UNDO_MS = 15_000;

/** S2 チェック画面（使う画面）。消し込み・準備OK・最終チェック日時・リセット */
export function ChecklistPage() {
  const { id = '' } = useParams();
  const state = useChecklist(id);
  const duplicatedFrom = useDuplicatedFromNotice();
  const leaving = useLeaveWhenListGone(id, state);
  if (leaving) return <div className="page" aria-busy="true" />;
  if (state.status !== 'ready' || state.data === null) return <ChecklistLoadFallback state={state} />;
  return <ChecklistView checklist={state.data} duplicatedFrom={duplicatedFrom} />;
}

/**
 * 複製してこの画面に来たときの複製元の名前（design.md 5.5）。履歴の state で受け取り、画面の state に移してから
 * 履歴からは消す（戻る・再読み込みで「複製しました」がまた出ないように。一覧画面の復元件数と同じ）
 */
function useDuplicatedFromNotice(): string | undefined {
  const location = useLocation();
  const navigate = useNavigate();
  const navState = location.state as NavState | null;
  const [duplicatedFrom] = useState(() => navState?.duplicatedFrom);
  useEffect(() => {
    if (navState?.duplicatedFrom === undefined) return;
    void navigate(location.pathname, { replace: true, state: { ...navState, duplicatedFrom: undefined } satisfies NavState });
  }, [navState, location.pathname, navigate]);
  return duplicatedFrom;
}

function ChecklistView({ checklist, duplicatedFrom }: { checklist: Checklist; duplicatedFrom?: string | undefined }) {
  const { checklistService, shared, sound, device, stamps, advice, clock, prepTimer } = useServices();
  // 共有モードだけ「誰が」を出す（ローカルモードは第1段階と同じ表示）
  const names = useMemberNames();
  const now = useNow();
  const leaveIfGone = useLeaveOnListNotFound();
  const [error, setError] = useState<string | null>(null);
  const [confirmingReset, setConfirmingReset] = useState(false);
  // 直前のリセットを元に戻すための記録（design.md 5.12）。null なら「元に戻す」を出さない
  const [resetUndo, setResetUndo] = useState<ResetUndo | null>(null);
  const [undoing, setUndoing] = useState(false);
  const [adviceOpen, setAdviceOpen] = useState(false);
  // アドバイスのシートの「持ち物に追加」から開く、情報から持ち物を追加するシート（design.md 5.10、design-advice.md 5.2・Q-A43）
  const [infoAdd, setInfoAdd] = useState<InfoItemAddRequest | null>(null);
  // 情報から足した今回だけの持ち物で、まだこの画面に出ないもの（いつから出るかを知らせる。design.md 5.10・Q21）
  const [addedLater, setAddedLater] = useState<{ names: readonly string[]; date: LocalDate } | null>(null);
  // 長押しで開く「今回はスキップ」のシート（design.md 5.13）
  const [skipTarget, setSkipTarget] = useState<SkipTarget | null>(null);
  // 「長押しすると…」の案内。この端末で一度スキップしたら出さない
  const [skipHintDone, setSkipHintDone] = useState(() => device.skipHintDone());
  // この端末で子どもモードに入っているか（design.md 5.14）。使うかどうかは世帯で共有する設定
  const [kidsActive, setKidsActive] = useState(() => device.kidsModeActive());
  const id = checklist.id;
  // 対象日（曜日ごとの持ち物を数える日。12時前は今日、12時以降は明日。design.md 5.9）
  const target = checklistTargetDay(now);
  const day = target.date;
  const dayRef = useRef(day);
  useEffect(() => {
    dayRef.current = day;
  }, [day]);
  // アドバイス（とパレード）を出すリストか（design-advice.md 5.2）。読み込むまでは出さない（前に読めた設定があればそれを使う）
  const adviceSettings = useAdviceSettings();
  const adviceEnabled = adviceSettings?.isAdviceEnabledFor(id) ?? false;
  // 持ち物をチェックしているあいだに、アドバイスに使う天気を先に取っておく（準備OKになってから待たせない。design-advice.md 3.5）
  const dayKey = day.toString();
  useEffect(() => {
    if (adviceEnabled) void advice.advice.prefetchWeather(id);
  }, [advice, adviceEnabled, id, dayKey]);
  // 季節の飾り・誕生日はチェック画面の対象日で決める（お休み明けのアドバイスの日付ではない。design-advice.md 5.3b）
  const season = seasonalDecorationOf(day);
  const birthday = birthdayMessage(birthdaysOn(adviceSettings?.birthdays ?? [], day), target.dayLabel);
  // スタンプ帳（design.md 5.15）。10個目・20個目…の日はお祝い
  const stampBook = useStampBook();
  const [stampBookOpen, setStampBookOpen] = useState(false);
  const stampMilestone = stampMilestoneMessage(stampBook?.milestoneOn(day) ?? null);
  const celebrate = birthday !== null || stampMilestone !== null;
  // 子どもモード（design.md 5.14）。設定を読むまでは端末の状態だけで決める（読み込み中に大人の表示を一瞬出さない）
  const kidsModeAllowed = adviceSettings?.kidsMode === true;
  const kids = kidsActive && (adviceSettings === null || kidsModeAllowed);
  // 世帯の設定がオフになったら、端末の状態も外す（あとでオンにしても勝手に子どもモードに入らない）
  const kidsModeOff = adviceSettings !== null && !adviceSettings.kidsMode;
  if (kidsModeOff && kidsActive) setKidsActive(false);
  useEffect(() => {
    if (kidsModeOff && device.kidsModeActive()) device.setKidsModeActive(false);
  }, [kidsModeOff, device]);
  const enterKidsMode = () => {
    setResetUndo(null);
    device.setKidsModeActive(true);
    setKidsActive(true);
  };
  const exitKidsMode = () => {
    device.setKidsModeActive(false);
    setKidsActive(false);
  };
  // したくタイマー（子どもモードだけ。design.md 5.19）。端末に保存してあるので、再読み込みしても続く
  // 時間がたったら消すのは帯（PrepTimerBar）が決める。この画面の now は時計を刻まないので判定に使わない
  const [timer, setTimer] = useState(() => {
    const saved = prepTimer.current();
    return saved?.isExpired(clock.now()) ? null : saved;
  });
  const [timerSheetOpen, setTimerSheetOpen] = useState(false);
  const shownTimer = kids && timer?.checklistId === id ? timer : null;
  const startTimer = (minutes: PrepTimerMinutes) => {
    const started = PrepTimer.start(id, minutes, clock.now());
    // iOS は AudioContext をタップの中でしか始められない（着いたときの汽笛のためにも、ここで prime する）
    sound.player.prime();
    sound.player.play(hornOf(stampVehicleOf(day)));
    prepTimer.start(started);
    setTimer(started);
    setTimerSheetOpen(false);
  };
  const closeTimer = useCallback(() => {
    prepTimer.clear();
    setTimer(null);
  }, [prepTimer]);
  const adviceEnabledRef = useRef(adviceEnabled);
  useEffect(() => {
    adviceEnabledRef.current = adviceEnabled;
  }, [adviceEnabled]);
  // 自分のタップで準備OKになったら、対象日のスタンプを押す（世帯で1日1個。失敗してもチェックは止めず、何も出さない）
  const stamp = useCallback(() => {
    stamps.stamp(dayRef.current).catch((e: unknown) => console.warn('[mochimono-check] スタンプを押せませんでした', e));
  }, [stamps]);
  // 自分のタップで準備OKになり、保存できたら、相手の端末に知らせる（共有モード。設定でオンのとき。design.md 5.17）。
  // 失敗してもチェックは止めず、何も出さない
  const adviceSettingsRef = useRef(adviceSettings);
  useEffect(() => {
    adviceSettingsRef.current = adviceSettings;
  }, [adviceSettings]);
  const announceReady = useCallback(() => {
    const settings = adviceSettingsRef.current;
    if (shared !== undefined && settings !== null) void shared.push.announceReady(id, settings);
  }, [shared, id]);
  // タップしたときに画面に出ていたリスト（効果音の判定用。toggle を作り直さないよう ref で持つ）
  const shownRef = useRef(checklist);
  useEffect(() => {
    shownRef.current = checklist;
  }, [checklist]);

  // 準備OKの音声ファイルを先に読み込んでおく（開いて最初のタップで準備OKになっても間に合うように。design.md 4.6）
  useEffect(() => {
    sound.player.preload();
  }, [sound]);

  // 再描画は subscribe の通知で行う（ここでは再取得しない）。共有モードは保存の完了を待たずに通知が来る（design.md 9.13・Q16）。
  // 効果音・シートは、自分のタップで画面が変わるとき（onApplied）に出す（design.md 4.6）。保存に失敗したら画面は元に戻り、エラーを出す。
  // iOS ではタップの処理の中で同期的に prime する
  const toggle = useCallback(
    (itemId: string) => {
      sound.player.prime();
      // 次の操作をしたら、リセットを元に戻す機会は終わり（design.md 5.12）
      setResetUndo(null);
      const before = shownRef.current;
      let ready = false;
      checklistService
        .toggleItem(id, itemId, (after) => {
          setError(null);
          const kind = checkFeedback(before, after, itemId, dayRef.current, checklistRoundStart(dayRef.current));
          if (kind !== null) sound.player.play(kind);
          if (kind === 'ready') stamp();
          ready = kind === 'ready';
          // 自分のタップで準備OKになった瞬間だけ自動で開く（すでに準備OK・相手の操作では開かない）
          if (kind === 'ready' && adviceEnabledRef.current) setAdviceOpen(true);
        })
        .then(() => {
          // 相手に知らせるのは保存できてから（画面は保存を待たずに変わる）
          if (ready) announceReady();
        })
        .catch((e: unknown) => {
          if (!leaveIfGone(e)) setError(errorMessage(e));
        });
    },
    [checklistService, id, leaveIfGone, sound, stamp, announceReady],
  );

  // 長押し: 今の状態（スキップ中か）でシートを開く。toggle と同じく作り直さないよう ref のリストを読む
  const openSkipMenu = useCallback((itemId: string) => {
    const current = shownRef.current;
    const item = current.items.find((i) => i.id === itemId);
    if (item === undefined) return;
    setSkipTarget({ itemId, label: item.name, skipped: current.isItemSkipped(itemId) });
  }, []);

  // スキップ・やめる（design.md 5.13）。保存できたらスキップのシートを閉じて保存後のリストを返す。失敗したらシートにエラーを
  // 出す（リストが消されていたら一覧に戻り undefined）。シートは同期的に閉じる（このあとアドバイスのシートを開くとき <dialog> を重ねない）
  const changeSkip = async (action: () => Promise<Checklist>): Promise<Checklist | undefined> => {
    setResetUndo(null);
    let after: Checklist;
    try {
      after = await action();
    } catch (e) {
      if (leaveIfGone(e)) return undefined;
      throw e;
    }
    flushSync(() => setSkipTarget(null));
    setError(null);
    return after;
  };
  const skip = async (itemId: string) => {
    // 準備OKになったら「ピロリン」を鳴らすので、iOS ではタップの処理の中で同期的に prime する（design.md 4.6）
    sound.player.prime();
    const before = shownRef.current;
    const after = await changeSkip(() => checklistService.skipItem(id, itemId));
    if (after === undefined) return;
    device.markSkipHintDone();
    setSkipHintDone(true);
    // スキップで準備OKになったときも、チェックと同じく音・スタンプ・アドバイスのシート（design.md 5.13・5.15、design-advice.md 5.2）
    if (!becameReady(before, after, dayRef.current, checklistRoundStart(dayRef.current))) return;
    sound.player.play('ready');
    stamp();
    announceReady();
    if (adviceEnabledRef.current) setAdviceOpen(true);
  };
  const unskip = async (itemId: string) => {
    await changeSkip(() => checklistService.unskipItem(id, itemId));
  };

  // 終わった今回だけの持ち物（日付が対象日より前）も、確認に出した個数と同じ日で削除する（design.md 5.10）
  const reset = async () => {
    let undo: ResetUndo;
    try {
      ({ undo } = await checklistService.reset(id, day));
    } catch (e) {
      if (leaveIfGone(e)) return;
      throw e;
    }
    setConfirmingReset(false);
    setError(null);
    setResetUndo(undo);
  };

  // リセットのあと一定時間で「元に戻す」を消す（design.md 5.12）
  useEffect(() => {
    if (resetUndo === null) return;
    const timer = setTimeout(() => setResetUndo(null), RESET_UNDO_MS);
    return () => clearTimeout(timer);
  }, [resetUndo]);

  const undoReset = async () => {
    if (resetUndo === null) return;
    setUndoing(true);
    try {
      await checklistService.undoReset(resetUndo);
      setError(null);
    } catch (e) {
      if (!leaveIfGone(e)) setError(errorMessage(e));
    } finally {
      setUndoing(false);
      setResetUndo(null);
    }
  };

  // 情報から持ち物を足す: シートを閉じてから、情報から持ち物を追加するシートを開く（AI の候補か下書きを選ぶ・直してから保存する。
  // 直接は保存しない。design.md 5.10、design-advice.md 5.2・Q-A43）
  const addFromInfo = useCallback<AddItemFromInfo>((entry, date) => {
    setAdviceOpen(false);
    setInfoAdd({ entry: { heading: entry.heading, content: entry.content }, date });
  }, []);

  /** 保存に失敗したとき、リストが相手に消されていたら一覧に戻る（それ以外はシートにエラーを出す） */
  const saveOrLeave = async (save: () => Promise<unknown>) => {
    try {
      await save();
    } catch (e) {
      if (leaveIfGone(e)) return;
      throw e;
    }
  };

  const addOne = (values: ItemEditorValues) =>
    saveOrLeave(() => checklistService.addItem(id, values.name, values.quantity, values.icon, values.weekdays, values.onlyOn));

  const addMany = (drafts: ItemDraft[]) => saveOrLeave(() => checklistService.addItems(id, drafts));

  // お休み明けの日付（チェック画面の対象日より後）はすぐには出ないので知らせる
  const reportAdded = (names: readonly string[], date: LocalDate) => {
    setAddedLater(date.compareTo(dayRef.current) > 0 ? { names, date } : null);
  };

  const total = checklist.items.length;
  // 今回だけの持ち物は日付が対象日のものだけ並べる（ほかの日は隠す。design.md 5.10）
  // たたむ設定のリスト（既定はオフ）だけ、対象日に使わない持ち物を下にまとめる。子どもモードでは出さない（design.md 5.18）
  const foldsUnused = adviceSettings?.foldsUnused(id) ?? false;
  const shownItems = foldsUnused ? checklist.itemsNeededOn(day) : checklist.itemsShownOn(day);
  const foldedItems = foldsUnused && !kids ? checklist.itemsNotNeededOn(day) : [];
  const neededCount = checklist.neededCount(day);
  const checkedCount = checklist.checkedCount(day);
  // リセットで外れる数（対象日に使わない持ち物のチェックも外れる）と、削除する終わった今回だけの持ち物の数
  const allCheckedCount = checklist.allCheckedCount();
  const expiredCount = checklist.expiredItems(day).length;
  const allSkippedCount = checklist.allSkippedCount();
  const resetConfirm = resetConfirmText(checklist.name, allCheckedCount, expiredCount, allSkippedCount);
  // 前回（前の対象日）の準備のまま準備OKなら、「準備OK」とアドバイスの代わりに「前回の準備のままです」を出す（design.md 5.16・Q27。
  // チェックは外さない）。持ち物をタップしたら今回の準備になる
  const roundStart = checklistRoundStart(day);
  const lastActionAt = checklist.lastActionAt();
  const ready = checklist.isReadyThisRound(day, roundStart);
  const readyFromEarlierRound = checklist.isReady(day) && checklist.isFromEarlierRound(roundStart) && lastActionAt !== null;
  // 曜日・日付の付いた持ち物があるリストだけ対象日を出す（無いリストは今までどおり。design.md 5.9・5.10）
  const showDay = checklist.hasScheduledItems();
  const dayText = targetDayText(day, target.dayLabel);
  // 準備OKでなくなったら（1つ外した・相手がリセットした）シートを閉じる
  const sheetOpen = adviceOpen && ready && adviceEnabled;
  const lastChecked = checklist.lastChecked();
  const lastReset = shared ? checklist.lastReset() : null;
  const captionOf = (itemId: string): string | undefined => {
    if (!shared) return undefined;
    const record = checklist.checkOf(itemId) ?? checklist.skipOf(itemId);
    return record === null ? undefined : formatCheckCaption(record.at, now, memberNameOf(names, record.by));
  };

  const itemRow = (item: Item) => (
    <ItemRow
      key={item.id}
      itemId={item.id}
      label={item.label}
      checked={checklist.isItemChecked(item.id)}
      skipped={checklist.isItemSkipped(item.id)}
      onToggle={toggle}
      onLongPress={kids ? undefined : openSkipMenu}
      caption={kids ? undefined : captionOf(item.id)}
      icon={item.icon}
      dayMark={item.onlyOn !== null ? ONLY_ON_MARK : item.weekdays === null ? undefined : weekdaysMark(item.weekdays)}
      notNeededNote={checklist.isItemNeededOn(item.id, day) ? undefined : notNeededText(target.dayLabel)}
    />
  );

  return (
    <div className={kids ? `page page--kids${shownTimer === null ? '' : ' page--with-timer'}` : 'page page--with-bar'}>
      <PageHeader
        title={checklist.name}
        back={kids ? undefined : { parent: '/', label: '一覧' }}
        leading={
          // 準備するものが無い・もう全部そろっているときは出さない
          kids && shownTimer === null && neededCount > 0 && !checklist.isReady(day) ? (
            <button type="button" className="header-button" onClick={() => setTimerSheetOpen(true)}>
              <TimerIcon />
              <span>タイマー</span>
            </button>
          ) : undefined
        }
        action={
          kids ? (
            <KidsExitButton onExit={exitKidsMode} />
          ) : (
          <Link to={`/lists/${id}/settings`} state={FORWARD} className="header-button header-button--icon" aria-label="リストの設定">
            <GearIcon />
          </Link>
          )
        }
      />
      <main className="page__content">
        {duplicatedFrom !== undefined && (
          <p className="notice" role="status">
            「{duplicatedFrom}」を複製しました
          </p>
        )}
        {/* 出る日（対象日）になったら消す */}
        {addedLater !== null && isShownLater(addedLater.date, now) && (
          <p className="notice" role="status">
            {addedOnlyOnNotice(addedLater, now)}
          </p>
        )}
        <ReadyBanner
          ready={ready}
          action={
            adviceSettings === null ? (
              // 設定を読むまでは「アドバイス」ボタンの場所を空けておく（既定はすべてのリストで出すため。
              // 読み込んでから「準備OK」が横にずれないように。出さないリストなら読んだあとで詰める。design-advice.md 5.2）
              <span className="ready-banner__action ready-banner__action--pending" aria-hidden="true" />
            ) : (
              adviceEnabled && (
                <button type="button" className="button button--secondary ready-banner__action" onClick={() => setAdviceOpen(true)}>
                  アドバイス
                </button>
              )
            )
          }
        />
        {readyFromEarlierRound && (
          <EarlierRoundNotice
            detail={earlierRoundText(lastActionAt)}
            onReset={kids ? undefined : () => setConfirmingReset(true)}
          />
        )}
        <section className="check-summary" aria-label="チェックの状況">
          {showDay && <p className="check-summary__day">{dayText} の持ち物</p>}
          {showDay && total > 0 && neededCount === 0 ? (
            <p className="check-summary__none">{dayText} に使う持ち物はありません</p>
          ) : (
            <Progress checked={checkedCount} total={neededCount} />
          )}
          {!kids && (
            <LastCheckedLabel
              at={lastChecked?.at ?? null}
              now={now}
              memberName={memberNameOf(names, lastChecked?.by ?? null)}
            />
          )}
          {!kids && lastReset && <LastResetLabel at={lastReset.at} now={now} memberName={memberNameOf(names, lastReset.by)} />}
        </section>

        {error && (
          <p className="form-error form-error--block" role="alert">
            {error}
          </p>
        )}

        {total === 0 ? (
          <div className="empty-state">
            <p className="empty-state__title">持ち物がまだありません</p>
            <p>「編集」から持ち物を追加しましょう</p>
          </div>
        ) : (
          shownItems.length > 0 && (
            <ul className={kids ? 'check-list check-list--kids' : 'check-list'} aria-label="持ち物">
              {shownItems.map(itemRow)}
            </ul>
          )
        )}
        {/* 対象日が変わったら作り直して、たたんだ状態に戻す */}
        {foldedItems.length > 0 && (
          <details key={dayKey} className="check-fold">
            <summary>{unusedItemsText(target.dayLabel, foldedItems.length)}</summary>
            <ul className="check-list" aria-label={unusedItemsText(target.dayLabel, foldedItems.length)}>
              {foldedItems.map(itemRow)}
            </ul>
          </details>
        )}
        {total > 0 && !kids && !skipHintDone && <p className="skip-hint">持ち物を長押しすると「今回はスキップ」できます</p>}
      </main>

      {!kids && (
      <BottomActionBar>
        <button
          type="button"
          className="button button--secondary"
          onClick={() => setConfirmingReset(true)}
          disabled={allCheckedCount === 0 && allSkippedCount === 0 && expiredCount === 0}
        >
          <ResetIcon />
          リセット
        </button>
        {/* 子どもモード（design.md 5.14）。3つ並ぶので短く「子ども」と出す（読み上げは「子どもモード」） */}
        {kidsModeAllowed && (
          <button
            type="button"
            className="button button--secondary bottom-bar__narrow bottom-bar__kids"
            aria-label="子どもモード"
            onClick={enterKidsMode}
          >
            <SmileIcon />
            子ども
          </button>
        )}
        <Link to={`/lists/${id}/edit`} state={FORWARD} className="button button--primary">
          <PencilIcon />
          編集
        </Link>
      </BottomActionBar>
      )}

      {shownTimer !== null && <PrepTimerBar timer={shownTimer} readyAt={checklist.readyAt(day)} onClose={closeTimer} />}
      <PrepTimerSheet
        open={kids && timerSheetOpen}
        onClose={() => setTimerSheetOpen(false)}
        lastMinutes={prepTimer.lastMinutes()}
        onStart={startTimer}
      />

      {resetUndo !== null && (
        <UndoToast message="リセットしました" actionLabel="元に戻す" onAction={() => void undoReset()} busy={undoing} />
      )}

      {adviceEnabled && (
        <AdviceSheet
          open={sheetOpen}
          onClose={() => setAdviceOpen(false)}
          checklist={{ id, name: checklist.name }}
          header={adviceSettings?.showsParade(celebrate) === false ? undefined : <TrainParade celebrate={celebrate} />}
          showSky={adviceSettings?.showSky !== false}
          season={season}
          birthday={birthday}
          stampMilestone={stampMilestone}
          stamps={<StampSummary book={stampBook} day={day} onOpen={() => setStampBookOpen(true)} />}
          onAddItem={kids ? undefined : addFromInfo}
        />
      )}

      <InfoItemAddSheet
        request={infoAdd}
        targetDay={day}
        checklist={checklist}
        onClose={() => setInfoAdd(null)}
        onAddOne={addOne}
        onAddMany={addMany}
        onAdded={reportAdded}
      />

      <StampBookSheet open={stampBookOpen} onClose={() => setStampBookOpen(false)} book={stampBook} />

      <SkipSheet target={skipTarget} onClose={() => setSkipTarget(null)} onSkip={skip} onUnskip={unskip} />

      <ConfirmDialog
        open={confirmingReset}
        title={resetConfirm.title}
        message={resetConfirm.message}
        confirmLabel="リセット"
        danger
        onConfirm={reset}
        onCancel={() => setConfirmingReset(false)}
      />
    </div>
  );
}
