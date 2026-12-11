import { DomainError } from '../checklist/errors';
import { LocalDate } from '../shared/LocalDate';
import type { AdviceContext } from './AdviceContext';
import type { AdviceTemplate } from './AdviceTemplate';
import type { DayLabel } from './targetDate';

export type AdviceSource = 'gemini' | 'rule';
export type FallbackReason = 'unavailable' | 'limit' | 'invalid';

export interface AdviceSection {
  readonly id: string;
  readonly label: string;
  readonly text: string;
}

/** 元になった天気の写し */
export interface AdviceBasisWeather {
  readonly weatherCode: number;
  readonly tempMax: number;
  readonly tempMin: number;
  readonly precipitationSum: number;
  readonly precipitationProbabilityMax: number | null;
  readonly windSpeedMax: number;
  /** UV 指数（1日の最大）。取れなかった・Q-A45 より前に作ったアドバイスは null */
  readonly uvIndexMax: number | null;
  /** 日の入りの時刻 HH:MM。取れなかった・Q-A45 より前に作ったアドバイスは null */
  readonly sunset: string | null;
  readonly morning: { temp: number; precipitation: number; weatherCode: number } | null;
  readonly evening: { temp: number; precipitation: number; weatherCode: number } | null;
  readonly fetchedAt: string;
}

export interface AdviceBasisEntry {
  readonly heading: string;
  readonly content: string;
  readonly sourceTitle: string;
  /** リスト名に関連するか（Gemini が選ぶ。ルール判定のときは全部 true） */
  readonly related: boolean;
}

export interface AdviceBasisNotice {
  readonly heading: string;
  readonly content: string;
  readonly sourceTitle: string;
}

/** アドバイスを作った時点の元情報の写し（design-advice.md 2.4） */
export interface AdviceBasis {
  readonly listName: string;
  readonly dayLabel: DayLabel;
  readonly isDayOff: boolean;
  readonly weather: AdviceBasisWeather;
  readonly entries: readonly AdviceBasisEntry[];
  readonly notices: readonly AdviceBasisNotice[];
}

export interface AdviceSnapshot {
  checklistId: string;
  date: LocalDate;
  sections: AdviceSection[];
  source: AdviceSource;
  fallbackReason: FallbackReason | null;
  regenerationCount: number;
  basis: AdviceBasis;
  generatedAt: Date;
}

export class InvalidAdviceError extends DomainError {}

/** 作り直しの回数を超えた */
export class RegenerationLimitError extends DomainError {
  constructor(readonly limit: number) {
    super(`今日はこれ以上作り直せません（${limit}回まで）`);
  }
}

/** 欄の文の検証（空・改行・長すぎ）。通らなければ InvalidAdviceError */
function validateSectionText(text: unknown, maxLength: number): string {
  if (typeof text !== 'string') throw new InvalidAdviceError('文がありません');
  const t = text.trim();
  if (t.length === 0) throw new InvalidAdviceError('文が空です');
  if (/[\r\n]/.test(t)) throw new InvalidAdviceError('文に改行があります');
  if ([...t].length > maxLength) throw new InvalidAdviceError('文が長すぎます');
  return t;
}

/** テンプレートの全欄の文がそろい、空・改行・長すぎが無いか（Gemini の応答の確認に使う） */
export function isValidAdviceTexts(template: AdviceTemplate, texts: Readonly<Record<string, unknown>>): boolean {
  try {
    for (const spec of template.sections) validateSectionText(texts[spec.id], spec.maxLength);
    return true;
  } catch {
    return false;
  }
}

/** 材料から写しを作る */
export function basisOf(context: AdviceContext, relatedEntryIndexes: readonly number[]): AdviceBasis {
  const f = context.forecast;
  const related = new Set(relatedEntryIndexes);
  return {
    listName: context.listName,
    dayLabel: context.dayLabel,
    isDayOff: context.isDayOff,
    weather: {
      weatherCode: f.weatherCode,
      tempMax: f.tempMax,
      tempMin: f.tempMin,
      precipitationSum: f.precipitationSum,
      precipitationProbabilityMax: f.precipitationProbabilityMax,
      windSpeedMax: f.windSpeedMax,
      uvIndexMax: f.uvIndexMax,
      sunset: f.sunset,
      morning: f.morning ? { ...f.morning } : null,
      evening: f.evening ? { ...f.evening } : null,
      fetchedAt: f.fetchedAt.toISOString(),
    },
    entries: context.entries.map((e, i) => ({
      heading: e.heading,
      content: e.content,
      sourceTitle: e.sourceTitle,
      // Gemini に送らなかった分（上限超え）は関連ありにしておく（見落とし防止）
      related: i >= context.externalEntries.length || related.has(i),
    })),
    notices: context.notices.map((e) => ({ heading: e.heading, content: e.content, sourceTitle: e.sourceTitle })),
  };
}

/** リスト・対象日ごとのアドバイス（エンティティ。design-advice.md 1.1） */
export class Advice {
  private constructor(
    readonly checklistId: string,
    readonly date: LocalDate,
    readonly sections: readonly AdviceSection[],
    readonly source: AdviceSource,
    readonly fallbackReason: FallbackReason | null,
    readonly regenerationCount: number,
    readonly basis: AdviceBasis,
    private readonly generatedAtMs: number,
  ) {
    Object.freeze(this);
  }

  /** テンプレートの欄ごとの文から作る。欄の不足・空・改行・長すぎは InvalidAdviceError */
  static create(params: {
    checklistId: string;
    date: LocalDate;
    template: AdviceTemplate;
    texts: Readonly<Record<string, string>>;
    source: AdviceSource;
    fallbackReason: FallbackReason | null;
    basis: AdviceBasis;
    generatedAt: Date;
    regenerationCount?: number;
  }): Advice {
    const sections = params.template.sections.map((spec) =>
      Object.freeze({ id: spec.id, label: spec.label, text: validateSectionText(params.texts[spec.id], spec.maxLength) }),
    );
    return Advice.restore({
      checklistId: params.checklistId,
      date: params.date,
      sections,
      source: params.source,
      fallbackReason: params.fallbackReason,
      regenerationCount: params.regenerationCount ?? 0,
      basis: params.basis,
      generatedAt: params.generatedAt,
    });
  }

  /** 保存したデータから戻す（形の検証だけ） */
  static restore(s: AdviceSnapshot): Advice {
    if (typeof s.checklistId !== 'string' || s.checklistId.length === 0) throw new InvalidAdviceError('リストがありません');
    if (s.sections.length < 1 || s.sections.length > 5) throw new InvalidAdviceError('欄の数が不正です');
    const sections = s.sections.map((x) => {
      if (typeof x.id !== 'string' || typeof x.label !== 'string') throw new InvalidAdviceError('欄が不正です');
      return Object.freeze({ id: x.id, label: x.label, text: validateSectionText(x.text, 120) });
    });
    if (s.source !== 'gemini' && s.source !== 'rule') throw new InvalidAdviceError('source が不正です');
    if (!Number.isInteger(s.regenerationCount) || s.regenerationCount < 0) throw new InvalidAdviceError('回数が不正です');
    const ms = s.generatedAt.getTime();
    if (Number.isNaN(ms)) throw new InvalidAdviceError('generatedAt が不正です');
    return new Advice(
      s.checklistId,
      LocalDate.of(s.date.year, s.date.month, s.date.day),
      Object.freeze(sections),
      s.source,
      s.fallbackReason,
      s.regenerationCount,
      s.basis,
      ms,
    );
  }

  get generatedAt(): Date {
    return new Date(this.generatedAtMs);
  }

  /** 作り直しで置き換える版（回数を前の版 + 1 にする）。上限を超えたら RegenerationLimitError */
  asRegenerationOf(previous: Advice | null, limit: number): Advice {
    const count = previous ? previous.regenerationCount + 1 : 0;
    if (count > limit) throw new RegenerationLimitError(limit);
    return Advice.restore({ ...this.toSnapshot(), regenerationCount: count });
  }

  toSnapshot(): AdviceSnapshot {
    return {
      checklistId: this.checklistId,
      date: this.date,
      sections: this.sections.map((s) => ({ ...s })),
      source: this.source,
      fallbackReason: this.fallbackReason,
      regenerationCount: this.regenerationCount,
      basis: this.basis,
      generatedAt: this.generatedAt,
    };
  }
}
