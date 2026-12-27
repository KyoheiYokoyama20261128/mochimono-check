import {
  Advice,
  type AdviceBasis,
  type AdviceBasisEntry,
  type AdviceBasisNotice,
  type AdviceBasisWeather,
  type AdviceSection,
  type AdviceSource,
  type FallbackReason,
} from '../../../domain/advice/Advice';
import { AdviceSettings, type AdviceTarget, type KeywordExclusion, type SourceExclusion } from '../../../domain/advice/AdviceSettings';
import type { Birthday } from '../../../domain/advice/birthdays';
import {
  NotificationSettings,
  type NotificationSettingsSnapshot,
  type NotifyBreakSnapshot,
  type NotifyDaysSnapshot,
} from '../../../domain/notification/NotificationSettings';
import { LocalDate } from '../../../domain/shared/LocalDate';
import { CorruptDataError } from '../errors';
import { isRecord, parseDate, requireNumber, requireString } from '../fieldReaders';
import { migrateRoot, type RootMigration } from '../versionedRoot';

/** mochimono-check:advice:v1 の形式（design-advice.md 2.4） */
export const ADVICE_SCHEMA_VERSION = 2;
export const ADVICE_MIGRATIONS: Readonly<Record<number, RootMigration>> = {
  // v1 → v2: 元の天気に UV 指数・日の入りを足す（Q-A45。それより前のアドバイスは取っていないので null）
  1: (root) => ({
    ...root,
    schemaVersion: 2,
    advices: Array.isArray(root.advices) ? root.advices.map(withSunWeather) : root.advices,
  }),
};

/** 1件のアドバイスの basis.weather に uvIndexMax / sunset（null）を足す。形が違う行はそのまま（読むときに読み飛ばす） */
function withSunWeather(advice: unknown): unknown {
  if (!isRecord(advice) || !isRecord(advice.basis) || !isRecord(advice.basis.weather)) return advice;
  return { ...advice, basis: { ...advice.basis, weather: { uvIndexMax: null, sunset: null, ...advice.basis.weather } } };
}
/** mochimono-check:advice-settings:v1 の形式（design-advice.md 2.3） */
export const ADVICE_SETTINGS_SCHEMA_VERSION = 11;
export const ADVICE_SETTINGS_MIGRATIONS: Readonly<Record<number, RootMigration>> = {
  // v1 → v2: 語ごと・資料ごとの「使わないリスト」を足す（Q-A29）
  1: (root) => ({ ...root, schemaVersion: 2, keywordExclusions: [], sourceExclusions: [] }),
  // v2 → v3: 電車パレード・空模様を出すか（Q-A37。これまでどおり出す）
  2: (root) => ({ ...root, schemaVersion: 3, showParade: true, showSky: true }),
  // v3 → v4: 年末年始もお休みの日とみなすか（Q-A39。既定はオン）
  3: (root) => ({ ...root, schemaVersion: 4, yearEndIsDayOff: true }),
  // v4 → v5: 「この先1週間の情報」に出す資料（Q-A41。既定はどの資料も出さない）
  4: (root) => ({ ...root, schemaVersion: 5, upcomingSourceIds: [] }),
  // v5 → v6: 誕生日（Q-A46。既定は空）
  5: (root) => ({ ...root, schemaVersion: 6, birthdays: [] }),
  // v6 → v7: 子どもモードを使うか（design.md 5.14・Q25。既定は使わない）
  6: (root) => ({ ...root, schemaVersion: 7, kidsMode: false }),
  // v7 → v8: 通知の設定（design.md 5.17・Q28。既定はどのリストも通知しない。ローカルモードでは使わないが形式はそろえる）
  7: (root) => ({ ...root, schemaVersion: 8, notification: NotificationSettings.defaults().toSnapshot() }),
  // v8 → v9: 通知する日（design.md 5.17・Q29。既定はすべての日なので空）
  8: (root) => ({ ...root, schemaVersion: 9, notification: isRecord(root.notification) ? { ...root.notification, days: {} } : root.notification }),
  // v9 → v10: 時間割を使うリスト・使わない持ち物をたたむリスト（design.md 5.18。既定はどのリストも使わない）
  9: (root) => ({ ...root, schemaVersion: 10, timetableChecklistIds: [], foldUnusedChecklistIds: [] }),
  // v10 → v11: 通知のお休みの期間（design.md 5.17・Q34。既定は無し）
  10: (root) => ({ ...root, schemaVersion: 11, notification: isRecord(root.notification) ? { ...root.notification, breaks: {} } : root.notification }),
};

type PeriodDto = { temp: number; precipitation: number; weatherCode: number } | null;

export interface AdviceDto {
  checklistId: string;
  date: string;
  sections: AdviceSection[];
  source: AdviceSource;
  fallbackReason: FallbackReason | null;
  regenerationCount: number;
  generatedAt: string;
  basis: AdviceBasis;
}

export interface AdviceRootDto {
  schemaVersion: number;
  advices: AdviceDto[];
}

export interface AdviceSettingsDto {
  schemaVersion: number;
  audienceKeywords: string[];
  adviceTarget: AdviceTarget;
  adviceChecklistIds: string[];
  noDayOffChecklistIds: string[];
  keywordExclusions: KeywordExclusion[];
  sourceExclusions: SourceExclusion[];
  useAi: boolean;
  showParade: boolean;
  showSky: boolean;
  yearEndIsDayOff: boolean;
  upcomingSourceIds: string[];
  birthdays: Birthday[];
  kidsMode: boolean;
  notification: NotificationSettingsSnapshot;
  timetableChecklistIds: string[];
  foldUnusedChecklistIds: string[];
  updatedAt: string | null;
}

function rec(v: unknown, path: string): Record<string, unknown> {
  if (!isRecord(v)) throw new CorruptDataError(`${path} がオブジェクトではありません`);
  return v;
}

function arr(v: unknown, path: string): unknown[] {
  if (!Array.isArray(v)) throw new CorruptDataError(`${path} が配列ではありません`);
  return v;
}

function bool(obj: Record<string, unknown>, key: string, path: string): boolean {
  if (typeof obj[key] !== 'boolean') throw new CorruptDataError(`${path}.${key} が真偽値ではありません`);
  return obj[key];
}

function stringArray(v: unknown, path: string): string[] {
  return arr(v, path).map((x, i) => {
    if (typeof x !== 'string') throw new CorruptDataError(`${path}[${i}] が文字列ではありません`);
    return x;
  });
}

/** 語ごとの「使わないリスト」（localStorage・Supabase で共通。キーの名前だけ違う） */
export function keywordExclusionsFromRaw(v: unknown, path: string, keys = { word: 'word', ids: 'checklistIds' }): KeywordExclusion[] {
  return arr(v, path).map((x, i) => {
    const o = rec(x, `${path}[${i}]`);
    return { word: requireString(o, keys.word, `${path}[${i}]`), checklistIds: stringArray(o[keys.ids], `${path}[${i}].${keys.ids}`) };
  });
}

/** 資料ごとの「使わないリスト」（localStorage・Supabase で共通。キーの名前だけ違う） */
/** 誕生日の一覧（ローカルと Supabase で同じ形 {name, month, day}。中身の検証はドメインで行う） */
export function birthdaysFromRaw(v: unknown, path: string): Birthday[] {
  return arr(v, path).map((x, i) => {
    const o = rec(x, `${path}[${i}]`);
    if (typeof o.name !== 'string' || typeof o.month !== 'number' || typeof o.day !== 'number') {
      throw new CorruptDataError(`${path}[${i}] が不正です`);
    }
    return { name: o.name, month: o.month, day: o.day };
  });
}

export function sourceExclusionsFromRaw(v: unknown, path: string, keys = { sourceId: 'sourceId', ids: 'checklistIds' }): SourceExclusion[] {
  return arr(v, path).map((x, i) => {
    const o = rec(x, `${path}[${i}]`);
    return { sourceId: requireString(o, keys.sourceId, `${path}[${i}]`), checklistIds: stringArray(o[keys.ids], `${path}[${i}].${keys.ids}`) };
  });
}

/** 通知の設定（localStorage の形。値の検証は NotificationSettings.restore） */
function notificationFromRaw(v: unknown, path: string): NotificationSettingsSnapshot {
  const o = rec(v, path);
  const at = o.notReadyAt;
  if (typeof at !== 'string') throw new CorruptDataError(`${path}.notReadyAt が不正です`);
  return {
    checklistIds: stringArray(o.checklistIds, `${path}.checklistIds`),
    notReady: bool(o, 'notReady', path),
    notReadyAt: at,
    upcoming: bool(o, 'upcoming', path),
    partnerReady: bool(o, 'partnerReady', path),
    days: notifyDaysFromRaw(o.days, `${path}.days`),
    breaks: notifyBreaksFromRaw(o.breaks, `${path}.breaks`),
  };
}

/** 通知する日（リスト ID → 曜日と祝日。design.md 5.17・Q29）。形だけを確かめる（値の検証は NotificationSettings.restore） */
export function notifyDaysFromRaw(v: unknown, path: string): Record<string, NotifyDaysSnapshot> {
  const o = rec(v, path);
  const out: Record<string, NotifyDaysSnapshot> = {};
  for (const [id, raw] of Object.entries(o)) {
    const d = rec(raw, `${path}.${id}`);
    const weekdays = arr(d.weekdays, `${path}.${id}.weekdays`).map((x, i) => {
      if (typeof x !== 'number') throw new CorruptDataError(`${path}.${id}.weekdays[${i}] が数ではありません`);
      return x;
    });
    out[id] = { weekdays, holidays: bool(d, 'holidays', `${path}.${id}`) };
  }
  return out;
}

/** お休みの期間（リスト ID → 期間。design.md 5.17・Q34）。形だけを確かめる（値の検証は NotificationSettings.restore） */
export function notifyBreaksFromRaw(v: unknown, path: string): Record<string, NotifyBreakSnapshot[]> {
  const out: Record<string, NotifyBreakSnapshot[]> = {};
  for (const [id, raw] of Object.entries(rec(v, path))) {
    out[id] = arr(raw, `${path}.${id}`).map((x, i) => {
      const { from, to } = rec(x, `${path}.${id}[${i}]`);
      if (typeof from !== 'string' || typeof to !== 'string') throw new CorruptDataError(`${path}.${id}[${i}] が不正です`);
      return { from, to };
    });
  }
  return out;
}

function numberOrNull(obj: Record<string, unknown>, key: string, path: string): number | null {
  return obj[key] === null || obj[key] === undefined ? null : requireNumber(obj, key, path);
}

const HH_MM = /^([01]\d|2[0-3]):[0-5]\d$/;

function sunsetOrNull(obj: Record<string, unknown>, path: string): string | null {
  const v = obj.sunset;
  if (v === null || v === undefined) return null;
  if (typeof v !== 'string' || !HH_MM.test(v)) throw new CorruptDataError(`${path}.sunset が不正です`);
  return v;
}

function periodFrom(v: unknown, path: string): PeriodDto {
  if (v === null || v === undefined) return null;
  const o = rec(v, path);
  return {
    temp: requireNumber(o, 'temp', path),
    precipitation: requireNumber(o, 'precipitation', path),
    weatherCode: requireNumber(o, 'weatherCode', path),
  };
}

function weatherFrom(v: unknown, path: string): AdviceBasisWeather {
  const o = rec(v, path);
  return {
    weatherCode: requireNumber(o, 'weatherCode', path),
    tempMax: requireNumber(o, 'tempMax', path),
    tempMin: requireNumber(o, 'tempMin', path),
    precipitationSum: requireNumber(o, 'precipitationSum', path),
    precipitationProbabilityMax: numberOrNull(o, 'precipitationProbabilityMax', path),
    windSpeedMax: requireNumber(o, 'windSpeedMax', path),
    // 共有モードの Q-A45 より前の行には無いので、無ければ null
    uvIndexMax: numberOrNull(o, 'uvIndexMax', path),
    sunset: sunsetOrNull(o, path),
    morning: periodFrom(o.morning, `${path}.morning`),
    evening: periodFrom(o.evening, `${path}.evening`),
    fetchedAt: parseDate(o, 'fetchedAt', path).toISOString(),
  };
}

function noticeFrom(v: unknown, path: string): AdviceBasisNotice {
  const o = rec(v, path);
  return {
    heading: requireString(o, 'heading', path),
    content: requireString(o, 'content', path),
    sourceTitle: requireString(o, 'sourceTitle', path),
  };
}

function entryFrom(v: unknown, path: string): AdviceBasisEntry {
  const o = rec(v, path);
  return { ...noticeFrom(o, path), related: bool(o, 'related', path) };
}

/** 元情報の写し（localStorage と Supabase の basis 列で共通） */
export function basisFromRaw(v: unknown, path: string): AdviceBasis {
  const o = rec(v, path);
  const dayLabel = o.dayLabel === 'today' || o.dayLabel === 'afterDayOff' ? o.dayLabel : 'tomorrow';
  return {
    listName: requireString(o, 'listName', path),
    dayLabel,
    isDayOff: bool(o, 'isDayOff', path),
    weather: weatherFrom(o.weather, `${path}.weather`),
    entries: arr(o.entries, `${path}.entries`).map((e, i) => entryFrom(e, `${path}.entries[${i}]`)),
    notices: arr(o.notices, `${path}.notices`).map((e, i) => noticeFrom(e, `${path}.notices[${i}]`)),
  };
}

/** 欄の一覧（localStorage と Supabase の sections 列で共通） */
export function sectionsFromRaw(v: unknown, path: string): AdviceSection[] {
  return arr(v, path).map((s, i) => {
    const o = rec(s, `${path}[${i}]`);
    return {
      id: requireString(o, 'id', `${path}[${i}]`),
      label: requireString(o, 'label', `${path}[${i}]`),
      text: requireString(o, 'text', `${path}[${i}]`),
    };
  });
}

function parseLocalDate(text: string, path: string): LocalDate {
  try {
    return LocalDate.parse(text);
  } catch (e) {
    throw new CorruptDataError(`${path} が日付ではありません`, { cause: e });
  }
}

function sourceFrom(v: unknown, path: string): AdviceSource {
  if (v !== 'gemini' && v !== 'rule') throw new CorruptDataError(`${path} が不正です`);
  return v;
}

function reasonFrom(v: unknown, path: string): FallbackReason | null {
  if (v === null || v === undefined) return null;
  if (v !== 'unavailable' && v !== 'limit' && v !== 'invalid') throw new CorruptDataError(`${path} が不正です`);
  return v;
}

/** ドメインの検証エラーも CorruptDataError にする */
function domain<T>(path: string, make: () => T): T {
  try {
    return make();
  } catch (e) {
    if (e instanceof CorruptDataError) throw e;
    throw new CorruptDataError(`${path} が不正です（${e instanceof Error ? e.message : String(e)}）`, { cause: e });
  }
}

export const AdviceMapper = {
  toDto(a: Advice): AdviceDto {
    return {
      checklistId: a.checklistId,
      date: a.date.toString(),
      sections: a.sections.map((s) => ({ ...s })),
      source: a.source,
      fallbackReason: a.fallbackReason,
      regenerationCount: a.regenerationCount,
      generatedAt: a.generatedAt.toISOString(),
      basis: a.basis,
    };
  },

  fromDto(v: unknown, path: string): Advice {
    const o = rec(v, path);
    const snapshot = {
      checklistId: requireString(o, 'checklistId', path),
      date: parseLocalDate(requireString(o, 'date', path), `${path}.date`),
      sections: sectionsFromRaw(o.sections, `${path}.sections`),
      source: sourceFrom(o.source, `${path}.source`),
      fallbackReason: reasonFrom(o.fallbackReason, `${path}.fallbackReason`),
      regenerationCount: requireNumber(o, 'regenerationCount', path),
      generatedAt: parseDate(o, 'generatedAt', path),
      basis: basisFromRaw(o.basis, `${path}.basis`),
    };
    return domain(path, () => Advice.restore(snapshot));
  },

  toRoot(advices: readonly Advice[]): AdviceRootDto {
    return { schemaVersion: ADVICE_SCHEMA_VERSION, advices: advices.map((a) => AdviceMapper.toDto(a)) };
  },

  /** 移行したあとの advices の生の配列（1件ずつ fromDto で読み、壊れた行は読み飛ばす） */
  rawAdvicesFromRoot(raw: unknown): unknown[] {
    const root = migrateRoot(raw, ADVICE_SCHEMA_VERSION, ADVICE_MIGRATIONS);
    return arr(root.advices, 'advices');
  },

  settingsToDto(s: AdviceSettings): AdviceSettingsDto {
    const snap = s.toSnapshot();
    return {
      schemaVersion: ADVICE_SETTINGS_SCHEMA_VERSION,
      audienceKeywords: snap.audienceKeywords,
      adviceTarget: snap.adviceTarget,
      adviceChecklistIds: snap.adviceChecklistIds,
      noDayOffChecklistIds: snap.noDayOffChecklistIds,
      keywordExclusions: snap.keywordExclusions,
      sourceExclusions: snap.sourceExclusions,
      useAi: snap.useAi,
      showParade: snap.showParade,
      showSky: snap.showSky,
      yearEndIsDayOff: snap.yearEndIsDayOff,
      upcomingSourceIds: snap.upcomingSourceIds,
      birthdays: snap.birthdays,
      kidsMode: snap.kidsMode,
      notification: snap.notification,
      timetableChecklistIds: snap.timetableChecklistIds,
      foldUnusedChecklistIds: snap.foldUnusedChecklistIds,
      updatedAt: snap.updatedAt ? snap.updatedAt.toISOString() : null,
    };
  },

  settingsFromRoot(raw: unknown): AdviceSettings {
    const o = migrateRoot(raw, ADVICE_SETTINGS_SCHEMA_VERSION, ADVICE_SETTINGS_MIGRATIONS);
    const target = o.adviceTarget;
    return domain('adviceSettings', () =>
      AdviceSettings.restore({
        audienceKeywords: stringArray(o.audienceKeywords, 'audienceKeywords'),
        adviceTarget: target as AdviceTarget,
        adviceChecklistIds: stringArray(o.adviceChecklistIds, 'adviceChecklistIds'),
        noDayOffChecklistIds: stringArray(o.noDayOffChecklistIds ?? [], 'noDayOffChecklistIds'),
        keywordExclusions: keywordExclusionsFromRaw(o.keywordExclusions, 'keywordExclusions'),
        sourceExclusions: sourceExclusionsFromRaw(o.sourceExclusions, 'sourceExclusions'),
        useAi: bool(o, 'useAi', 'adviceSettings'),
        showParade: bool(o, 'showParade', 'adviceSettings'),
        showSky: bool(o, 'showSky', 'adviceSettings'),
        yearEndIsDayOff: bool(o, 'yearEndIsDayOff', 'adviceSettings'),
        upcomingSourceIds: stringArray(o.upcomingSourceIds, 'upcomingSourceIds'),
        birthdays: birthdaysFromRaw(o.birthdays, 'birthdays'),
        kidsMode: bool(o, 'kidsMode', 'adviceSettings'),
        notification: notificationFromRaw(o.notification, 'notification'),
        timetableChecklistIds: stringArray(o.timetableChecklistIds, 'timetableChecklistIds'),
        foldUnusedChecklistIds: stringArray(o.foldUnusedChecklistIds, 'foldUnusedChecklistIds'),
        updatedBy: null,
        updatedAt: o.updatedAt === null || o.updatedAt === undefined ? null : parseDate(o, 'updatedAt', 'adviceSettings'),
      }),
    );
  },
};
