import { describe, expect, it } from 'vitest';
import { LocalDate } from '../../domain/shared/LocalDate';
import { adviceHeading, infoLine, weatherFailureText, weatherSummary } from './adviceFormat';

describe('adviceFormat', () => {
  it('見出しは今日／明日を出し分ける', () => {
    expect(adviceHeading(LocalDate.of(2026, 12, 2), 'tomorrow')).toBe('明日 12/2(水) のアドバイス');
    expect(adviceHeading(LocalDate.of(2026, 12, 1), 'today')).toBe('今日 12/1(火) のアドバイス');
  });

  it('天気の要約（降水確率が無ければ出さない）', () => {
    const w = {
      weatherCode: 1,
      tempMax: 12.3,
      tempMin: 4.8,
      precipitationSum: 0,
      precipitationProbabilityMax: 10,
      windSpeedMax: 3,
      uvIndexMax: null,
      sunset: null,
      morning: null,
      evening: null,
      fetchedAt: '2026-12-01T12:00:00.000Z',
    };
    expect(weatherSummary(w)).toBe('晴れ 最高12℃ 最低5℃ 降水確率10%');
    expect(weatherSummary({ ...w, precipitationProbabilityMax: null })).toBe('晴れ 最高12℃ 最低5℃');
  });

  it('UV 指数・日の入りがあれば出す（Q-A45）。取れなかった方は出さない', () => {
    const w = {
      weatherCode: 51,
      tempMax: 14,
      tempMin: 6,
      precipitationSum: 0.4,
      precipitationProbabilityMax: null,
      windSpeedMax: 3,
      uvIndexMax: 2.1,
      sunset: '16:29',
      morning: null,
      evening: null,
      fetchedAt: '2026-12-11T16:58:00.000Z',
    };
    expect(weatherSummary(w)).toBe('霧雨 最高14℃ 最低6℃ UV 2（弱い） 日の入り 16:29');
    expect(weatherSummary({ ...w, uvIndexMax: 6.4 })).toBe('霧雨 最高14℃ 最低6℃ UV 6（強い） 日の入り 16:29');
    expect(weatherSummary({ ...w, uvIndexMax: null })).toBe('霧雨 最高14℃ 最低6℃ 日の入り 16:29');
    expect(weatherSummary({ ...w, sunset: null })).toBe('霧雨 最高14℃ 最低6℃ UV 2（弱い）');
  });

  it('情報の1行', () => {
    expect(infoLine({ heading: '給食', content: 'ごはん' })).toBe('給食：ごはん');
    expect(infoLine({ heading: '', content: '上履きを持ち帰ります' })).toBe('上履きを持ち帰ります');
  });

  it.each<[Parameters<typeof weatherFailureText>[0], string]>([
    [{ kind: 'timeout' }, '理由: 時間内に応答がありませんでした'],
    [{ kind: 'network' }, '理由: 天気のサーバーと通信できませんでした'],
    [{ kind: 'http', status: 429 }, '理由: 天気のサーバーがエラーを返しました（429）'],
    [{ kind: 'format' }, '理由: 天気のサーバーの応答が想定と違いました'],
  ])('天気が取れなかった理由 %o', (reason, text) => {
    expect(weatherFailureText(reason)).toBe(text);
  });
});
