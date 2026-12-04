import { Advice, basisOf, RegenerationLimitError } from '../../domain/advice/Advice';
import { AdviceContext, type AdviceEntry } from '../../domain/advice/AdviceContext';
import type { AdviceRepository } from '../../domain/advice/AdviceRepository';
import type { AdviceTemplate } from '../../domain/advice/AdviceTemplate';
import type { AdviceSettings } from '../../domain/advice/AdviceSettings';
import { adviceTargetDate, isDayOff, skipDaysOff, type DayLabel } from '../../domain/advice/targetDate';
import type { Clock } from '../../domain/shared/Clock';
import type { LocalDate } from '../../domain/shared/LocalDate';
import type { AdviceInfo, AdviceInfoQuery } from './AdviceInfoQuery';
import type { AdviceSettingsRepository } from './AdviceSettingsRepository';
import type { FallbackAdvisor } from './FallbackAdvisor';
import { WeatherUnavailableError, type GeoPoint, type WeatherGateway } from './WeatherGateway';

export interface AdviceChecklistRef {
  id: string;
  name: string;
}

/** そのリストの対象日（お休みの日を飛ばした後）と、その日の情報 */
interface ResolvedTarget {
  date: LocalDate;
  dayLabel: DayLabel;
  isDayOff: boolean;
  info: AdviceInfo;
}

/** 管理画面 S8 の1行: そのリストの対象日と、保存済みのアドバイス（まだ無ければ null） */
export interface AdviceForList {
  checklistId: string;
  date: LocalDate;
  dayLabel: DayLabel;
  advice: Advice | null;
}

interface TargetInfo {
  date: LocalDate;
  dayLabel: DayLabel;
  /** 自分向けの語が未登録（画面に「設定で登録してください」を出す） */
  audienceEmpty: boolean;
}

export type AdviceResult =
  /** 設定でこのリストには出さない */
  | { status: 'disabled' }
  | ({ status: 'ready'; advice: Advice } & TargetInfo)
  /** 天気が取れない（保存しない。次に開いたとき再挑戦） */
  | ({ status: 'weatherUnavailable'; entries: AdviceEntry[]; notices: AdviceEntry[] } & TargetInfo);

export interface AdviceServiceDeps {
  repository: AdviceRepository;
  settings: AdviceSettingsRepository;
  info: AdviceInfoQuery;
  weather: WeatherGateway;
  advisor: FallbackAdvisor;
  template: AdviceTemplate;
  clock: Clock;
  location: GeoPoint;
  /** この時刻より前は今日、以降は明日（12） */
  switchHour: number;
  /** 作り直しの上限（3） */
  regenerationLimit: number;
}

/**
 * 明日（今日）のアドバイス（design-advice.md 1.2）。保存済みを探す → 材料集め → 生成 → 保存 の段取りだけ。
 * 絞り込みは登録情報、文面は advisor、検証は Advice が行う
 */
export class AdviceService {
  /** 生成中の Promise（リスト・日付ごと。同時に呼ばれても生成は1回） */
  private readonly inflight = new Map<string, Promise<AdviceResult>>();

  constructor(private readonly deps: AdviceServiceDeps) {}

  /** 中継サーバーがあり AI のアドバイスが使えるビルドか */
  get aiAvailable(): boolean {
    return this.deps.advisor.hasPrimary;
  }

  get regenerationLimit(): number {
    return this.deps.regenerationLimit;
  }

  /** 基準の対象日（12時前は今日、以降は明日）。リストごとの対象日は、ここからお休みの日を飛ばした日（Q-A38） */
  target(): { date: LocalDate; dayLabel: DayLabel } {
    return adviceTargetDate(this.deps.clock.now(), this.deps.switchHour);
  }

  /** そのリストの対象日のアドバイス。保存済みがあればそれ、無ければ作って保存して返す */
  getOrCreate(checklist: AdviceChecklistRef): Promise<AdviceResult> {
    const { date } = this.target();
    // 基準の日ごとにまとめる（お休みの日を飛ばした先は、同じ基準の日なら同じ）
    const key = `${checklist.id}|${date.toString()}`;
    const running = this.inflight.get(key);
    if (running) return running;
    const p = this.createIfMissing(checklist).finally(() => this.inflight.delete(key));
    this.inflight.set(key, p);
    return p;
  }

  /** 管理画面から: 対象日のアドバイスを作り直す（上限を超えたら RegenerationLimitError、天気が取れなければ WeatherUnavailableError） */
  async regenerate(checklist: AdviceChecklistRef): Promise<Advice> {
    const settings = await this.deps.settings.load();
    const target = await this.resolveTarget(checklist, settings);
    const existing = await this.deps.repository.find(checklist.id, target.date);
    // Gemini を無駄に呼ばないよう、先に回数を確かめる（保存時にも確かめる）
    if (existing !== null && existing.regenerationCount >= this.deps.regenerationLimit) {
      throw new RegenerationLimitError(this.deps.regenerationLimit);
    }
    const made = await this.make(checklist, settings, target);
    if (made.status !== 'made') throw new WeatherUnavailableError();
    return this.deps.repository.replace(made.advice, this.deps.regenerationLimit);
  }

  /** 管理画面用: アドバイスを出すリストごとの対象日と保存済みアドバイス（対象日はリストごとに違うことがある） */
  async listForTargets(checklists: readonly AdviceChecklistRef[]): Promise<AdviceForList[]> {
    const settings = await this.deps.settings.load();
    const enabled = checklists.filter((c) => settings.isAdviceEnabledFor(c.id));
    return Promise.all(
      enabled.map(async (c) => {
        const { date, dayLabel } = await this.resolveTarget(c, settings);
        return { checklistId: c.id, date, dayLabel, advice: await this.deps.repository.find(c.id, date) };
      }),
    );
  }

  /** 保存済みのアドバイスが変わった（自分・相手の作り直し） */
  subscribe(listener: () => void): () => void {
    return this.deps.repository.subscribe(listener);
  }

  private async createIfMissing(checklist: AdviceChecklistRef): Promise<AdviceResult> {
    const settings = await this.deps.settings.load();
    if (!settings.isAdviceEnabledFor(checklist.id)) return { status: 'disabled' };
    const target = await this.resolveTarget(checklist, settings);
    const { date, dayLabel } = target;
    const audienceEmpty = settings.audience.isEmpty;
    const saved = await this.deps.repository.find(checklist.id, date);
    if (saved !== null) return { status: 'ready', advice: saved, date, dayLabel, audienceEmpty };
    const made = await this.make(checklist, settings, target);
    if (made.status === 'weatherUnavailable') {
      return { status: 'weatherUnavailable', entries: made.entries, notices: made.notices, date, dayLabel, audienceEmpty };
    }
    // 相手が先に保存していれば、そちらを表示する
    const stored = await this.deps.repository.saveIfAbsent(made.advice);
    return { status: 'ready', advice: stored, date, dayLabel, audienceEmpty };
  }

  /**
   * そのリストの対象日。基準の対象日がお休みの日（土日祝日で情報なし。リストの設定がオンのとき）なら、
   * 次のお休みでない日まで飛ばす（Q-A38）。その日の情報も一緒に返す
   */
  private async resolveTarget(checklist: AdviceChecklistRef, settings: AdviceSettings): Promise<ResolvedTarget> {
    // リストごとの設定で、使う語・使う資料を絞る（Q-A29）
    const filter = { audience: settings.audienceFor(checklist.id), usesSource: (id: string) => settings.usesSource(id, checklist.id) };
    const weekendIsDayOff = settings.treatsWeekendAsDayOff(checklist.id);
    const r = await skipDaysOff(this.target(), async (date) => {
      const info = await this.deps.info.infoFor(date, filter);
      return { off: isDayOff(date, info.entries.length, weekendIsDayOff), value: info };
    });
    return { date: r.date, dayLabel: r.dayLabel, isDayOff: r.isDayOff, info: r.value };
  }

  private async make(
    checklist: AdviceChecklistRef,
    settings: AdviceSettings,
    target: ResolvedTarget,
  ): Promise<{ status: 'made'; advice: Advice } | { status: 'weatherUnavailable'; entries: AdviceEntry[]; notices: AdviceEntry[] }> {
    const { clock, weather, advisor, template, location } = this.deps;
    const { date, dayLabel } = target;
    const audience = settings.audienceFor(checklist.id);
    const { entries, notices } = target.info;
    let forecast;
    try {
      forecast = await weather.fetchDaily(location, date);
    } catch (e) {
      if (e instanceof WeatherUnavailableError) return { status: 'weatherUnavailable', entries, notices };
      throw e;
    }
    const context = AdviceContext.create({
      date,
      dayLabel,
      listName: checklist.name,
      forecast,
      entries,
      notices,
      audience,
      isDayOff: target.isDayOff,
    });
    const result = await advisor.advise(context, template, settings.useAi);
    const advice = Advice.create({
      checklistId: checklist.id,
      date,
      template,
      texts: result.output.texts,
      source: result.source,
      fallbackReason: result.fallbackReason,
      basis: basisOf(context, result.output.relatedEntryIndexes),
      generatedAt: clock.now(),
    });
    return { status: 'made', advice };
  }
}
