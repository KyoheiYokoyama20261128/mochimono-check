import { Advice, basisOf, RegenerationLimitError } from '../../domain/advice/Advice';
import { AdviceContext, type AdviceEntry } from '../../domain/advice/AdviceContext';
import type { AdviceRepository } from '../../domain/advice/AdviceRepository';
import type { AdviceTemplate } from '../../domain/advice/AdviceTemplate';
import { adviceTargetDate, isDayOff, type DayLabel } from '../../domain/advice/targetDate';
import type { Clock } from '../../domain/shared/Clock';
import type { LocalDate } from '../../domain/shared/LocalDate';
import type { AdviceInfoQuery } from './AdviceInfoQuery';
import type { AdviceSettingsRepository } from './AdviceSettingsRepository';
import type { FallbackAdvisor } from './FallbackAdvisor';
import { WeatherUnavailableError, type GeoPoint, type WeatherGateway } from './WeatherGateway';

export interface AdviceChecklistRef {
  id: string;
  name: string;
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

  /** いまの対象日（12時前は今日、以降は明日） */
  target(): { date: LocalDate; dayLabel: DayLabel } {
    return adviceTargetDate(this.deps.clock.now(), this.deps.switchHour);
  }

  /** そのリストの対象日のアドバイス。保存済みがあればそれ、無ければ作って保存して返す */
  getOrCreate(checklist: AdviceChecklistRef): Promise<AdviceResult> {
    const { date } = this.target();
    const key = `${checklist.id}|${date.toString()}`;
    const running = this.inflight.get(key);
    if (running) return running;
    const p = this.createIfMissing(checklist).finally(() => this.inflight.delete(key));
    this.inflight.set(key, p);
    return p;
  }

  /** 管理画面から: 対象日のアドバイスを作り直す（上限を超えたら RegenerationLimitError、天気が取れなければ WeatherUnavailableError） */
  async regenerate(checklist: AdviceChecklistRef): Promise<Advice> {
    const { date } = this.target();
    const existing = await this.deps.repository.find(checklist.id, date);
    // Gemini を無駄に呼ばないよう、先に回数を確かめる（保存時にも確かめる）
    if (existing !== null && existing.regenerationCount >= this.deps.regenerationLimit) {
      throw new RegenerationLimitError(this.deps.regenerationLimit);
    }
    const made = await this.make(checklist);
    if (made.status !== 'made') throw new WeatherUnavailableError();
    return this.deps.repository.replace(made.advice, this.deps.regenerationLimit);
  }

  /** 管理画面用: 対象日の保存済みアドバイスの一覧 */
  async listForTargetDate(): Promise<{ date: LocalDate; dayLabel: DayLabel; advices: Advice[] }> {
    const target = this.target();
    return { ...target, advices: await this.deps.repository.findByDate(target.date) };
  }

  /** 保存済みのアドバイスが変わった（自分・相手の作り直し） */
  subscribe(listener: () => void): () => void {
    return this.deps.repository.subscribe(listener);
  }

  private async createIfMissing(checklist: AdviceChecklistRef): Promise<AdviceResult> {
    const settings = await this.deps.settings.load();
    if (!settings.isAdviceEnabledFor(checklist.id)) return { status: 'disabled' };
    const { date, dayLabel } = this.target();
    const audienceEmpty = settings.audience.isEmpty;
    const saved = await this.deps.repository.find(checklist.id, date);
    if (saved !== null) return { status: 'ready', advice: saved, date, dayLabel, audienceEmpty };
    const made = await this.make(checklist);
    if (made.status === 'weatherUnavailable') {
      return { status: 'weatherUnavailable', entries: made.entries, notices: made.notices, date, dayLabel, audienceEmpty };
    }
    // 相手が先に保存していれば、そちらを表示する
    const stored = await this.deps.repository.saveIfAbsent(made.advice);
    return { status: 'ready', advice: stored, date, dayLabel, audienceEmpty };
  }

  private async make(
    checklist: AdviceChecklistRef,
  ): Promise<{ status: 'made'; advice: Advice } | { status: 'weatherUnavailable'; entries: AdviceEntry[]; notices: AdviceEntry[] }> {
    const { clock, settings: settingsRepo, info, weather, advisor, template, location } = this.deps;
    const { date, dayLabel } = this.target();
    const settings = await settingsRepo.load();
    // リストごとの設定で、使う語・使う資料を絞る（Q-A29）
    const audience = settings.audienceFor(checklist.id);
    const { entries, notices } = await info.infoFor(date, { audience, usesSource: (id) => settings.usesSource(id, checklist.id) });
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
      isDayOff: isDayOff(date, entries.length, settings.treatsWeekendAsDayOff(checklist.id)),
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
