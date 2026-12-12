import { Advice, basisOf, RegenerationLimitError } from '../../domain/advice/Advice';
import { AdviceContext, type AdviceEntry } from '../../domain/advice/AdviceContext';
import type { AdviceRepository } from '../../domain/advice/AdviceRepository';
import type { AdviceTemplate } from '../../domain/advice/AdviceTemplate';
import type { AdviceSettings } from '../../domain/advice/AdviceSettings';
import { adviceTargetDate, isDayOff, skipDaysOff, type DayLabel } from '../../domain/advice/targetDate';
import type { Clock } from '../../domain/shared/Clock';
import type { LocalDate } from '../../domain/shared/LocalDate';
import type { AdviceInfo, AdviceInfoFilter, AdviceInfoQuery, UpcomingEntry } from './AdviceInfoQuery';
import type { AdviceSettingsRepository } from './AdviceSettingsRepository';
import type { FallbackAdvisor } from './FallbackAdvisor';
import type { HolidayCalendar } from './HolidayCalendar';
import { WeatherUnavailableError, type GeoPoint, type WeatherFailureReason, type WeatherGateway } from './WeatherGateway';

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

/**
 * アドバイスを作っている途中の段階（画面の進み具合に使う。design-advice.md 5.2）。
 * collecting: 保存済み・登録情報を確かめる → weather: 天気予報を取る → writing: 文を作る → saving: 保存する
 */
export type AdvicePhase = 'collecting' | 'weather' | 'writing' | 'saving';

export interface AdviceProgress {
  phase: AdvicePhase;
  /** AI（Gemini）で作るか（false ならルールで、すぐ終わる） */
  ai: boolean;
}

export type AdviceProgressListener = (progress: AdviceProgress) => void;

interface Inflight {
  promise: Promise<AdviceResult>;
  listeners: Set<AdviceProgressListener>;
  last: AdviceProgress | null;
}

interface TargetInfo {
  date: LocalDate;
  dayLabel: DayLabel;
  /** 自分向けの語が未登録（画面に「設定で登録してください」を出す） */
  audienceEmpty: boolean;
  /**
   * この先1週間の情報（Q-A41。対象日の次の日から。スイッチがオンの資料だけ）。
   * 開くたびに登録情報から集める（アドバイスには保存せず、advisor にも渡さない）
   */
  upcoming: UpcomingEntry[];
}

export type AdviceResult =
  /** 設定でこのリストには出さない */
  | { status: 'disabled' }
  | ({ status: 'ready'; advice: Advice } & TargetInfo)
  /** 天気が取れない（保存しない。次に開いたとき再挑戦）。reason は取れなかった理由（分かれば。画面に小さく出す） */
  | ({ status: 'weatherUnavailable'; entries: AdviceEntry[]; notices: AdviceEntry[]; reason: WeatherFailureReason | null } & TargetInfo);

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
  /** 「この先1週間の情報」の日数（7。対象日の次の日から） */
  upcomingDays: number;
  /** 祝日の一覧（Q-A44）。省略・取れないときは祝日を計算で判定する */
  holidays?: HolidayCalendar;
}

/**
 * 明日（今日）のアドバイス（design-advice.md 1.2）。保存済みを探す → 材料集め → 生成 → 保存 の段取りだけ。
 * 絞り込みは登録情報、文面は advisor、検証は Advice が行う
 */
export class AdviceService {
  /** 生成中の Promise と進み具合の通知先（リスト・日付ごと。同時に呼ばれても生成は1回） */
  private readonly inflight = new Map<string, Inflight>();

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

  /**
   * そのリストの対象日のアドバイス。保存済みがあればそれ、無ければ作って保存して返す。
   * onProgress には作っている途中の段階を知らせる（生成中に2回目に呼んだときは、いまの段階からすぐ知らせる）
   */
  getOrCreate(checklist: AdviceChecklistRef, onProgress?: AdviceProgressListener): Promise<AdviceResult> {
    const { date } = this.target();
    // 基準の日ごとにまとめる（お休みの日を飛ばした先は、同じ基準の日なら同じ）
    const key = `${checklist.id}|${date.toString()}`;
    const running = this.inflight.get(key);
    if (running) {
      if (onProgress) {
        running.listeners.add(onProgress);
        if (running.last !== null) onProgress(running.last);
      }
      return running.promise;
    }
    const entry: Inflight = { promise: Promise.resolve({ status: 'disabled' }), listeners: new Set(), last: null };
    if (onProgress) entry.listeners.add(onProgress);
    const emit: AdviceProgressListener = (p) => {
      entry.last = p;
      for (const l of entry.listeners) l(p);
    };
    entry.promise = this.createIfMissing(checklist, emit).finally(() => this.inflight.delete(key));
    this.inflight.set(key, entry);
    return entry.promise;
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
    if (made.status !== 'made') throw new WeatherUnavailableError(made.reason === null ? undefined : { reason: made.reason });
    return this.deps.repository.replace(made.advice, this.deps.regenerationLimit);
  }

  /**
   * チェック画面を開いたときに、そのリストの対象日の天気を先に取っておく（design-advice.md 3.5）。
   * 準備OKになってから取り始めるのではなく、持ち物をチェックしているあいだに取り終えておき、待ち時間と取り損ねを減らす。
   * 取った予報は天気の取得先（CachingWeatherGateway）が覚えていて、アドバイスを作るときに使う。
   * アドバイスを出さないリスト・保存済みのアドバイスがあるリストでは取らない。失敗しても例外にしない（準備OKのときに取り直す）
   */
  async prefetchWeather(checklistId: string): Promise<void> {
    try {
      const settings = await this.deps.settings.load();
      if (!settings.isAdviceEnabledFor(checklistId)) return;
      const { date } = await this.resolveTarget({ id: checklistId }, settings);
      if ((await this.deps.repository.find(checklistId, date)) !== null) return;
      await this.deps.weather.fetchDaily(this.deps.location, date);
    } catch {
      // 先読みなので何もしない
    }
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

  private async createIfMissing(checklist: AdviceChecklistRef, emit: AdviceProgressListener): Promise<AdviceResult> {
    const settings = await this.deps.settings.load();
    if (!settings.isAdviceEnabledFor(checklist.id)) return { status: 'disabled' };
    const ai = this.deps.advisor.hasPrimary && settings.useAi;
    emit({ phase: 'collecting', ai });
    const target = await this.resolveTarget(checklist, settings);
    const { date, dayLabel } = target;
    const audienceEmpty = settings.audience.isEmpty;
    const [saved, upcoming] = await Promise.all([
      this.deps.repository.find(checklist.id, date),
      this.upcomingFor(checklist, settings, date),
    ]);
    const info = { date, dayLabel, audienceEmpty, upcoming };
    if (saved !== null) return { status: 'ready', advice: saved, ...info };
    const made = await this.make(checklist, settings, target, (phase) => emit({ phase, ai }));
    if (made.status === 'weatherUnavailable') {
      return { status: 'weatherUnavailable', entries: made.entries, notices: made.notices, reason: made.reason, ...info };
    }
    // 相手が先に保存していれば、そちらを表示する
    emit({ phase: 'saving', ai });
    const stored = await this.deps.repository.saveIfAbsent(made.advice);
    return { status: 'ready', advice: stored, ...info };
  }

  /** そのリストで使う語・使う資料（Q-A29） */
  private filterFor(checklist: Pick<AdviceChecklistRef, 'id'>, settings: AdviceSettings): AdviceInfoFilter {
    return { audience: settings.audienceFor(checklist.id), usesSource: (id: string) => settings.usesSource(id, checklist.id) };
  }

  /**
   * この先1週間の情報（Q-A41）。対象日の次の日から upcomingDays 日分で、そのリストで使う資料のうち
   * 「この先1週間の情報に出す」がオンの資料だけ。オンの資料が1つも無ければ集めない
   */
  private async upcomingFor(checklist: AdviceChecklistRef, settings: AdviceSettings, date: LocalDate): Promise<UpcomingEntry[]> {
    if (settings.upcomingSourceIds.length === 0 || this.deps.upcomingDays <= 0) return [];
    const base = this.filterFor(checklist, settings);
    const filter = { ...base, usesSource: (id: string) => base.usesSource(id) && settings.showsUpcoming(id) };
    return this.deps.info.upcomingFor(date.plusDays(1), date.plusDays(this.deps.upcomingDays), filter);
  }

  /**
   * そのリストの対象日。基準の対象日がお休みの日（土日祝日で情報なし。リストの設定がオンのとき）なら、
   * 次のお休みでない日まで飛ばす（Q-A38）。その日の情報も一緒に返す
   */
  private async resolveTarget(checklist: Pick<AdviceChecklistRef, 'id'>, settings: AdviceSettings): Promise<ResolvedTarget> {
    // リストごとの設定で、使う語・使う資料を絞る（Q-A29）
    const filter = this.filterFor(checklist, settings);
    const rule = settings.dayOffRuleFor(checklist.id);
    const holidays = (await this.deps.holidays?.load().catch(() => null)) ?? null;
    const r = await skipDaysOff(this.target(), async (date) => {
      const info = await this.deps.info.infoFor(date, filter);
      return { off: isDayOff(date, info.entries.length, rule, holidays), value: info };
    });
    return { date: r.date, dayLabel: r.dayLabel, isDayOff: r.isDayOff, info: r.value };
  }

  private async make(
    checklist: AdviceChecklistRef,
    settings: AdviceSettings,
    target: ResolvedTarget,
    onPhase: (phase: 'weather' | 'writing') => void = () => {},
  ): Promise<
    | { status: 'made'; advice: Advice }
    | { status: 'weatherUnavailable'; entries: AdviceEntry[]; notices: AdviceEntry[]; reason: WeatherFailureReason | null }
  > {
    const { clock, weather, advisor, template, location } = this.deps;
    const { date, dayLabel } = target;
    const audience = settings.audienceFor(checklist.id);
    const { entries, notices } = target.info;
    let forecast;
    onPhase('weather');
    try {
      forecast = await weather.fetchDaily(location, date);
    } catch (e) {
      if (e instanceof WeatherUnavailableError) return { status: 'weatherUnavailable', entries, notices, reason: e.reason };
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
    onPhase('writing');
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
