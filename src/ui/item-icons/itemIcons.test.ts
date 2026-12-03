import { describe, expect, it } from 'vitest';
import { ITEM_ICON_ID_PATTERN } from '../../domain/checklist/validation';
import catalog from './catalog.json';
import { ITEM_ICONS, itemIconOf, suggestItemIcon } from './itemIcons';

describe('ITEM_ICONS', () => {
  it('catalog.json の順に並び、URL は base + item-icons/ + file', () => {
    expect(ITEM_ICONS.map((i) => i.id)).toEqual(catalog.map((e) => e.id));
    expect(itemIconOf('tshirt')).toEqual({
      id: 'tshirt',
      label: 'Tシャツ',
      url: `${import.meta.env.BASE_URL}item-icons/tshirt.png`,
    });
  });

  it('ID はドメインの形式に合い、ID・ラベルとも重複しない', () => {
    for (const icon of ITEM_ICONS) expect(icon.id).toMatch(ITEM_ICON_ID_PATTERN);
    expect(new Set(ITEM_ICONS.map((i) => i.id)).size).toBe(ITEM_ICONS.length);
    expect(new Set(ITEM_ICONS.map((i) => i.label)).size).toBe(ITEM_ICONS.length);
  });
});

describe('itemIconOf', () => {
  it('null・一覧に無い ID は null', () => {
    expect(itemIconOf(null)).toBeNull();
    expect(itemIconOf('future-icon')).toBeNull();
  });
});

describe('suggestItemIcon', () => {
  it('ラベルと完全に一致すればそのアイコン（前後の空白は除く）', () => {
    expect(suggestItemIcon('Tシャツ')).toBe('tshirt');
    expect(suggestItemIcon(' 靴下　')).toBe('socks');
    expect(suggestItemIcon('上履き')).toBe('indoor-shoes');
  });

  it('名前がラベルを含めばそのアイコン（部分一致）', () => {
    expect(suggestItemIcon('Tシャツ2枚')).toBe('tshirt');
    expect(suggestItemIcon('替えの靴下')).toBe('socks');
    expect(suggestItemIcon('折りたたみ傘')).toBe(itemIdOfLabel('傘'));
  });

  it('複数のラベルを含むときは長いラベルを優先し、同じ長さなら名前の中で先に出てくる方', () => {
    expect(suggestItemIcon('半ズボン')).toBe(itemIdOfLabel('半ズボン'));
    expect(suggestItemIcon('コップ袋')).toBe(itemIdOfLabel('コップ袋'));
    expect(suggestItemIcon('長袖Tシャツ')).toBe('tshirt');
    expect(suggestItemIcon('長靴と帽子')).toBe(itemIdOfLabel('長靴'));
  });

  it('ラベルを含まなければ null（空白だけの名前も null）', () => {
    expect(suggestItemIcon('')).toBeNull();
    expect(suggestItemIcon('　 ')).toBeNull();
    expect(suggestItemIcon('シャツ')).toBeNull();
    expect(suggestItemIcon('名札')).toBeNull();
  });
});

function itemIdOfLabel(label: string): string {
  const icon = ITEM_ICONS.find((i) => i.label === label);
  if (icon === undefined) throw new Error(`no icon: ${label}`);
  return icon.id;
}
