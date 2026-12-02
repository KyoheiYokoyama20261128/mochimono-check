import { describe, expect, it } from 'vitest';
import { d, FY2026, sourceEntry } from '../../domain/info/infoTestHelpers';
import { YearMonth, YearMonthRange } from '../../domain/info/YearMonth';
import { entryCountText, periodText, shortDateText, sourceByText, undatedLabel } from './infoFormat';

describe('infoFormat', () => {
  it('periodText', () => {
    expect(periodText(YearMonthRange.month(YearMonth.of(2026, 12)))).toBe('2026年12月');
    expect(periodText(FY2026)).toBe('2026年4月〜2027年3月');
  });

  it('shortDateText・undatedLabel', () => {
    expect(shortDateText(d('2026-12-02'))).toBe('12/2(水)');
    expect(undatedLabel({ month: YearMonth.of(2026, 12) })).toBe('12月');
    expect(undatedLabel({ month: null })).toBe('期間中');
  });

  it('entryCountText', () => {
    const s = sourceEntry('s', [{ date: d('2026-12-02') }, {}, {}]);
    expect(entryCountText(s.entries)).toBe('項目 1件・日付なし 2件');
    expect(entryCountText(s.entries.slice(0, 1))).toBe('項目 1件');
  });

  it('sourceByText は登録・更新した人（共有モードだけ）', () => {
    const names = new Map([
      ['m1', 'ママ'],
      ['m2', 'パパ'],
    ]);
    const s = sourceEntry('s', [{}], { actor: 'm1', now: new Date('2026-11-30T03:00:00Z') });
    expect(sourceByText(s.source, names)).toBe('登録：ママ 11/30');
    expect(sourceByText(s.source, null)).toBeNull();
    const r = s.revise(
      { title: 'x', method: 'manual', fileName: null, period: s.source.period },
      [{ id: 'n', date: null, month: null, heading: '', targets: [], content: 'x' }],
      'm2',
      new Date('2026-12-01T03:00:00Z'),
    );
    expect(sourceByText(r.source, names)).toBe('更新：パパ 12/1');
    expect(sourceByText(r.source, new Map())).toBe('更新：（抜けたメンバー） 12/1');
  });
});
