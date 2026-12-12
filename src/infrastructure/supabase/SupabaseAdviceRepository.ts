import type { AdviceSettingsRepository } from '../../application/advice/AdviceSettingsRepository';
import { OfflineError } from '../../application/errors';
import { Advice, RegenerationLimitError } from '../../domain/advice/Advice';
import type { AdviceRepository } from '../../domain/advice/AdviceRepository';
import { AdviceSettings, type AdviceTarget } from '../../domain/advice/AdviceSettings';
import type { HouseholdId } from '../../domain/household/Member';
import { LocalDate } from '../../domain/shared/LocalDate';
import type { ResumeEventSource } from '../BrowserLifecycle';
import { basisFromRaw, birthdaysFromRaw, keywordExclusionsFromRaw, sectionsFromRaw, sourceExclusionsFromRaw } from '../serialization/advice/AdviceMapper';
import { CorruptDataError } from '../serialization/errors';
import { isRecord, parseDate, requireNumber, requireString } from '../serialization/fieldReaders';
import type { AdviceRemoteApi, AdviceSettingsPayload, DailyAdvicePayload } from './AdviceRemoteApi';
import { remoteErrorCode, toAppError, toRemoteCallError } from './errors';
import { RemoteChangeNotifier } from './RemoteChangeNotifier';

export interface SupabaseAdviceRepositoryOptions {
  lifecycle?: ResumeEventSource;
  logger?: Pick<Console, 'warn'>;
  coalesceMs?: number;
  closeDelayMs?: number;
}

function rec(v: unknown, path: string): Record<string, unknown> {
  if (!isRecord(v)) throw new CorruptDataError(`${path} がオブジェクトではありません`);
  return v;
}

function stringArray(v: unknown, path: string): string[] {
  if (!Array.isArray(v) || v.some((x) => typeof x !== 'string')) throw new CorruptDataError(`${path} が不正です`);
  return v as string[];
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
        updatedBy: typeof o.updated_by === 'string' ? o.updated_by : null,
        updatedAt: parseDate(o, 'updated_at', path),
      });
    } catch (e) {
      if (e instanceof CorruptDataError) throw e;
      throw new CorruptDataError(`${path} が不正です`, { cause: e });
    }
  },
};

const isNetwork = (e: unknown) => e instanceof OfflineError || toRemoteCallError(e).kind === 'network';

/** 共有モードのアドバイス（世帯でリスト・日付ごとに1件）。読み込みは select、書き込みは RPC */
export class SupabaseAdviceRepository implements AdviceRepository {
  private readonly notifier: RemoteChangeNotifier;
  private readonly logger: Pick<Console, 'warn'>;

  constructor(
    private readonly api: AdviceRemoteApi,
    private readonly householdId: HouseholdId,
    options: SupabaseAdviceRepositoryOptions = {},
  ) {
    this.logger = options.logger ?? console;
    this.notifier = new RemoteChangeNotifier((h) => api.subscribeAdvices(householdId, h), options);
  }

  async find(checklistId: string, date: LocalDate): Promise<Advice | null> {
    let row: unknown;
    try {
      row = await this.api.fetchAdvice(this.householdId, checklistId, date.toString());
    } catch (e) {
      throw toAppError(e, 'read');
    }
    return row === null ? null : this.parse(row);
  }

  async findByDate(date: LocalDate): Promise<Advice[]> {
    let rows: unknown[];
    try {
      rows = await this.api.fetchAdvicesByDate(this.householdId, date.toString());
    } catch (e) {
      throw toAppError(e, 'read');
    }
    return rows.map((r) => this.parse(r)).filter((a): a is Advice => a !== null);
  }

  async saveIfAbsent(advice: Advice): Promise<Advice> {
    let row: unknown;
    try {
      row = await this.api.saveDailyAdvice(SupabaseAdviceRowMapper.toPayload(advice));
    } catch (e) {
      throw toAppError(e, 'write', { checklistId: advice.checklistId });
    }
    this.notifier.notifyLocal();
    return this.parse(row) ?? advice;
  }

  async replace(advice: Advice, limit: number): Promise<Advice> {
    let row: unknown;
    try {
      row = await this.api.regenerateDailyAdvice(SupabaseAdviceRowMapper.toPayload(advice));
    } catch (e) {
      const r = isNetwork(e) ? null : toRemoteCallError(e);
      if (r !== null && remoteErrorCode(r) === 'regeneration_limit') throw new RegenerationLimitError(limit);
      throw toAppError(e, 'write', { checklistId: advice.checklistId });
    }
    this.notifier.notifyLocal();
    const stored = this.parse(row);
    if (stored === null) throw toAppError(new Error('regenerate_daily_advice の応答が不正です'), 'write');
    return stored;
  }

  subscribe(listener: () => void): () => void {
    return this.notifier.subscribe(listener);
  }

  /** 読めない行は読み飛ばす（サーバーのデータは消さない） */
  private parse(row: unknown): Advice | null {
    try {
      return SupabaseAdviceRowMapper.fromRow(row);
    } catch (e) {
      this.logger.warn('[mochimono-check] 読めないアドバイスを読み飛ばしました', e);
      return null;
    }
  }
}

/** 共有モードのアドバイスの設定（世帯で1つ。後勝ち）。通信できなければ最後に読んだ設定を返す */
export class SupabaseAdviceSettingsRepository implements AdviceSettingsRepository {
  private readonly notifier: RemoteChangeNotifier;
  private readonly logger: Pick<Console, 'warn'>;
  private cached: AdviceSettings | null = null;

  constructor(
    private readonly api: AdviceRemoteApi,
    private readonly householdId: HouseholdId,
    options: SupabaseAdviceRepositoryOptions = {},
  ) {
    this.logger = options.logger ?? console;
    this.notifier = new RemoteChangeNotifier((h) => api.subscribeSettings(householdId, h), options);
  }

  async load(): Promise<AdviceSettings> {
    let row: unknown;
    try {
      row = await this.api.fetchSettings(this.householdId);
    } catch (e) {
      if (isNetwork(e) && this.cached !== null) return this.cached;
      throw toAppError(e, 'read');
    }
    let settings = AdviceSettings.defaults();
    if (row !== null) {
      try {
        settings = SupabaseAdviceRowMapper.settingsFromRow(row);
      } catch (e) {
        this.logger.warn('[mochimono-check] アドバイスの設定が読めないため、既定の設定を使います', e);
      }
    }
    this.cached = settings;
    return settings;
  }

  async save(settings: AdviceSettings): Promise<void> {
    let row: unknown;
    try {
      row = await this.api.saveSettings(SupabaseAdviceRowMapper.settingsToPayload(settings));
    } catch (e) {
      throw toAppError(e, 'write');
    }
    try {
      this.cached = SupabaseAdviceRowMapper.settingsFromRow(row);
    } catch {
      this.cached = settings;
    }
    this.notifier.notifyLocal();
  }

  subscribe(listener: () => void): () => void {
    return this.notifier.subscribe(listener);
  }
}
