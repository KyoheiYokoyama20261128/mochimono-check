import { describe, expect, it } from 'vitest';
import { ITEM_ICON_ID_PATTERN } from '../../domain/checklist/validation';
import { normalizeForMatching } from '../../domain/shared/normalizeForMatching';
import catalog from './catalog.json';
import { ITEM_ICON_GROUPS, ITEM_ICONS, itemIconOf, suggestItemIcon } from './itemIcons';

describe('ITEM_ICONS', () => {
  it('catalog.json の順に並び、URL は base + item-icons/ + file', () => {
    expect(ITEM_ICONS.map((i) => i.id)).toEqual(catalog.map((e) => e.id));
    expect(itemIconOf('tshirt')).toEqual({
      id: 'tshirt',
      label: 'Tシャツ',
      url: `${import.meta.env.BASE_URL}item-icons/tshirt.png`,
      group: 'basic',
    });
  });

  it('ID はドメインの形式に合い、ID・ラベルとも重複しない', () => {
    for (const icon of ITEM_ICONS) expect(icon.id).toMatch(ITEM_ICON_ID_PATTERN);
    expect(new Set(ITEM_ICONS.map((i) => i.id)).size).toBe(ITEM_ICONS.length);
    expect(new Set(ITEM_ICONS.map((i) => i.label)).size).toBe(ITEM_ICONS.length);
  });

  it('見出しの順にまとまって並ぶ（同じ見出しが2回出ない）', () => {
    const groups = ITEM_ICONS.map((i) => i.group).filter((g, i, all) => g !== all[i - 1]);
    expect(groups).toEqual(ITEM_ICON_GROUPS.map((g) => g.id));
  });

  it('画像のファイルがある', () => {
    const files = Object.keys(import.meta.glob('/public/item-icons/*.png')).map((path) => path.split('/').pop());
    expect(files.sort()).toEqual(catalog.map((e) => e.file).sort());
  });

  it('ラベル・別名は表記ゆれを吸収しても重複せず、空でない', () => {
    const terms = catalog.flatMap((e) => [e.label, ...e.aliases].map(normalizeForMatching));
    for (const term of terms) expect(term).not.toBe('');
    expect(new Set(terms).size).toBe(terms.length);
  });

  it('別名はそれだけを名前にするとそのアイコンになる', () => {
    for (const e of catalog) for (const alias of e.aliases) expect(suggestItemIcon(alias), alias).toBe(e.id);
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

  it('ひらがな・カタカナ、全角・半角、空白、英字の大小の違いを吸収する', () => {
    expect(suggestItemIcon('Ｔシャツ')).toBe('tshirt');
    expect(suggestItemIcon('tしゃつ')).toBe('tshirt');
    expect(suggestItemIcon('ｴﾌﾟﾛﾝ')).toBe(itemIdOfLabel('エプロン'));
    expect(suggestItemIcon('オムツ')).toBe(itemIdOfLabel('おむつ'));
    expect(suggestItemIcon('ループ タオル')).toBe(itemIdOfLabel('ループタオル'));
  });

  it('別名・読みがなでも選ぶ', () => {
    expect(suggestItemIcon('くつした')).toBe('socks');
    expect(suggestItemIcon('ソックス2足')).toBe('socks');
    expect(suggestItemIcon('うわばき')).toBe('indoor-shoes');
    expect(suggestItemIcon('ぼうし')).toBe(itemIdOfLabel('帽子'));
  });

  it('複数の語を含むときは長い語を優先する', () => {
    expect(suggestItemIcon('半ズボン')).toBe(itemIdOfLabel('半ズボン'));
    expect(suggestItemIcon('コップ袋')).toBe(itemIdOfLabel('コップ袋'));
    expect(suggestItemIcon('長袖Tシャツ')).toBe('tshirt');
    expect(suggestItemIcon('ハーフパンツ')).toBe(itemIdOfLabel('半ズボン'));
    expect(suggestItemIcon('バスタオル')).toBe(itemIdOfLabel('バスタオル'));
    expect(suggestItemIcon('レインコート')).toBe(itemIdOfLabel('レインコート'));
    expect(suggestItemIcon('くつした')).toBe('socks');
  });

  it('同じ長さなら名前の後ろにある方', () => {
    expect(suggestItemIcon('パンツタイプおむつ')).toBe(itemIdOfLabel('おむつ'));
    expect(suggestItemIcon('長靴と帽子')).toBe(itemIdOfLabel('帽子'));
    expect(suggestItemIcon('帽子と長靴')).toBe(itemIdOfLabel('長靴'));
  });

  it('ラベル・別名を含まなければ null（空白だけの名前も null）', () => {
    expect(suggestItemIcon('')).toBeNull();
    expect(suggestItemIcon('　 ')).toBeNull();
    expect(suggestItemIcon('貯金箱')).toBeNull();
  });

  it('小学校の持ち物を選ぶ', () => {
    expect(suggestItemIcon('ランドセル')).toBe('randoseru');
    expect(suggestItemIcon('給食着')).toBe('lunch-smock-bag');
    expect(suggestItemIcon('赤白帽')).toBe('red-white-cap');
    expect(suggestItemIcon('赤白帽子')).toBe('red-white-cap');
    expect(suggestItemIcon('鍵盤ハーモニカ')).toBe('keyboard-harmonica');
    expect(suggestItemIcon('鉛筆5本')).toBe('pencil');
    expect(suggestItemIcon('赤い色鉛筆')).toBe('colored-pencils');
    expect(suggestItemIcon('体育着')).toBe('gym-clothes');
  });

  it('教科書・ノート・プリントは、ほかの語があればそちらを優先する', () => {
    expect(suggestItemIcon('国語の教科書')).toBe('japanese');
    expect(suggestItemIcon('さんすうノート')).toBe('arithmetic');
    expect(suggestItemIcon('漢字ドリル')).toBe('japanese');
    expect(suggestItemIcon('連絡ノート')).toBe('contact-book');
    expect(suggestItemIcon('教科書')).toBe('textbook');
    expect(suggestItemIcon('ノート2冊')).toBe('notebook');
    expect(suggestItemIcon('教科書とノート')).toBe('notebook'); // どちらも後回しの語なら、いつもの決まり（後ろの語）
  });

  it('ひらがなの「りか」は別の語に含まれやすいので理科にしない', () => {
    expect(suggestItemIcon('ふりかけ')).toBeNull();
    expect(suggestItemIcon('理科')).toBe('science');
  });
});

function itemIdOfLabel(label: string): string {
  const icon = ITEM_ICONS.find((i) => i.label === label);
  if (icon === undefined) throw new Error(`no icon: ${label}`);
  return icon.id;
}
