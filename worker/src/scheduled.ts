import { ADVICE_SWITCH_HOUR } from '../../src/config/adviceDefaults';
import { AdviceSettings } from '../../src/domain/advice/AdviceSettings';
import { targetDateStartsAt } from '../../src/domain/advice/targetDate';
import type { Checklist } from '../../src/domain/checklist/Checklist';
import { InfoLibrary } from '../../src/domain/info/InfoLibrary';
import type { InfoSourceEntry } from '../../src/domain/info/InfoSourceEntry';
import { scheduledNotices, type NoticeDayLabel } from '../../src/domain/notification/pushNotices';
import { HolidayTable } from '../../src/domain/shared/japaneseHolidays';
import type { LocalDate } from '../../src/domain/shared/LocalDate';
import { HOLIDAYS_JP_ENDPOINT, parseDates, parseHolidaysJp } from '../../src/infrastructure/holidays/holidaysJp';
import { SupabaseAdviceRowMapper } from '../../src/infrastructure/supabase/SupabaseAdviceRowMapper';
import { SupabaseInfoRowMapper } from '../../src/infrastructure/supabase/SupabaseInfoRowMapper';
import { SupabaseRowMapper } from '../../src/infrastructure/supabase/SupabaseRowMapper';
import type { Env } from './env';
import type { FetchLike } from './gemini';
import { jstInstant, jstOf, jstTargetDate } from './jst';
import { deliver, PUSH_TTL_SECONDS, pushContext, SENT_MARK_TTL_SECONDS, sentMarkKey, type PushContext, type PushDeps } from './push';
import { RelayError } from './relayError';
import { SupabaseError, type SubscriptionRow } from './supabaseAdmin';

/**
 * 定期実行（cron `0,30 * * * *`。design.md 5.17）。「準備がまだ」と「今回だけの持ち物の予告」を送る。
 * 時刻は実行の予定時刻（scheduledTime）を日本時間にして決める。ログは件数・状態番号だけ
 */

/** holidays-jp の待ち時間（取れなければ祝日は計算で判定する） */
export const HOLIDAYS_TIMEOUT_MS = 5_000;

/** 日本時間の "HH:MM"（30分ごとに切り捨て） */
export function slotOf(scheduledTime: Date): string {
  const { hour, minute } = jstOf(scheduledTime);
  return `${String(hour).padStart(2, '0')}:${minute < 30 ? '00' : '30'}`;
}

/** holidays-jp の祝日の一覧。取れない・不正なら null（例外は投げない） */
export async function fetchHolidays(fetchImpl: FetchLike): Promise<HolidayTable | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), HOLIDAYS_TIMEOUT_MS);
  try {
    const res = await fetchImpl(HOLIDAYS_JP_ENDPOINT, { method: 'GET', headers: { Accept: 'application/json' }, signal: controller.signal });
    if (!res.ok) {
      await res.body?.cancel().catch(() => undefined);
      return null;
    }
    const dates = parseHolidaysJp(await res.json());
    const parsed = dates === null ? null : parseDates(dates);
    return parsed === null ? null : HolidayTable.of(parsed);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** 行を1件ずつ読み、読めない行は数えて読み飛ばす */
function readAll<T>(rows: readonly unknown[], read: (row: unknown) => T): { items: T[]; corrupt: number } {
  const items: T[] = [];
  let corrupt = 0;
  for (const row of rows) {
    try {
      items.push(read(row));
    } catch {
      corrupt++;
    }
  }
  return { items, corrupt };
}

interface Round {
  slot: string;
  day: LocalDate;
  dayLabel: NoticeDayLabel;
  roundStart: Date;
}

export interface ScheduledSummary {
  slot: string;
  households: number;
  notices: number;
  sent: number;
  skipped?: 'not_configured';
  errors: (number | string)[];
}

/** 定期実行の1回分。世帯ごとに失敗しても、ほかの世帯は続ける */
export async function runScheduled(scheduledTime: Date, env: Env, deps: PushDeps): Promise<ScheduledSummary> {
  const target = jstTargetDate(scheduledTime);
  const start = targetDateStartsAt(target.date, ADVICE_SWITCH_HOUR);
  const round: Round = {
    slot: slotOf(scheduledTime),
    day: target.date,
    // cron の対象日は今日か明日（お休み明けには飛ばさない）
    dayLabel: target.dayLabel === 'today' ? 'today' : 'tomorrow',
    roundStart: jstInstant(start.date, start.hour),
  };
  const summary: ScheduledSummary = { slot: round.slot, households: 0, notices: 0, sent: 0, errors: [] };
  let ctx: PushContext;
  try {
    ctx = await pushContext(env, deps.fetch);
  } catch (e) {
    if (e instanceof RelayError) return { ...summary, skipped: 'not_configured' };
    throw e;
  }
  let rows: Record<string, unknown>[];
  try {
    rows = await ctx.admin.notifyingSettingsRows();
  } catch (e) {
    summary.errors.push(errorMark(e));
    return summary;
  }
  // 祝日の一覧は要るときに1回だけ取る
  let holidays: Promise<HolidayTable | null> | null = null;
  const loadHolidays = () => (holidays ??= fetchHolidays(deps.fetch));
  for (const row of rows) {
    const householdId = row.household_id;
    if (typeof householdId !== 'string') continue;
    let settings: AdviceSettings;
    try {
      settings = SupabaseAdviceRowMapper.settingsFromRow(row);
    } catch {
      summary.errors.push('settings_corrupt');
      continue;
    }
    if (!mayNotify(settings, round.slot)) continue;
    summary.households++;
    try {
      const r = await runHousehold(householdId, settings, round, ctx, env, deps, loadHolidays);
      summary.notices += r.notices;
      summary.sent += r.sent;
    } catch (e) {
      summary.errors.push(errorMark(e));
    }
  }
  return summary;
}

function errorMark(e: unknown): number | string {
  if (e instanceof SupabaseError) return `supabase_${e.status ?? e.reason}`;
  return e instanceof Error ? e.name : 'unknown';
}

/** この時刻に、この世帯へ送る通知があり得るか（無ければデータベースを読まない） */
function mayNotify(settings: AdviceSettings, slot: string): boolean {
  const n = settings.notification;
  if (!n.hasLists) return false;
  const upcomingSlot = `${String(ADVICE_SWITCH_HOUR).padStart(2, '0')}:00`;
  return (n.upcoming && slot === upcomingSlot) || (n.notReady && slot === n.notReadyAt);
}

async function runHousehold(
  householdId: string,
  settings: AdviceSettings,
  round: Round,
  ctx: PushContext,
  env: Env,
  deps: PushDeps,
  loadHolidays: () => Promise<HolidayTable | null>,
): Promise<{ notices: number; sent: number }> {
  const listRows = await ctx.admin.checklistsWithItems(householdId, settings.notification.checklistIds);
  const checklists = readAll<Checklist>(listRows, (r) => SupabaseRowMapper.fromRow(r));
  if (checklists.corrupt > 0) deps.log(JSON.stringify({ cron: 'push', corruptChecklists: checklists.corrupt }));
  if (checklists.items.length === 0) return { notices: 0, sent: 0 };
  const notReadyNow = settings.notification.notReady && round.slot === settings.notification.notReadyAt;
  // 「準備がまだ」を送る時刻だけ、お休みの日の判定に祝日とその日の情報を使う
  const holidays = notReadyNow ? await loadHolidays() : null;
  let info = InfoLibrary.empty();
  if (notReadyNow) {
    const sources = readAll<InfoSourceEntry>(await ctx.admin.infoSourcesOn(householdId, round.day), (r) => SupabaseInfoRowMapper.fromRow(r));
    if (sources.corrupt > 0) deps.log(JSON.stringify({ cron: 'push', corruptSources: sources.corrupt }));
    info = InfoLibrary.of(sources.items);
  }
  const notices = scheduledNotices({ ...round, switchHour: ADVICE_SWITCH_HOUR, settings, checklists: checklists.items, info, holidays });
  let subscriptions: SubscriptionRow[] | null = null;
  let sent = 0;
  let count = 0;
  for (const n of notices) {
    const key = sentMarkKey(n.kind, householdId, n.checklistId, n.day);
    if ((await env.COUNTERS.get(key)) !== null) continue;
    subscriptions ??= await ctx.admin.subscriptionsOf(householdId);
    // 端末がまだ無ければ印を付けない
    if (subscriptions.length === 0) break;
    await env.COUNTERS.put(key, '1', { expirationTtl: SENT_MARK_TTL_SECONDS });
    count++;
    const r = await deliver(subscriptions, n.notice, PUSH_TTL_SECONDS.scheduled, ctx, deps);
    sent += r.sent;
    // 無くなった購読（消した）には、次の通知を送らない
    const current: SubscriptionRow[] = subscriptions;
    subscriptions = current.filter((_, i) => r.results[i]?.kind !== 'gone');
  }
  return { notices: count, sent };
}
