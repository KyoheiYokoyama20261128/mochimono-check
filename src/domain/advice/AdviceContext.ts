import type { AdviceRequestPayload } from '../../../contract/relay';
import { ADVICE_LIMITS } from '../../../contract/relay';
import type { AudienceKeywords } from '../info/AudienceKeywords';
import type { LocalDate } from '../shared/LocalDate';
import type { DailyForecast, PeriodWeather } from '../weather/DailyForecast';
import { classifyWeatherCode, weatherLabel } from '../weather/weatherCode';
import type { AdviceTemplate } from './AdviceTemplate';
import { weekdayText, type DayLabel } from './targetDate';

/** アドバイスの材料にする情報1件（項目＋資料の題名） */
export interface AdviceEntry {
  readonly heading: string;
  readonly targets: readonly string[];
  readonly content: string;
  readonly sourceTitle: string;
}

export interface AdviceContextParams {
  date: LocalDate;
  dayLabel: DayLabel;
  listName: string;
  forecast: DailyForecast;
  /** 対象日の情報（自分向けの語で絞り込み・重複のまとめ済み） */
  entries: readonly AdviceEntry[];
  /** 今月のお知らせ（日付のない項目） */
  notices: readonly AdviceEntry[];
  audience: AudienceKeywords;
  isDayOff: boolean;
}

function periodPayload(p: PeriodWeather | null) {
  if (p === null) return null;
  return { temp: p.temp, precipitation: p.precipitation, summary: weatherLabel(classifyWeatherCode(p.weatherCode)) };
}

function clip(text: string, max: number): string {
  const chars = [...text];
  return chars.length > max ? chars.slice(0, max).join('') : text;
}

/** アドバイスの材料（値オブジェクト。design-advice.md 1.1） */
export class AdviceContext {
  readonly date: LocalDate;
  readonly dayLabel: DayLabel;
  readonly listName: string;
  readonly forecast: DailyForecast;
  readonly entries: readonly AdviceEntry[];
  readonly notices: readonly AdviceEntry[];
  readonly audience: AudienceKeywords;
  readonly isDayOff: boolean;

  private constructor(p: AdviceContextParams) {
    this.date = p.date;
    this.dayLabel = p.dayLabel;
    this.listName = p.listName;
    this.forecast = p.forecast;
    this.entries = Object.freeze([...p.entries]);
    this.notices = Object.freeze([...p.notices]);
    this.audience = p.audience;
    this.isDayOff = p.isDayOff;
    Object.freeze(this);
  }

  static create(params: AdviceContextParams): AdviceContext {
    return new AdviceContext(params);
  }

  /** Gemini に渡す項目（上限まで）。relatedEntries の番号はこの並びの番号 */
  get externalEntries(): readonly AdviceEntry[] {
    return this.entries.slice(0, ADVICE_LIMITS.entriesMax);
  }

  /**
   * 中継サーバー（Gemini）に送る形。外部に送る内容はここだけで作る。
   * 内部の ID・作成者・日時は送らない（design-advice.md 1.1）
   */
  toExternalPayload(template: AdviceTemplate): AdviceRequestPayload {
    const f = this.forecast;
    const max = ADVICE_LIMITS.textMaxLength;
    return {
      date: this.date.toString(),
      weekday: weekdayText(this.date),
      dayLabel: this.dayLabel,
      listName: this.listName,
      isDayOff: this.isDayOff,
      template: template.sections.map((s) => ({ id: s.id, label: s.label, instruction: s.instruction, maxLength: s.maxLength })),
      audienceKeywords: [...this.audience.words],
      weather: {
        summary: weatherLabel(f.weather),
        tempMax: f.tempMax,
        tempMin: f.tempMin,
        precipitationSum: f.precipitationSum,
        precipitationProbabilityMax: f.precipitationProbabilityMax,
        windSpeedMax: f.windSpeedMax,
        uvIndexMax: f.uvIndexMax,
        sunset: f.sunset,
        morning: periodPayload(f.morning),
        evening: periodPayload(f.evening),
      },
      entries: this.externalEntries.map((e) => ({
        heading: e.heading,
        targets: [...e.targets],
        content: clip(e.content, max),
        sourceTitle: e.sourceTitle,
      })),
      notices: this.notices
        .slice(0, ADVICE_LIMITS.noticesMax)
        .map((e) => ({ heading: e.heading, content: clip(e.content, max), sourceTitle: e.sourceTitle })),
    };
  }
}
