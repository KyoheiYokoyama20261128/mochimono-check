import { describe, expect, it } from 'vitest';
import { ValidationError } from './errors';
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
