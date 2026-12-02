/**
 * 中継サーバー（Cloudflare Workers）とフロントの間でやりとりする形（design-advice.md 3章）。
 * フロント（src/）と worker/ の両方から import する。ブラウザ・Workers の API は使わない（型と純粋な検証関数だけ）。
 */

/** アドバイスの出力テンプレートの1欄 */
export interface AdviceSectionSpecPayload {
  id: string;
  label: string;
  instruction: string;
  maxLength: number;
}

export interface PeriodWeatherPayload {
  temp: number;
  precipitation: number;
  summary: string;
}

/** POST /v1/advice の本文（AdviceContext.toExternalPayload が作る） */
export interface AdviceRequestPayload {
  date: string;
  weekday: string;
  dayLabel: 'today' | 'tomorrow';
  listName: string;
  isDayOff: boolean;
  template: AdviceSectionSpecPayload[];
  audienceKeywords: string[];
  weather: {
    summary: string;
    tempMax: number;
    tempMin: number;
    precipitationSum: number;
    precipitationProbabilityMax: number | null;
    windSpeedMax: number;
    morning: PeriodWeatherPayload | null;
    evening: PeriodWeatherPayload | null;
  };
  entries: { heading: string; targets: string[]; content: string; sourceTitle: string }[];
  notices: { heading: string; content: string; sourceTitle: string }[];
}

/** POST /v1/advice の応答 */
export interface AdviceResponsePayload {
  /** テンプレートの欄の id ごとの文 */
  sections: Record<string, string>;
  /** entries のうちリスト名に関連する項目の番号（0始まり） */
  relatedEntries: number[];
}

/** 上限（3.3） */
export const ADVICE_LIMITS = {
  templateSectionsMax: 5,
  instructionMaxLength: 200,
  sectionMaxLengthMin: 10,
  sectionMaxLengthMax: 120,
  entriesMax: 30,
  noticesMax: 10,
  textMaxLength: 300,
  bodyMaxBytes: 32 * 1024,
} as const;

/** POST /v1/extract の本文（3.4）。text と images のどちらか一方 */
export interface ExtractRequestPayload {
  title: string;
  period: { from: string; to: string };
  text: string | null;
  images: { mimeType: 'image/jpeg' | 'image/png'; data: string }[] | null;
}

/** 読み取った項目（年は書かせない） */
export interface ExtractedEntryPayload {
  month: number | null;
  day: number | null;
  heading: string;
  targets: string[];
  content: string;
}

/** POST /v1/extract の応答 */
export interface ExtractResponsePayload {
  title: string;
  entries: ExtractedEntryPayload[];
  notes: string | null;
}

export const EXTRACT_LIMITS = {
  imagesMax: 10,
  imageMaxBytes: 1.5 * 1024 * 1024,
  bodyMaxBytes: 20 * 1024 * 1024,
  textMaxLength: 30000,
  entriesMax: 400,
} as const;

/** エラー応答 */
export interface RelayErrorPayload {
  error: { code: RelayErrorCode; message: string };
}

export type RelayErrorCode =
  | 'bad_request'
  | 'forbidden_origin'
  | 'not_found'
  | 'method_not_allowed'
  | 'too_large'
  | 'daily_limit'
  | 'upstream_error'
  | 'internal';

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/**
 * /v1/advice の応答を検証する。テンプレートの欄がすべてあり、各 1〜maxLength 文字・改行なしなら値を返す。
 * relatedEntries は範囲外・重複を捨てる。不正なら null
 */
export function parseAdviceResponse(
  value: unknown,
  template: readonly AdviceSectionSpecPayload[],
  entriesCount: number,
): AdviceResponsePayload | null {
  if (!isRecord(value) || !isRecord(value.sections)) return null;
  const sections: Record<string, string> = {};
  for (const spec of template) {
    const text = value.sections[spec.id];
    if (typeof text !== 'string') return null;
    const t = text.trim();
    if (t.length === 0 || /[\r\n]/.test(t) || [...t].length > spec.maxLength) return null;
    sections[spec.id] = t;
  }
  const related: number[] = [];
  if (Array.isArray(value.relatedEntries)) {
    for (const n of value.relatedEntries) {
      if (typeof n === 'number' && Number.isInteger(n) && n >= 0 && n < entriesCount && !related.includes(n)) {
        related.push(n);
      }
    }
  }
  return { sections, relatedEntries: related.sort((a, b) => a - b) };
}

/** /v1/extract の応答を検証する。不正な行は捨て、形が違えば null */
export function parseExtractResponse(value: unknown): ExtractResponsePayload | null {
  if (!isRecord(value) || !Array.isArray(value.entries)) return null;
  const entries: ExtractedEntryPayload[] = [];
  for (const e of value.entries.slice(0, EXTRACT_LIMITS.entriesMax)) {
    if (!isRecord(e) || typeof e.content !== 'string') continue;
    const month = typeof e.month === 'number' && Number.isInteger(e.month) && e.month >= 1 && e.month <= 12 ? e.month : null;
    const day = typeof e.day === 'number' && Number.isInteger(e.day) && e.day >= 1 && e.day <= 31 ? e.day : null;
    entries.push({
      month,
      day: month === null ? null : day,
      heading: typeof e.heading === 'string' ? e.heading : '',
      targets: Array.isArray(e.targets) ? e.targets.filter((t): t is string => typeof t === 'string') : [],
      content: e.content,
    });
  }
  return {
    title: typeof value.title === 'string' ? value.title : '',
    entries,
    notes: typeof value.notes === 'string' && value.notes.trim().length > 0 ? value.notes : null,
  };
}
