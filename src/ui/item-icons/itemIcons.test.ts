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

  it('一致しなければ null（部分一致はしない）', () => {
    expect(suggestItemIcon('')).toBeNull();
    expect(suggestItemIcon('Tシャツ2枚')).toBeNull();
    expect(suggestItemIcon('シャツ')).toBeNull();
  });
});
