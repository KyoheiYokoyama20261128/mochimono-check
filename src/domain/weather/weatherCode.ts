/** 天気の分類（WMO 天気コードをまとめたもの。design-advice.md 1.1） */
export type WeatherKind = 'clear' | 'cloudy' | 'fog' | 'drizzle' | 'rain' | 'snow' | 'thunder';

/** 悪さの順（大きいほど悪い）。時間帯の「最も悪い天気」を選ぶのに使う */
const SEVERITY: Record<WeatherKind, number> = {
  clear: 0,
  cloudy: 1,
  fog: 2,
  drizzle: 3,
  rain: 4,
  snow: 5,
  thunder: 6,
};

/** WMO 天気コードを分類する。知らないコードは 'cloudy' */
export function classifyWeatherCode(code: number): WeatherKind {
  if (code === 0 || code === 1) return 'clear';
  if (code === 2 || code === 3) return 'cloudy';
  if (code === 45 || code === 48) return 'fog';
  if (code >= 51 && code <= 57) return 'drizzle';
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return 'rain';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
  if (code >= 95 && code <= 99) return 'thunder';
  return 'cloudy';
}

/** 表示用の日本語ラベル */
export function weatherLabel(kind: WeatherKind): string {
  switch (kind) {
    case 'clear':
      return '晴れ';
    case 'cloudy':
      return 'くもり';
    case 'fog':
      return '霧';
    case 'drizzle':
      return '霧雨';
    case 'rain':
      return '雨';
    case 'snow':
      return '雪';
    case 'thunder':
      return '雷雨';
  }
}

/** 複数のコードのうち最も悪い天気のコード（空なら null） */
export function worstWeatherCode(codes: readonly number[]): number | null {
  let worst: number | null = null;
  for (const c of codes) {
    if (worst === null || SEVERITY[classifyWeatherCode(c)] > SEVERITY[classifyWeatherCode(worst)]) worst = c;
  }
  return worst;
}

/** 雨っぽい天気（霧雨・雨・雷雨） */
export function isRainy(kind: WeatherKind): boolean {
  return kind === 'drizzle' || kind === 'rain' || kind === 'thunder';
}
