import { describe, expect, it, vi } from 'vitest';
import { WeatherUnavailableError, type GeoPoint } from '../../application/advice/WeatherGateway';
import { forecast } from '../../domain/advice/testHelpers';
import { LocalDate } from '../../domain/shared/LocalDate';
import type { DailyForecast } from '../../domain/weather/DailyForecast';
import { FixedClock } from '../../testing/fakes';
import { CachingWeatherGateway } from './CachingWeatherGateway';

const location: GeoPoint = { latitude: 35.65, longitude: 139.54 };
const date = LocalDate.of(2026, 12, 2);

function setup(impl: (location: GeoPoint, date: LocalDate) => Promise<DailyForecast>) {
  const clock = new FixedClock(new Date('2026-12-01T10:00:00Z'));
  const fetchDaily = vi.fn(impl);
  const gateway = new CachingWeatherGateway({ fetchDaily }, { clock });
  return { gateway, fetchDaily, clock };
}

const fail = async (): Promise<DailyForecast> => {
  throw new WeatherUnavailableError({ reason: { kind: 'timeout' } });
};

describe('CachingWeatherGateway', () => {
  it('同時に呼ばれても取りに行くのは1回で、同じ予報を返す', async () => {
    const { gateway, fetchDaily } = setup(async (_, d) => forecast({ date: d }));
    const [a, b] = await Promise.all([gateway.fetchDaily(location, date), gateway.fetchDaily(location, date)]);
    expect(fetchDaily).toHaveBeenCalledTimes(1);
    expect(a).toBe(b);
  });

  it('30分以内は取り直さずに使い、過ぎたら取り直す', async () => {
    const { gateway, fetchDaily, clock } = setup(async (_, d) => forecast({ date: d }));
    await gateway.fetchDaily(location, date);
    clock.advanceMinutes(29);
    await gateway.fetchDaily(location, date);
    expect(fetchDaily).toHaveBeenCalledTimes(1);
    clock.advanceMinutes(2);
    await gateway.fetchDaily(location, date);
    expect(fetchDaily).toHaveBeenCalledTimes(2);
  });

  it('日付・地点ごとに別に覚える', async () => {
    const { gateway, fetchDaily } = setup(async (_, d) => forecast({ date: d }));
    await gateway.fetchDaily(location, date);
    const other = await gateway.fetchDaily(location, date.plusDays(1));
    await gateway.fetchDaily({ latitude: 34.69, longitude: 135.5 }, date);
    expect(fetchDaily).toHaveBeenCalledTimes(3);
    expect(other.date.toString()).toBe('2026-12-03');
  });

  it('失敗は覚えない（次に呼ばれたら取りに行く）', async () => {
    let calls = 0;
    const { gateway, fetchDaily } = setup(async (_, d) => {
      calls++;
      if (calls === 1) throw new WeatherUnavailableError({ reason: { kind: 'network' } });
      return forecast({ date: d });
    });
    await expect(gateway.fetchDaily(location, date)).rejects.toBeInstanceOf(WeatherUnavailableError);
    await expect(gateway.fetchDaily(location, date)).resolves.toBeDefined();
    expect(fetchDaily).toHaveBeenCalledTimes(2);
  });

  it('取り直しに失敗したら、3時間以内に取れた予報を代わりに使う', async () => {
    let ok = true;
    const first = forecast({ date, tempMax: 9 });
    const { gateway, clock } = setup(async () => {
      if (ok) return first;
      throw new WeatherUnavailableError({ reason: { kind: 'timeout' } });
    });
    await gateway.fetchDaily(location, date);
    ok = false;
    clock.advanceMinutes(2 * 60);
    await expect(gateway.fetchDaily(location, date)).resolves.toBe(first);
  });

  it('3時間を過ぎた予報は代わりに使わず、失敗（理由つき）をそのまま返す', async () => {
    let ok = true;
    const { gateway, clock } = setup(async () => {
      if (ok) return forecast({ date });
      return fail();
    });
    await gateway.fetchDaily(location, date);
    ok = false;
    clock.advanceMinutes(3 * 60);
    const error = await gateway.fetchDaily(location, date).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(WeatherUnavailableError);
    expect((error as WeatherUnavailableError).reason).toEqual({ kind: 'timeout' });
  });

  it('端末の時刻が戻ったら、覚えた予報は使わずに取り直す', async () => {
    const { gateway, fetchDaily, clock } = setup(async (_, d) => forecast({ date: d }));
    await gateway.fetchDaily(location, date);
    clock.advanceMinutes(-10);
    await gateway.fetchDaily(location, date);
    expect(fetchDaily).toHaveBeenCalledTimes(2);
  });
});
