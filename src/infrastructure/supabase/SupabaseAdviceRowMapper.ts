import { Advice } from '../../domain/advice/Advice';
import { AdviceSettings, type AdviceTarget } from '../../domain/advice/AdviceSettings';
import { NotificationSettings, type NotificationSettingsSnapshot } from '../../domain/notification/NotificationSettings';
import { LocalDate } from '../../domain/shared/LocalDate';
import {
  basisFromRaw,
  birthdaysFromRaw,
  keywordExclusionsFromRaw,
  notifyBreaksFromRaw,
  notifyDaysFromRaw,
  sectionsFromRaw,
  sourceExclusionsFromRaw,
} from '../serialization/advice/AdviceMapper';
import { CorruptDataError } from '../serialization/errors';
import { isRecord, parseDate, requireNumber, requireString } from '../serialization/fieldReaders';
import type { AdviceSettingsPayload, DailyAdvicePayload } from './adviceRows';

function rec(v: unknown, path: string): Record<string, unknown> {
  if (!isRecord(v)) throw new CorruptDataError(`${path} がオブジェクトではありません`);
  return v;
}

function stringArray(v: unknown, path: string): string[] {
  if (!Array.isArray(v) || v.some((x) => typeof x !== 'string')) throw new CorruptDataError(`${path} が不正です`);
  return v as string[];
}

/** 通知の設定の列（design.md 5.17）。列が無ければ既定の値（値の検証は NotificationSettings.restore） */
function notificationFromRow(o: Record<string, unknown>, path: string): NotificationSettingsSnapshot {
  const d = NotificationSettings.defaults();
  const at = o.notify_not_ready_at ?? d.notReadyAt;
  if (typeof at !== 'string') throw new CorruptDataError(`${path}.notify_not_ready_at が不正です`);
  return {
    checklistIds: stringArray(o.notify_checklist_ids ?? [], `${path}.notify_checklist_ids`),
    notReady: o.notify_not_ready !== false,
    notReadyAt: at,
    upcoming: o.notify_upcoming !== false,
    partnerReady: o.notify_partner_ready !== false,
    // 通知する日（20261218002500。Q29）。列が無ければすべての日
    days: notifyDaysFromRaw(o.notify_days ?? {}, `${path}.notify_days`),
    // お休みの期間（20261227002700。Q34）。列が無ければ無し
    breaks: notifyBreaksFromRaw(o.notify_breaks ?? {}, `${path}.notify_breaks`),
  };
}

/** daily_advices の行 ⇔ Advice（design-advice.md 2.6） */
export const SupabaseAdviceRowMapper = {
  toPayload(a: Advice): DailyAdvicePayload {
    return {
      checklist_id: a.checklistId,
      date: a.date.toString(),
      sections: a.sections.map((s) => ({ ...s })),
      source: a.source,
      fallback_reason: a.fallbackReason,
      basis: a.basis,
      generated_at: a.generatedAt.toISOString(),
    };
  },

  fromRow(v: unknown, path = 'daily_advice'): Advice {
    const o = rec(v, path);
    const source = o.source;
    const reason = o.fallback_reason ?? null;
    if (source !== 'gemini' && source !== 'rule') throw new CorruptDataError(`${path}.source が不正です`);
    if (reason !== null && reason !== 'unavailable' && reason !== 'limit' && reason !== 'invalid') {
      throw new CorruptDataError(`${path}.fallback_reason が不正です`);
    }
    try {
      return Advice.restore({
        checklistId: requireString(o, 'checklist_id', path),
        date: LocalDate.parse(requireString(o, 'date', path)),
        sections: sectionsFromRaw(o.sections, `${path}.sections`),
        source,
        fallbackReason: reason,
        regenerationCount: requireNumber(o, 'regeneration_count', path),
        basis: basisFromRaw(o.basis, `${path}.basis`),
        generatedAt: parseDate(o, 'generated_at', path),
      });
    } catch (e) {
      if (e instanceof CorruptDataError) throw e;
      throw new CorruptDataError(`${path} が不正です`, { cause: e });
    }
  },

  settingsToPayload(s: AdviceSettings): AdviceSettingsPayload {
    const snap = s.toSnapshot();
    return {
      audience_keywords: [...s.audience.words],
      advice_target: s.adviceTarget,
      advice_checklist_ids: [...s.adviceChecklistIds],
      no_day_off_checklist_ids: [...s.noDayOffChecklistIds],
      keyword_exclusions: snap.keywordExclusions.map((x) => ({ word: x.word, checklist_ids: x.checklistIds })),
      source_exclusions: snap.sourceExclusions.map((x) => ({ source_id: x.sourceId, checklist_ids: x.checklistIds })),
      use_ai: s.useAi,
      show_parade: s.showParade,
      show_sky: s.showSky,
      year_end_day_off: s.yearEndIsDayOff,
      upcoming_source_ids: [...s.upcomingSourceIds],
      birthdays: s.birthdays.map((b) => ({ name: b.name, month: b.month, day: b.day })),
      kids_mode: s.kidsMode,
      notify_checklist_ids: [...s.notification.checklistIds],
      notify_not_ready: s.notification.notReady,
      notify_not_ready_at: s.notification.notReadyAt,
      notify_upcoming: s.notification.upcoming,
      notify_partner_ready: s.notification.partnerReady,
      notify_days: s.notification.toSnapshot().days,
      notify_breaks: s.notification.toSnapshot().breaks,
      timetable_checklist_ids: [...s.timetableChecklistIds],
      fold_unused_checklist_ids: [...s.foldUnusedChecklistIds],
    };
  },

  settingsFromRow(v: unknown, path = 'household_advice_settings'): AdviceSettings {
    const o = rec(v, path);
    if (typeof o.use_ai !== 'boolean') throw new CorruptDataError(`${path}.use_ai が不正です`);
    try {
      return AdviceSettings.restore({
        audienceKeywords: stringArray(o.audience_keywords, `${path}.audience_keywords`),
        adviceTarget: requireString(o, 'advice_target', path) as AdviceTarget,
        adviceChecklistIds: stringArray(o.advice_checklist_ids, `${path}.advice_checklist_ids`),
        noDayOffChecklistIds: stringArray(o.no_day_off_checklist_ids, `${path}.no_day_off_checklist_ids`),
        // 列を足す前の行（マイグレーション前の Supabase）でも読めるように、無ければ空
        keywordExclusions: keywordExclusionsFromRaw(o.keyword_exclusions ?? [], `${path}.keyword_exclusions`, { word: 'word', ids: 'checklist_ids' }),
        sourceExclusions: sourceExclusionsFromRaw(o.source_exclusions ?? [], `${path}.source_exclusions`, {
          sourceId: 'source_id',
          ids: 'checklist_ids',
        }),
        useAi: o.use_ai,
        // 列を足す前の Supabase（20261204001100 の前）でも読めるように、無ければ出す
        showParade: o.show_parade !== false,
        showSky: o.show_sky !== false,
        // 列を足す前の Supabase（20261205001200 の前）でも読めるように、無ければお休み
        yearEndIsDayOff: o.year_end_day_off !== false,
        // 列を足す前の Supabase（20261211001800 の前）でも読めるように、無ければ空（どの資料も出さない）
        upcomingSourceIds: stringArray(o.upcoming_source_ids ?? [], `${path}.upcoming_source_ids`),
        // 列を足す前の Supabase（20261213001900 の前）でも読めるように、無ければ空
        birthdays: birthdaysFromRaw(o.birthdays ?? [], `${path}.birthdays`),
        // 列を足す前の Supabase（20261214002100 の前）でも読めるように、無ければ使わない
        kidsMode: o.kids_mode === true,
        // 列を足す前の Supabase（20261216002300 の前）でも読めるように、無ければ既定（どのリストも通知しない）
        notification: notificationFromRow(o, path),
        // 列を足す前の Supabase（20261227002600 の前）でも読めるように、無ければ空（どのリストも使わない）
        timetableChecklistIds: stringArray(o.timetable_checklist_ids ?? [], `${path}.timetable_checklist_ids`),
        foldUnusedChecklistIds: stringArray(o.fold_unused_checklist_ids ?? [], `${path}.fold_unused_checklist_ids`),
        updatedBy: typeof o.updated_by === 'string' ? o.updated_by : null,
        updatedAt: parseDate(o, 'updated_at', path),
      });
    } catch (e) {
      if (e instanceof CorruptDataError) throw e;
      throw new CorruptDataError(`${path} が不正です`, { cause: e });
    }
  },
};
