import { describe, expect, it } from 'vitest';
import { jstInstant, jstOf, jstTargetDate } from './jst';
import { LocalDate } from '../../src/domain/shared/LocalDate';

describe('日本時間', () => {
  it('テストは Cloudflare Workers と同じ UTC で動く', () => {
    expect(new Date('2026-12-12T00:00:00Z').getTimezoneOffset()).toBe(0);
  });

  it('UTC の時刻を +9時間して日本時間の日付・時・分にする（日付をまたぐ）', () => {
    expect(jstOf(new Date('2026-12-12T11:30:00Z'))).toEqual({ date: LocalDate.of(2026, 12, 12), hour: 20, minute: 30 });
    expect(jstOf(new Date('2026-12-12T15:00:00Z'))).toEqual({ date: LocalDate.of(2026, 12, 13), hour: 0, minute: 0 });
    expect(jstOf(new Date('2026-12-31T14:59:00Z'))).toEqual({ date: LocalDate.of(2026, 12, 31), hour: 23, minute: 59 });
    expect(jstOf(new Date('2026-12-31T15:00:00Z'))).toEqual({ date: LocalDate.of(2027, 1, 1), hour: 0, minute: 0 });
  });

  it('対象日: 日本時間の12時より前は今日、12時からは明日', () => {
    expect(jstTargetDate(new Date('2026-12-12T02:59:00Z'))).toEqual({ date: LocalDate.of(2026, 12, 12), dayLabel: 'today' });
    expect(jstTargetDate(new Date('2026-12-12T03:00:00Z'))).toEqual({ date: LocalDate.of(2026, 12, 13), dayLabel: 'tomorrow' });
    // UTC ではまだ 12/12 だが、日本時間では 12/13 の 1時（今日）
    expect(jstTargetDate(new Date('2026-12-12T16:00:00Z'))).toEqual({ date: LocalDate.of(2026, 12, 13), dayLabel: 'today' });
  });

  it('日本時間のその日の時刻を UTC の瞬間にする', () => {
    expect(jstInstant(LocalDate.of(2026, 12, 12), 12).toISOString()).toBe('2026-12-12T03:00:00.000Z');
    expect(jstInstant(LocalDate.of(2027, 1, 1), 0).toISOString()).toBe('2026-12-31T15:00:00.000Z');
  });
});
