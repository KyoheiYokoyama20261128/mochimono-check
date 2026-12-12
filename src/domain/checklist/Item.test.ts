import { describe, expect, it } from 'vitest';
import { ValidationError } from './errors';
import { LocalDate } from '../shared/LocalDate';
import { Item, type ItemSnapshot } from './Item';

const T0 = new Date('2026-11-28T07:00:00.000Z');
const T1 = new Date('2026-11-28T08:00:00.000Z');

function make(overrides: Partial<{ name: string; quantity: number }> = {}): Item {
  return Item.create({ id: 'i1', name: '着替え', quantity: 3, sortOrder: 1000, ...overrides }, T0);
}

describe('Item.create', () => {
  it('値を持ち、未チェック、createdAt/updatedAt は now', () => {
    const item = make();
    expect(item.id).toBe('i1');
    expect(item.name).toBe('着替え');
    expect(item.quantity).toBe(3);
    expect(item.sortOrder).toBe(1000);
    expect(item.checkedAt).toBeNull();
    expect(item.createdAt).toEqual(T0);
    expect(item.updatedAt).toEqual(T0);
  });

  it('数量を省略すると 1', () => {
    expect(Item.create({ id: 'i1', name: 'タオル', sortOrder: 1000 }, T0).quantity).toBe(1);
  });

  it('名前の前後の空白を除去する', () => {
    expect(make({ name: '  連絡帳 　' }).name).toBe('連絡帳');
  });

  it.each(['', '   ', '　'])('空の名前 %j は ValidationError', (name) => {
    expect(() => make({ name })).toThrow(ValidationError);
  });

  it('名前は30文字まで（31文字はエラー）', () => {
    expect(make({ name: 'あ'.repeat(30) }).name).toHaveLength(30);
    expect(() => make({ name: 'あ'.repeat(31) })).toThrow(ValidationError);
  });

  it('絵文字はコードポイント単位で数える', () => {
    expect(make({ name: '👕'.repeat(30) }).name).toBe('👕'.repeat(30));
    expect(() => make({ name: '👕'.repeat(31) })).toThrow(ValidationError);
  });

  it.each([0, 100, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])('数量 %s は ValidationError', (quantity) => {
    try {
      make({ quantity });
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(ValidationError);
      expect((e as ValidationError).field).toBe('quantity');
    }
  });

  it('数量 1 と 99 は有効', () => {
    expect(make({ quantity: 1 }).quantity).toBe(1);
    expect(make({ quantity: 99 }).quantity).toBe(99);
  });

  it('空の ID・不正な sortOrder・不正な now は ValidationError', () => {
    expect(() => Item.create({ id: '', name: 'a', sortOrder: 1 }, T0)).toThrow(ValidationError);
    expect(() => Item.create({ id: 'x', name: 'a', sortOrder: Number.NaN }, T0)).toThrow(ValidationError);
    expect(() => Item.create({ id: 'x', name: 'a', sortOrder: 1 }, new Date('x'))).toThrow(ValidationError);
  });
});

describe('Item の変更（イミュータブル）', () => {
  it('withName は新しいインスタンスを返し、元は変わらない', () => {
    const item = make();
    const renamed = item.withName(' パジャマ ', T1);
    expect(renamed).not.toBe(item);
    expect(renamed.name).toBe('パジャマ');
    expect(renamed.updatedAt).toEqual(T1);
    expect(renamed.createdAt).toEqual(T0);
    expect(item.name).toBe('着替え');
    expect(item.updatedAt).toEqual(T0);
  });

  it('withName は同じ名前なら自身を返す', () => {
    const item = make();
    expect(item.withName(' 着替え ', T1)).toBe(item);
  });

  it('withName は不正な名前を拒否する', () => {
    expect(() => make().withName('', T1)).toThrow(ValidationError);
  });

  it('withQuantity', () => {
    const item = make();
    const changed = item.withQuantity(5, T1);
    expect(changed.quantity).toBe(5);
    expect(changed.updatedAt).toEqual(T1);
    expect(item.quantity).toBe(3);
    expect(item.withQuantity(3, T1)).toBe(item);
    expect(() => item.withQuantity(0, T1)).toThrow(ValidationError);
  });

  it('withSortOrder', () => {
    const item = make();
    expect(item.withSortOrder(1500, T1).sortOrder).toBe(1500);
    expect(item.withSortOrder(1000, T1)).toBe(item);
  });

  it('check は checkedAt と updatedAt を now にする', () => {
    const checked = make().check(T1);
    expect(checked.checkedAt).toEqual(T1);
    expect(checked.updatedAt).toEqual(T1);
  });

  it('check は by を checkedBy に記録する。省略時は null', () => {
    expect(make().check(T1, 'm1').checkedBy).toBe('m1');
    expect(make().check(T1).checkedBy).toBeNull();
    expect(make().check(T1, null).checkedBy).toBeNull();
  });

  it('check は空の by を拒否する', () => {
    expect(() => make().check(T1, '')).toThrow(ValidationError);
    expect(() => make().check(T1, '  ')).toThrow(ValidationError);
  });

  it('uncheck は checkedBy も null に戻す', () => {
    const unchecked = make().check(T1, 'm1').uncheck(T1);
    expect(unchecked.checkedBy).toBeNull();
  });

  it('作った直後の checkedBy は null', () => {
    expect(make().checkedBy).toBeNull();
  });

  it('uncheck は checkedAt を null にし updatedAt を更新する', () => {
    const T2 = new Date('2026-11-28T09:00:00.000Z');
    const unchecked = make().check(T1).uncheck(T2);
    expect(unchecked.checkedAt).toBeNull();
    expect(unchecked.updatedAt).toEqual(T2);
  });

  it('getter が返す Date を書き換えても Item は変わらない', () => {
    const item = make().check(T1);
    item.checkedAt?.setFullYear(2000);
    item.createdAt.setFullYear(2000);
    expect(item.checkedAt).toEqual(T1);
    expect(item.createdAt).toEqual(T0);
  });

  it('インスタンスは凍結されている', () => {
    const item = make();
    expect(Object.isFrozen(item)).toBe(true);
  });
});

describe('Item.label', () => {
  it('数量1なら名前のみ', () => {
    expect(make({ name: '連絡帳', quantity: 1 }).label).toBe('連絡帳');
  });
  it('数量2以上なら「名前 ×数量」', () => {
    expect(make().label).toBe('着替え ×3');
  });
});

describe('Item.restore / toSnapshot', () => {
  const snapshot: ItemSnapshot = {
    id: 'i1',
    name: '着替え',
    quantity: 3,
    sortOrder: 1500.5,
    checkedAt: new Date('2026-11-28T12:10:00.000Z'),
    checkedBy: 'm1',
    icon: 'tshirt',
    weekdays: [1, 4],
    onlyOn: null,
    skippedAt: null,
    skippedBy: null,
    createdAt: T0,
    updatedAt: new Date('2026-11-28T12:10:00.000Z'),
  };

  it('restore → toSnapshot で同じ値に戻る（時刻は更新しない）', () => {
    expect(Item.restore(snapshot).toSnapshot()).toEqual(snapshot);
  });

  it('restore は入力の Date をコピーする', () => {
    const input = { ...snapshot, createdAt: new Date(T0) };
    const item = Item.restore(input);
    input.createdAt.setFullYear(2000);
    expect(item.createdAt).toEqual(T0);
  });

  it('restore は不正な値を拒否する', () => {
    expect(() => Item.restore({ ...snapshot, name: '' })).toThrow(ValidationError);
    expect(() => Item.restore({ ...snapshot, quantity: 0 })).toThrow(ValidationError);
    expect(() => Item.restore({ ...snapshot, checkedAt: new Date('x') })).toThrow(ValidationError);
    expect(() => Item.restore({ ...snapshot, createdAt: 'x' as unknown as Date })).toThrow(ValidationError);
    expect(() => Item.restore({ ...snapshot, sortOrder: Number.POSITIVE_INFINITY })).toThrow(ValidationError);
  });

  it('restore は icon を検証する（null か形式に合う文字列。一覧に無い ID も残す）', () => {
    expect(Item.restore({ ...snapshot, icon: null }).icon).toBeNull();
    expect(Item.restore({ ...snapshot, icon: 'future-icon-2' }).icon).toBe('future-icon-2');
    expect(() => Item.restore({ ...snapshot, icon: 'T-Shirt' })).toThrow(ValidationError);
    expect(() => Item.restore({ ...snapshot, icon: undefined as unknown as null })).toThrow(ValidationError);
  });

  it('restore は checkedBy を検証する（null か空でない文字列）', () => {
    expect(Item.restore({ ...snapshot, checkedBy: null }).checkedBy).toBeNull();
    expect(() => Item.restore({ ...snapshot, checkedBy: '' })).toThrow(ValidationError);
    expect(() => Item.restore({ ...snapshot, checkedBy: 1 as unknown as string })).toThrow(ValidationError);
    expect(() => Item.restore({ ...snapshot, checkedBy: undefined as unknown as null })).toThrow(ValidationError);
  });

  it('restore は onlyOn を検証する（null か LocalDate。曜日と両方はエラー）', () => {
    const day = LocalDate.of(2026, 12, 10);
    expect(Item.restore({ ...snapshot, weekdays: null, onlyOn: day }).onlyOn).toBe(day);
    expect(() => Item.restore({ ...snapshot, weekdays: null, onlyOn: '2026-12-10' as unknown as LocalDate })).toThrow(
      expect.objectContaining({ field: 'onlyOn' }),
    );
    expect(() => Item.restore({ ...snapshot, onlyOn: undefined as unknown as null })).toThrow(ValidationError);
    expect(() => Item.restore({ ...snapshot, weekdays: [1], onlyOn: day })).toThrow(
      expect.objectContaining({ field: 'onlyOn' }),
    );
  });

  it('restore は weekdays を検証して整える（null・重複除去・並べ替え・7日分は毎日）', () => {
    expect(Item.restore({ ...snapshot, weekdays: null }).weekdays).toBeNull();
    expect(Item.restore({ ...snapshot, weekdays: [4, 1, 4] }).weekdays).toEqual([1, 4]);
    expect(Item.restore({ ...snapshot, weekdays: [0, 1, 2, 3, 4, 5, 6] }).weekdays).toBeNull();
    expect(Item.restore({ ...snapshot, weekdays: [] }).weekdays).toBeNull();
    expect(() => Item.restore({ ...snapshot, weekdays: [7] })).toThrow(expect.objectContaining({ field: 'weekdays' }));
    expect(() => Item.restore({ ...snapshot, weekdays: undefined as unknown as null })).toThrow(ValidationError);
  });

  it('restore: checkedAt が null なのに checkedBy があればエラー（field: checkedBy）', () => {
    expect(() => Item.restore({ ...snapshot, checkedAt: null, checkedBy: 'm1' })).toThrow(
      expect.objectContaining({ field: 'checkedBy' }),
    );
    expect(Item.restore({ ...snapshot, checkedAt: null, checkedBy: null }).checkedAt).toBeNull();
  });
});

describe('Item のアイコン（5.7）', () => {
  it('create: 省略時は null、指定するとその ID', () => {
    expect(make().icon).toBeNull();
    expect(Item.create({ id: 'i1', name: 'Tシャツ', sortOrder: 1000, icon: 'tshirt' }, T0).icon).toBe('tshirt');
    expect(Item.create({ id: 'i1', name: 'Tシャツ', sortOrder: 1000, icon: null }, T0).icon).toBeNull();
  });

  it('一覧に無い ID でも形式が合えば受け付ける（新しい版のアイコンを消さない）', () => {
    expect(Item.create({ id: 'i1', name: 'a', sortOrder: 1, icon: 'new-icon-99' }, T0).icon).toBe('new-icon-99');
    expect(Item.create({ id: 'i1', name: 'a', sortOrder: 1, icon: 'a'.repeat(40) }, T0).icon).toHaveLength(40);
  });

  it.each(['', 'Tshirt', 'tシャツ', 't shirt', 't_shirt', 'a'.repeat(41), ' tshirt'])(
    '形式に合わない %j は ValidationError（field: icon）',
    (icon) => {
      expect(() => Item.create({ id: 'i1', name: 'a', sortOrder: 1, icon }, T0)).toThrow(
        expect.objectContaining({ field: 'icon' }),
      );
    },
  );

  it('withIcon は新しいインスタンスを返し、updatedAt を now にする。元は変わらない', () => {
    const item = make();
    const next = item.withIcon('socks', T1);
    expect(next.icon).toBe('socks');
    expect(next.updatedAt).toEqual(T1);
    expect(next.createdAt).toEqual(T0);
    expect(item.icon).toBeNull();
  });

  it('withIcon は同じ値なら自身を返し、null でアイコンなしにできる', () => {
    const item = make().withIcon('socks', T1);
    expect(item.withIcon('socks', T1)).toBe(item);
    const cleared = item.withIcon(null, T1);
    expect(cleared.icon).toBeNull();
    const plain = make();
    expect(plain.withIcon(null, T1)).toBe(plain);
    expect(() => item.withIcon('BAD', T1)).toThrow(ValidationError);
  });

  it('チェックしてもアイコンは残る', () => {
    const item = make().withIcon('socks', T0).check(T1);
    expect(item.icon).toBe('socks');
    expect(item.uncheck(T1).icon).toBe('socks');
    expect(item.toSnapshot().icon).toBe('socks');
  });
});

describe('Item の曜日（5.9）', () => {
  // 2026-12-07 は月曜、12-10 は木曜、12-06 は日曜
  const MON = LocalDate.of(2026, 12, 7);
  const TUE = LocalDate.of(2026, 12, 8);
  const THU = LocalDate.of(2026, 12, 10);
  const SUN = LocalDate.of(2026, 12, 6);

  it('create: 省略時は null（毎日）。指定すると重複を除いて昇順にそろえる', () => {
    expect(make().weekdays).toBeNull();
    expect(Item.create({ id: 'i1', name: 'シーツ', sortOrder: 1, weekdays: [4, 1, 1] }, T0).weekdays).toEqual([1, 4]);
  });

  it('create: 空・7日すべては「毎日」（null）として扱う', () => {
    expect(Item.create({ id: 'i1', name: 'a', sortOrder: 1, weekdays: [] }, T0).weekdays).toBeNull();
    expect(Item.create({ id: 'i1', name: 'a', sortOrder: 1, weekdays: [6, 5, 4, 3, 2, 1, 0] }, T0).weekdays).toBeNull();
  });

  it.each([[[7]], [[-1]], [[1.5]], [['1']], [[null]]])('不正な曜日 %j は ValidationError（field: weekdays）', (weekdays) => {
    expect(() =>
      Item.create({ id: 'i1', name: 'a', sortOrder: 1, weekdays: weekdays as unknown as number[] }, T0),
    ).toThrow(expect.objectContaining({ field: 'weekdays' }));
  });

  it('weekdays は凍結されていて外から書き換えられない', () => {
    const input = [1, 4];
    const item = Item.create({ id: 'i1', name: 'a', sortOrder: 1, weekdays: input }, T0);
    input.push(5);
    expect(item.weekdays).toEqual([1, 4]);
    expect(Object.isFrozen(item.weekdays)).toBe(true);
  });

  it('isNeededOn: 毎日なら常に true、曜日指定ならその曜日だけ true', () => {
    expect(make().isNeededOn(SUN)).toBe(true);
    const sheets = Item.create({ id: 'i1', name: 'シーツ', sortOrder: 1, weekdays: [1, 4] }, T0);
    expect(sheets.isNeededOn(MON)).toBe(true);
    expect(sheets.isNeededOn(THU)).toBe(true);
    expect(sheets.isNeededOn(TUE)).toBe(false);
    expect(sheets.isNeededOn(SUN)).toBe(false);
    const sunday = Item.create({ id: 'i1', name: 'a', sortOrder: 1, weekdays: [0] }, T0);
    expect(sunday.isNeededOn(SUN)).toBe(true);
  });

  it('withSchedule は新しいインスタンスを返し、updatedAt を now にする。元は変わらない', () => {
    const item = make();
    const next = item.withSchedule([1], null, T1);
    expect(next.weekdays).toEqual([1]);
    expect(next.updatedAt).toEqual(T1);
    expect(item.weekdays).toBeNull();
  });

  it('withSchedule は同じ値（並びが違うだけ・7日すべて＝毎日）なら自身を返す', () => {
    const item = make().withSchedule([1, 4], null, T0);
    expect(item.withSchedule([4, 1], null, T1)).toBe(item);
    const plain = make();
    expect(plain.withSchedule(null, null, T1)).toBe(plain);
    expect(plain.withSchedule([0, 1, 2, 3, 4, 5, 6], null, T1)).toBe(plain);
    expect(item.withSchedule(null, null, T1).weekdays).toBeNull();
    expect(() => item.withSchedule([8], null, T1)).toThrow(ValidationError);
  });

  it('チェック・名前の変更をしても曜日は残る', () => {
    const item = make().withSchedule([2], null, T0).check(T1).withName('体操服', T1);
    expect(item.weekdays).toEqual([2]);
    expect(item.toSnapshot().weekdays).toEqual([2]);
  });
});

describe('Item の今回だけ（5.10）', () => {
  const D9 = LocalDate.of(2026, 12, 9);
  const D10 = LocalDate.of(2026, 12, 10);
  const D11 = LocalDate.of(2026, 12, 11);
  const bento = () => Item.create({ id: 'i1', name: 'お弁当', sortOrder: 1, onlyOn: D10 }, T0);

  it('create: 省略時は null。指定するとその日付を持ち、toSnapshot にも入る', () => {
    expect(make().onlyOn).toBeNull();
    expect(bento().onlyOn).toBe(D10);
    expect(bento().toSnapshot().onlyOn).toBe(D10);
  });

  it('create: 曜日と日付の両方は ValidationError（field: onlyOn）。全曜日（＝毎日）なら日付だけになる', () => {
    expect(() => Item.create({ id: 'i1', name: 'a', sortOrder: 1, weekdays: [1], onlyOn: D10 }, T0)).toThrow(
      expect.objectContaining({ field: 'onlyOn' }),
    );
    const item = Item.create({ id: 'i1', name: 'a', sortOrder: 1, weekdays: [0, 1, 2, 3, 4, 5, 6], onlyOn: D10 }, T0);
    expect(item.weekdays).toBeNull();
    expect(item.onlyOn).toBe(D10);
  });

  it('create: LocalDate でない日付は ValidationError', () => {
    expect(() =>
      Item.create({ id: 'i1', name: 'a', sortOrder: 1, onlyOn: '2026-12-10' as unknown as LocalDate }, T0),
    ).toThrow(expect.objectContaining({ field: 'onlyOn' }));
  });

  it('isNeededOn / isShownOn: その日だけ true（前の日・後の日は false）', () => {
    const item = bento();
    expect([D9, D10, D11].map((d) => item.isNeededOn(d))).toEqual([false, true, false]);
    expect([D9, D10, D11].map((d) => item.isShownOn(d))).toEqual([false, true, false]);
  });

  it('isShownOn: 今回だけでない持ち物は、使わない曜日でも true（薄く出す）', () => {
    expect(make().isShownOn(D9)).toBe(true);
    const monday = Item.create({ id: 'i1', name: 'シーツ', sortOrder: 1, weekdays: [1] }, T0);
    expect(monday.isNeededOn(D9)).toBe(false);
    expect(monday.isShownOn(D9)).toBe(true);
  });

  it('isExpiredOn: 日付が day より前のときだけ true。今回だけでない持ち物は常に false', () => {
    const item = bento();
    expect([D9, D10, D11].map((d) => item.isExpiredOn(d))).toEqual([false, false, true]);
    expect(make().isExpiredOn(D11)).toBe(false);
  });

  it('withSchedule: 曜日から日付へ・日付から毎日へ変えられる。updatedAt は now', () => {
    const monday = make().withSchedule([1], null, T0);
    const dated = monday.withSchedule(null, D10, T1);
    expect(dated.weekdays).toBeNull();
    expect(dated.onlyOn).toBe(D10);
    expect(dated.updatedAt).toEqual(T1);
    const daily = dated.withSchedule(null, null, T1);
    expect(daily.onlyOn).toBeNull();
    expect(daily.weekdays).toBeNull();
  });

  it('withSchedule: 同じ日付（別のインスタンスでも）なら自身を返す。別の日付なら変わる', () => {
    const item = bento();
    expect(item.withSchedule(null, LocalDate.of(2026, 12, 10), T1)).toBe(item);
    expect(item.withSchedule(null, D11, T1).onlyOn).toBe(D11);
  });

  it('withSchedule: 曜日と日付の両方は ValidationError（field: onlyOn）', () => {
    expect(() => bento().withSchedule([1], D10, T1)).toThrow(expect.objectContaining({ field: 'onlyOn' }));
  });

  it('チェック・名前の変更をしても日付は残る', () => {
    const item = bento().check(T1).withName('お弁当箱', T1);
    expect(item.onlyOn).toBe(D10);
  });
});
