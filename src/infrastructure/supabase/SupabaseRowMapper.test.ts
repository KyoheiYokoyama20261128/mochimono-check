import { describe, expect, it } from 'vitest';
import { Checklist } from '../../domain/checklist/Checklist';
import { LocalDate } from '../../domain/shared/LocalDate';
import { CorruptDataError } from '../serialization/errors';
import type { ChecklistWithItemsRow } from './rows';
import { SupabaseRowMapper } from './SupabaseRowMapper';

const at = (m: number) => new Date(Date.UTC(2026, 10, 28, 7, 0) + m * 60_000);

function sample(): Checklist {
  return Checklist.create({ id: 'c1', name: '保育園', now: at(0) })
    .addItem({ id: 'i1', name: '着替え', quantity: 3, icon: 'long-sleeve' }, at(1))
    .addItem({ id: 'i2', name: '連絡帳', quantity: 1, weekdays: [1, 4] }, at(2))
    .toggleItem('i1', at(3), 'm1')
    .reset(at(4), 'm2')
    .toggleItem('i2', at(5), 'm1');
}

/** 今回だけの持ち物（5.10）のあるリスト */
function withOnlyOn(): Checklist {
  return sample().addItem({ id: 'i3', name: 'お弁当', onlyOn: LocalDate.of(2026, 12, 10) }, at(6));
}

/** PostgREST が返す形（timestamptz は +00:00 付き） */
function serverRow(): ChecklistWithItemsRow {
  return {
    id: 'c1',
    household_id: 'h1',
    name: '保育園',
    last_reset_at: '2026-11-28T06:50:00.123+00:00',
    last_reset_by: 'm2',
    sort_order: 2500,
    created_at: '2026-11-28T06:00:00+00:00',
    updated_at: '2026-11-28T06:50:00.123+00:00',
    items: [
      {
        id: 'i2',
        household_id: 'h1',
        checklist_id: 'c1',
        name: '連絡帳',
        quantity: 1,
        sort_order: 2000,
        checked_at: null,
        checked_by: null,
        icon: null,
        weekdays: [5],
        only_on: null,
        skipped_at: null,
        skipped_by: null,
        created_at: '2026-11-28T06:01:00+00:00',
        updated_at: '2026-11-28T06:01:00+00:00',
      },
      {
        id: 'i1',
        household_id: 'h1',
        checklist_id: 'c1',
        name: '着替え',
        quantity: 3,
        sort_order: 1000,
        checked_at: '2026-11-28T07:30:00.5+00:00',
        checked_by: 'm1',
        icon: 'long-sleeve',
        weekdays: null,
        only_on: '2026-12-10',
        skipped_at: null,
        skipped_by: null,
        created_at: '2026-11-28T06:01:00+00:00',
        updated_at: '2026-11-28T07:30:00.5+00:00',
      },
    ],
  };
}

describe('SupabaseRowMapper', () => {
  it('往復変換で同じ内容になる（checkedBy / lastResetBy を含む）', () => {
    const c = sample();
    const row = SupabaseRowMapper.toChecklistWithItemsRow(c, 'h1');
    expect(row.household_id).toBe('h1');
    expect(row.items.every((i) => i.household_id === 'h1' && i.checklist_id === 'c1')).toBe(true);
    expect(row.last_reset_by).toBe('m2');
    const back = SupabaseRowMapper.fromRow(JSON.parse(JSON.stringify(row)));
    expect(back.toSnapshot()).toEqual(c.toSnapshot());
  });

  it('PostgREST の +00:00 形式の日時を読み、持ち物は並び順に並べる', () => {
    const c = SupabaseRowMapper.fromRow(serverRow());
    expect(c.lastResetAt?.toISOString()).toBe('2026-11-28T06:50:00.123Z');
    expect(c.lastResetBy).toBe('m2');
    expect(c.items.map((i) => i.id)).toEqual(['i1', 'i2']);
    expect(c.checkOf('i1')).toEqual({ at: new Date('2026-11-28T07:30:00.500Z'), by: 'm1' });
    expect(c.items[1]?.checkedBy).toBeNull();
    expect(c.items.map((i) => i.icon)).toEqual(['long-sleeve', null]);
    expect(c.items.map((i) => i.weekdays)).toEqual([null, [5]]);
    expect(c.items.map((i) => i.onlyOn?.toString() ?? null)).toEqual(['2026-12-10', null]);
    expect(c.sortOrder).toBe(2500);
  });

  it('リストの sort_order を書いて往復できる。行に sort_order のキーが無ければ 0 として読む（5.11）', () => {
    const c = sample().withSortOrder(-1500.5, at(7));
    const row = SupabaseRowMapper.toChecklistWithItemsRow(c, 'h1');
    expect(row.sort_order).toBe(-1500.5);
    expect(SupabaseRowMapper.fromRow(JSON.parse(JSON.stringify(row))).toSnapshot()).toEqual(c.toSnapshot());
    const { sort_order: _omit, ...withoutSortOrder } = serverRow();
    void _omit;
    expect(SupabaseRowMapper.fromRow(withoutSortOrder).sortOrder).toBe(0);
  });

  it('only_on を書いて往復できる。行に only_on のキーが無ければ null として読む（5.10）', () => {
    const c = withOnlyOn();
    const row = SupabaseRowMapper.toChecklistWithItemsRow(c, 'h1');
    expect(row.items.map((i) => i.only_on)).toEqual([null, null, '2026-12-10']);
    expect(SupabaseRowMapper.fromRow(JSON.parse(JSON.stringify(row))).toSnapshot()).toEqual(c.toSnapshot());
    const server = serverRow();
    const withoutOnlyOn = {
      ...server,
      items: server.items.map(({ only_on: _omit, ...rest }) => {
        void _omit;
        return rest;
      }),
    };
    expect(SupabaseRowMapper.fromRow(withoutOnlyOn).items.map((i) => i.onlyOn)).toEqual([null, null]);
  });

  it('skipped_at / skipped_by を書いて往復できる。行にキーが無ければ null として読む（5.13）', () => {
    const c = sample().skipItem('i1', at(6), 'm2');
    const row = SupabaseRowMapper.toChecklistWithItemsRow(c, 'h1');
    expect(row.items.map((i) => [i.skipped_at, i.skipped_by])).toEqual([
      [at(6).toISOString(), 'm2'],
      [null, null],
    ]);
    const back = SupabaseRowMapper.fromRow(JSON.parse(JSON.stringify(row)));
    expect(back.toSnapshot()).toEqual(c.toSnapshot());
    expect(back.isItemSkipped('i1')).toBe(true);
    const server = serverRow();
    const withoutSkip = {
      ...server,
      items: server.items.map(({ skipped_at: _a, skipped_by: _b, ...rest }) => {
        void _a;
        void _b;
        return rest;
      }),
    };
    expect(SupabaseRowMapper.fromRow(withoutSkip).items.map((i) => [i.skippedAt, i.skippedBy])).toEqual([
      [null, null],
      [null, null],
    ]);
    const badSkip = { ...server, items: server.items.map((i) => ({ ...i, skipped_by: 'm1' })) };
    expect(() => SupabaseRowMapper.fromRow(badSkip)).toThrow(CorruptDataError);
  });

  it('weekdays を書く。行に weekdays のキーが無ければ null（毎日）として読む（5.9）', () => {
    expect(SupabaseRowMapper.toChecklistWithItemsRow(sample(), 'h1').items.map((i) => i.weekdays)).toEqual([null, [1, 4]]);
    const row = serverRow();
    const withoutWeekdays = {
      ...row,
      items: row.items.map(({ weekdays: _omit, ...rest }) => {
        void _omit;
        return rest;
      }),
    };
    expect(SupabaseRowMapper.fromRow(withoutWeekdays).items.map((i) => i.weekdays)).toEqual([null, null]);
  });

  it('icon を書く。行に icon のキーが無ければ null として読む（5.7）', () => {
    const c = sample();
    expect(SupabaseRowMapper.toChecklistWithItemsRow(c, 'h1').items.map((i) => i.icon)).toEqual(['long-sleeve', null]);
    const row = serverRow();
    const withoutIcon = {
      ...row,
      items: row.items.map(({ icon: _omit, ...rest }) => {
        void _omit;
        return rest;
      }),
    };
    expect(SupabaseRowMapper.fromRow(withoutIcon).items.map((i) => i.icon)).toEqual([null, null]);
  });

  it('toChecklistRow / toItemRow は toISOString の UTC 形式で書く', () => {
    const c = sample();
    expect(SupabaseRowMapper.toChecklistRow(c, 'h1')).toEqual({
      id: 'c1',
      household_id: 'h1',
      name: '保育園',
      last_reset_at: at(4).toISOString(),
      last_reset_by: 'm2',
      sort_order: 1000,
      created_at: at(0).toISOString(),
      updated_at: at(4).toISOString(),
    });
    expect(SupabaseRowMapper.toItemRow(c.items[0]!, 'c1', 'h1')).toMatchObject({
      id: 'i1',
      checklist_id: 'c1',
      sort_order: 1000,
      checked_at: at(3).toISOString(),
      checked_by: 'm1', // リセット前のチェックも行の値はそのまま（チェック済みかは lastResetAt で判定）
    });
  });

  it.each([
    ['行がオブジェクトでない', () => null],
    ['items が配列でない', () => ({ ...serverRow(), items: null })],
    ['日時にタイムゾーンがない', () => ({ ...serverRow(), created_at: '2026-11-28 06:00:00' })],
    ['last_reset_by のキーがない', () => {
      const { last_reset_by: _omit, ...rest } = serverRow();
      void _omit;
      return rest;
    }],
    ['sort_order が数でない', () => ({ ...serverRow(), sort_order: '1000' })],
    ['sort_order が null', () => ({ ...serverRow(), sort_order: null })],
    ['checked_by が文字列でない', () => {
      const row = serverRow();
      return { ...row, items: [{ ...row.items[0]!, checked_by: 1 }] };
    }],
    ['icon が文字列でない', () => {
      const row = serverRow();
      return { ...row, items: [{ ...row.items[0]!, icon: 1 }] };
    }],
    ['icon の形式が違う', () => {
      const row = serverRow();
      return { ...row, items: [{ ...row.items[0]!, icon: 'Long Sleeve' }] };
    }],
    ['weekdays が配列でない', () => {
      const row = serverRow();
      return { ...row, items: [{ ...row.items[0]!, weekdays: '{1}' }] };
    }],
    ['weekdays が範囲外', () => {
      const row = serverRow();
      return { ...row, items: [{ ...row.items[0]!, weekdays: [7] }] };
    }],
    ['only_on が年月日でない', () => {
      const row = serverRow();
      return { ...row, items: [{ ...row.items[0]!, only_on: '2026-12-10T00:00:00+00:00' }] };
    }],
    ['曜日と only_on の両方', () => {
      const row = serverRow();
      return { ...row, items: [{ ...row.items[0]!, only_on: '2026-12-10' }] };
    }],
    ['数量が範囲外（業務ルール違反）', () => {
      const row = serverRow();
      return { ...row, items: [{ ...row.items[0]!, quantity: 100 }] };
    }],
    ['チェックしていないのに checked_by がある', () => {
      const row = serverRow();
      return { ...row, items: [{ ...row.items[0]!, checked_by: 'm1' }] };
    }],
  ])('%s は CorruptDataError', (_label, make) => {
    expect(() => SupabaseRowMapper.fromRow(make())).toThrow(CorruptDataError);
  });
});
