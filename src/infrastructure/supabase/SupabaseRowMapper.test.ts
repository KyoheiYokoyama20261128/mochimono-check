import { describe, expect, it } from 'vitest';
import { Checklist } from '../../domain/checklist/Checklist';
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

/** PostgREST が返す形（timestamptz は +00:00 付き） */
function serverRow(): ChecklistWithItemsRow {
  return {
    id: 'c1',
    household_id: 'h1',
    name: '保育園',
    last_reset_at: '2026-11-28T06:50:00.123+00:00',
    last_reset_by: 'm2',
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
