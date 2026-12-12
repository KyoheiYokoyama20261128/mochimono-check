import type { WeatherFailureReason } from '../../application/advice/WeatherGateway';
import type { AdviceBasisWeather } from '../../domain/advice/Advice';
import { dayLabelText, weekdayText, type DayLabel } from '../../domain/advice/targetDate';
import type { LocalDate } from '../../domain/shared/LocalDate';
import { uvIndexLevel, uvIndexLevelLabel } from '../../domain/weather/uvIndex';
import { classifyWeatherCode, weatherLabel } from '../../domain/weather/weatherCode';

/** 「明日 12/2(水)」 */
export function targetDayText(date: LocalDate, dayLabel: DayLabel): string {
  return `${dayLabelText(dayLabel)} ${date.month}/${date.day}(${weekdayText(date)})`;
}

/** シートの見出し「明日 12/2(水) のアドバイス」 */
export function adviceHeading(date: LocalDate, dayLabel: DayLabel): string {
  return `${targetDayText(date, dayLabel)} のアドバイス`;
}

/** 天気の要約「晴れ 最高12℃ 最低5℃ 降水確率10% UV 2（弱い） 日の入り 16:29」。取れなかった値は出さない（Q-A45） */
export function weatherSummary(w: AdviceBasisWeather): string {
  const parts = [weatherLabel(classifyWeatherCode(w.weatherCode)), `最高${Math.round(w.tempMax)}℃`, `最低${Math.round(w.tempMin)}℃`];
  if (w.precipitationProbabilityMax !== null) parts.push(`降水確率${Math.round(w.precipitationProbabilityMax)}%`);
  if (w.uvIndexMax !== null) parts.push(`UV ${Math.round(w.uvIndexMax)}（${uvIndexLevelLabel(uvIndexLevel(w.uvIndexMax))}）`);
  if (w.sunset !== null) parts.push(`日の入り ${w.sunset}`);
  return parts.join(' ');
}

/** 天気が取れなかった理由（「天気を取得できませんでした」の下に小さく出す。原因を調べる手がかり。design-advice.md 3.5） */
export function weatherFailureText(reason: WeatherFailureReason): string {
  switch (reason.kind) {
    case 'timeout':
      return '理由: 時間内に応答がありませんでした';
    case 'network':
      return '理由: 天気のサーバーと通信できませんでした';
    case 'http':
      return `理由: 天気のサーバーがエラーを返しました（${reason.status}）`;
    case 'format':
      return '理由: 天気のサーバーの応答が想定と違いました';
  }
}

/** 情報の1行「給食：ごはん、…」（見出しが無ければ内容だけ） */
export function infoLine(e: { heading: string; content: string }): string {
  return e.heading.trim() === '' ? e.content : `${e.heading}：${e.content}`;
}
