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
  /** afterDayOff は土日祝日を飛ばした先の日（お休み明け。Q-A38） */
  dayLabel: 'today' | 'tomorrow' | 'afterDayOff';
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
    /** UV 指数（1日の最大）。取れなければ null。古いフロントは送らない（Q-A44） */
    uvIndexMax?: number | null;
    /** 日の入りの時刻 HH:MM。取れなければ null。古いフロントは送らない（Q-A44） */
    sunset?: string | null;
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
  // 項目・お知らせ・テンプレートをすべて上限まで使っても収まる大きさ（AdviceContext のテストで確かめる）
  bodyMaxBytes: 96 * 1024,
} as const;

/** POST /v1/extract の本文（3.4）。text と images の少なくとも一方（文字のある PDF は両方。images は表の位置を確かめるためのページ画像） */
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

/** POST /v1/items の本文（3.4a。Q-A43）。情報1件の見出しと内容だけ（GeminiItemSuggestionGateway の toItemsRequest が作る） */
export interface ItemsRequestPayload {
  heading: string;
  content: string;
}

/** 持ち物の候補1件（名前は 1〜30文字・改行なし、数量は 1〜99） */
export interface SuggestedItemPayload {
  name: string;
  quantity: number;
}

/** POST /v1/items の応答。持ち物が書かれていなければ items は空 */
export interface ItemsResponsePayload {
  items: SuggestedItemPayload[];
}

/** 上限（3.4a）。見出し・内容は登録情報の項目の上限と同じ。名前・数量は持ち物の上限と同じ */
export const ITEMS_LIMITS = {
  headingMaxLength: 30,
  contentMaxLength: 300,
  itemsMax: 10,
  nameMaxLength: 30,
  quantityMax: 99,
  bodyMaxBytes: 8 * 1024,
} as const;

/** エラー応答 */
export interface RelayErrorPayload {
  /** detail: 原因の短い印（gemini_404・gemini_timeout など。英数字と _ だけ。中身・Gemini のエラー本文は入れない） */
  error: { code: RelayErrorCode; message: string; detail?: string };
}

/** 原因の印の形（英数字と _ の 40文字まで） */
export const RELAY_ERROR_DETAIL = /^[A-Za-z0-9_]{1,40}$/;

/** エラー応答から原因の印を取り出す。形が違えば null */
export function relayErrorDetail(value: unknown): string | null {
  if (typeof value !== 'object' || value === null) return null;
  const error = (value as { error?: unknown }).error;
  if (typeof error !== 'object' || error === null) return null;
  const detail = (error as { detail?: unknown }).detail;
  return typeof detail === 'string' && RELAY_ERROR_DETAIL.test(detail) ? detail : null;
}

export type RelayErrorCode =
  | 'bad_request'
  /** ログインを確かめられない（通知の端点。design.md 5.17） */
  | 'unauthorized'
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

/**
 * /v1/items の応答を検証する（3.4a）。items が配列でなければ null。
 * 名前は前後の空白を除いて 1〜30文字・改行なしでなければその行を捨てる。数量は 1〜99 の整数でなければ 1。
 * 同じ名前（前後の空白を除いて一致）は最初の1つだけ。10件まで
 */
export function parseItemsResponse(value: unknown): ItemsResponsePayload | null {
  const L = ITEMS_LIMITS;
  if (!isRecord(value) || !Array.isArray(value.items)) return null;
  const items: SuggestedItemPayload[] = [];
  for (const raw of value.items) {
    if (items.length >= L.itemsMax) break;
    if (!isRecord(raw) || typeof raw.name !== 'string') continue;
    const name = raw.name.trim();
    if (name.length === 0 || /[\r\n]/.test(name) || [...name].length > L.nameMaxLength) continue;
    if (items.some((i) => i.name === name)) continue;
    const q = raw.quantity;
    const quantity = typeof q === 'number' && Number.isInteger(q) && q >= 1 && q <= L.quantityMax ? q : 1;
    items.push({ name, quantity });
  }
  return { items };
}

// ---- リクエストの検証（中継サーバーが使う。フロントは自分で作った値を送るので使わない） ----

const SECTION_ID = /^[a-z0-9-]{1,20}$/;
const YEAR_MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const HH_MM = /^([01]\d|2[0-3]):[0-5]\d$/;

const chars = (s: string) => [...s].length;
const isStr = (v: unknown, max: number, min = 0): v is string => typeof v === 'string' && chars(v) >= min && chars(v) <= max;
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function isPeriodWeather(v: unknown): boolean {
  return v === null || (isRecord(v) && isNum(v.temp) && isNum(v.precipitation) && isStr(v.summary, 20));
}

/** POST /v1/advice の本文を検証する（3.3 の上限）。不正なら null */
export function validateAdviceRequest(value: unknown): AdviceRequestPayload | null {
  const L = ADVICE_LIMITS;
  if (!isRecord(value)) return null;
  const v = value;
  if (!isStr(v.date, 10) || !DATE.test(v.date) || !isStr(v.weekday, 1, 1)) return null;
  if (v.dayLabel !== 'today' && v.dayLabel !== 'tomorrow' && v.dayLabel !== 'afterDayOff') return null;
  if (!isStr(v.listName, 30, 1) || typeof v.isDayOff !== 'boolean') return null;
  if (!Array.isArray(v.template) || v.template.length < 1 || v.template.length > L.templateSectionsMax) return null;
  const ids = new Set<string>();
  for (const s of v.template) {
    if (!isRecord(s) || !isStr(s.id, 20) || !SECTION_ID.test(s.id) || ids.has(s.id)) return null;
    ids.add(s.id);
    if (!isStr(s.label, 20, 1) || !isStr(s.instruction, L.instructionMaxLength, 1)) return null;
    if (!Number.isInteger(s.maxLength) || (s.maxLength as number) < L.sectionMaxLengthMin || (s.maxLength as number) > L.sectionMaxLengthMax) {
      return null;
    }
  }
  if (!Array.isArray(v.audienceKeywords) || v.audienceKeywords.length > 20 || !v.audienceKeywords.every((w) => isStr(w, 20, 1))) {
    return null;
  }
  const w = v.weather;
  if (
    !isRecord(w) ||
    !isStr(w.summary, 20) ||
    ![w.tempMax, w.tempMin, w.precipitationSum, w.windSpeedMax].every(isNum) ||
    !(w.precipitationProbabilityMax === null || isNum(w.precipitationProbabilityMax)) ||
    !isPeriodWeather(w.morning) ||
    !isPeriodWeather(w.evening) ||
    !(w.uvIndexMax === undefined || w.uvIndexMax === null || (isNum(w.uvIndexMax) && w.uvIndexMax >= 0 && w.uvIndexMax <= 30)) ||
    !(w.sunset === undefined || w.sunset === null || (typeof w.sunset === 'string' && HH_MM.test(w.sunset)))
  ) {
    return null;
  }
  if (!Array.isArray(v.entries) || v.entries.length > L.entriesMax) return null;
  for (const e of v.entries) {
    if (!isRecord(e) || !isStr(e.heading, 30) || !isStr(e.content, L.textMaxLength, 1) || !isStr(e.sourceTitle, 40)) return null;
    if (!Array.isArray(e.targets) || e.targets.length > 10 || !e.targets.every((t) => isStr(t, 30))) return null;
  }
  if (!Array.isArray(v.notices) || v.notices.length > L.noticesMax) return null;
  for (const n of v.notices) {
    if (!isRecord(n) || !isStr(n.heading, 30) || !isStr(n.content, L.textMaxLength, 1) || !isStr(n.sourceTitle, 40)) return null;
  }
  return value as unknown as AdviceRequestPayload;
}

/** base64 の文字列から元のバイト数を見積もる */
export function base64Bytes(data: string): number {
  const padding = data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0;
  return Math.floor((data.length * 3) / 4) - padding;
}

/** POST /v1/extract の本文を検証する（3.4 の上限）。text と images の少なくとも一方。不正なら null */
export function validateExtractRequest(value: unknown): ExtractRequestPayload | null {
  const L = EXTRACT_LIMITS;
  if (!isRecord(value)) return null;
  const v = value;
  if (!isStr(v.title, 40)) return null;
  const p = v.period;
  if (!isRecord(p) || typeof p.from !== 'string' || typeof p.to !== 'string' || !YEAR_MONTH.test(p.from) || !YEAR_MONTH.test(p.to)) {
    return null;
  }
  if (p.from > p.to) return null;
  const hasText = v.text !== null && v.text !== undefined;
  const hasImages = v.images !== null && v.images !== undefined;
  if (!hasText && !hasImages) return null;
  if (hasText && !isStr(v.text, L.textMaxLength, 1)) return null;
  if (hasImages) {
    if (!Array.isArray(v.images) || v.images.length < 1 || v.images.length > L.imagesMax) return null;
    for (const img of v.images) {
      if (!isRecord(img) || (img.mimeType !== 'image/jpeg' && img.mimeType !== 'image/png')) return null;
      if (typeof img.data !== 'string' || img.data.length === 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(img.data)) return null;
      if (base64Bytes(img.data) > L.imageMaxBytes) return null;
    }
  }
  return {
    title: v.title,
    period: { from: p.from, to: p.to },
    text: hasText ? (v.text as string) : null,
    images: hasImages ? (v.images as ExtractRequestPayload['images']) : null,
  };
}

/** POST /v1/items の本文を検証する（3.4a の上限）。見出しは 0〜30文字、内容は 1〜300文字。不正なら null */
export function validateItemsRequest(value: unknown): ItemsRequestPayload | null {
  const L = ITEMS_LIMITS;
  if (!isRecord(value)) return null;
  if (!isStr(value.heading, L.headingMaxLength) || !isStr(value.content, L.contentMaxLength, 1)) return null;
  if (value.content.trim().length === 0) return null;
  return { heading: value.heading, content: value.content };
}
