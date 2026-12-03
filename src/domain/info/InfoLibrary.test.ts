import { describe, expect, it } from 'vitest';
import { AudienceKeywords } from './AudienceKeywords';
import { InfoLibrary } from './InfoLibrary';
import { YearMonth, YearMonthRange } from './YearMonth';
import { d, FY2026, sourceEntry } from './infoTestHelpers';

const none = AudienceKeywords.empty();
const at = (iso: string) => new Date(iso);

describe('InfoLibrary.entriesOn', () => {
  it('その日の項目を、期間の短い資料 → 新しい資料 → 資料の順で返す', () => {
    const yearly = sourceEntry('year', [{ date: d('2026-12-02'), content: '生活発表会の練習' }], {
      fields: { period: FY2026 },
      now: at('2026-12-01T00:00:00Z'),
    });
    const menu = sourceEntry('menu', [
      { date: d('2026-12-02'), heading: '給食', content: 'ごはん' },
      { date: d('2026-12-03'), heading: '給食', content: 'パン' },
      { date: d('2026-12-02'), heading: 'おやつ', content: '牛乳' },
    ], { now: at('2026-11-20T00:00:00Z') });
    const letter = sourceEntry('letter', [{ date: d('2026-12-02'), content: '上履きを持ち帰ります' }], { now: at('2026-11-30T00:00:00Z') });
    const lib = InfoLibrary.of([yearly, menu, letter]);
    expect(lib.entriesOn(d('2026-12-02'), none).map((e) => e.content)).toEqual(['上履きを持ち帰ります', 'ごはん', '牛乳', '生活発表会の練習']);
  });

  it('自分向けの語で絞り込む（対象が空なら出す）', () => {
    const s = sourceEntry('s', [
      { date: d('2026-12-02'), targets: ['さくら組'], content: 'A' },
      { date: d('2026-12-02'), targets: ['ひまわり組'], content: 'B' },
      { date: d('2026-12-02'), content: 'C' },
    ]);
    const lib = InfoLibrary.of([s]);
    expect(lib.entriesOn(d('2026-12-02'), AudienceKeywords.of(['サクラ'])).map((e) => e.content)).toEqual(['A', 'C']);
    expect(lib.entriesOn(d('2026-12-02'), none)).toHaveLength(3);
  });

  it('同じ日付・見出し・内容（空白・記号の違いは無視）は更新の新しい資料の方だけ残す', () => {
    const old = sourceEntry('old', [{ date: d('2026-12-14'), content: '生活発表会' }], { fields: { period: FY2026 }, now: at('2026-04-01T00:00:00Z') });
    const fresh = sourceEntry('new', [{ date: d('2026-12-14'), content: '生活 発表会。' }], { now: at('2026-11-30T00:00:00Z') });
    const lib = InfoLibrary.of([old, fresh]);
    const got = lib.entriesOn(d('2026-12-14'), none);
    expect(got).toHaveLength(1);
    expect(got[0]?.sourceId).toBe('new');
    // 見出しが違えば別物
    const other = sourceEntry('h', [{ date: d('2026-12-14'), heading: '行事', content: '生活発表会' }]);
    expect(InfoLibrary.of([old, other]).entriesOn(d('2026-12-14'), none)).toHaveLength(2);
  });

  it('使わない資料の項目は出さず、重複のまとめにも使わない（Q-A29）', () => {
    const old = sourceEntry('old', [{ date: d('2026-12-14'), content: '生活発表会' }], { fields: { period: FY2026 }, now: at('2026-04-01T00:00:00Z') });
    const fresh = sourceEntry('new', [{ date: d('2026-12-14'), content: '生活発表会' }], { now: at('2026-11-30T00:00:00Z') });
    const got = InfoLibrary.of([old, fresh]).entriesOn(d('2026-12-14'), none, (id) => id !== 'new');
    expect(got.map((e) => e.sourceId)).toEqual(['old']);
    const notices = sourceEntry('n', [{ date: null, content: 'お知らせ' }]);
    expect(InfoLibrary.of([notices]).noticesFor(d('2026-12-02'), none, () => false)).toEqual([]);
  });
});

describe('InfoLibrary.noticesFor', () => {
  it('月の指定がある日付なしの項目はその月だけ、指定が無ければ資料の期間のあいだずっと', () => {
    const s = sourceEntry('s', [
      { month: YearMonth.of(2026, 12), content: '避難訓練（日にち未定）' },
      { month: YearMonth.of(2027, 1), content: '1月の目標' },
      { content: '年間の目標' },
      { date: d('2026-12-02'), content: '日付あり' },
    ], { fields: { period: FY2026 } });
    const lib = InfoLibrary.of([s]);
    expect(lib.noticesFor(d('2026-12-02'), none).map((e) => e.content)).toEqual(['避難訓練（日にち未定）', '年間の目標']);
    expect(lib.noticesFor(d('2027-01-10'), none).map((e) => e.content)).toEqual(['1月の目標', '年間の目標']);
    expect(lib.noticesFor(d('2027-04-01'), none)).toEqual([]);
  });

  it('絞り込む', () => {
    const s = sourceEntry('s', [{ targets: ['乳児'], content: 'A' }]);
    expect(InfoLibrary.of([s]).noticesFor(d('2026-12-02'), AudienceKeywords.of(['幼児']))).toEqual([]);
  });
});

describe('InfoLibrary の一覧と更新', () => {
  const dec = sourceEntry('dec', [{ content: '日付なし' }, { date: d('2026-12-10'), content: '10日' }, { date: d('2026-12-02'), content: '2日' }]);
  const yearly = sourceEntry('year', [{ content: 'x' }], { fields: { period: FY2026 } });
  const nov = sourceEntry('nov', [{ content: 'y' }], { fields: { period: YearMonthRange.month(YearMonth.of(2026, 11)) } });

  it('sources は対象期間の新しい順', () => {
    expect(InfoLibrary.of([nov, dec, yearly]).sources().map((s) => s.id)).toEqual(['year', 'dec', 'nov']);
  });

  it('entriesOf は日付順・日付なしは最後', () => {
    expect(InfoLibrary.of([dec]).entriesOf('dec').map((e) => e.content)).toEqual(['2日', '10日', '日付なし']);
    expect(InfoLibrary.of([dec]).entriesOf('none')).toEqual([]);
  });

  it('withEntry は置き換え・追加、withoutSource は削除', () => {
    const lib = InfoLibrary.of([dec]);
    const replaced = sourceEntry('dec', [{ content: '新' }]);
    expect(lib.withEntry(replaced).find('dec')?.entries.map((e) => e.content)).toEqual(['新']);
    expect(lib.withEntry(nov).items).toHaveLength(2);
    expect(lib.withoutSource('dec').isEmpty).toBe(true);
    expect(lib.items).toHaveLength(1); // 元は変わらない
  });

  it('withoutExpired は期間の終わりが13か月より前の資料を除く', () => {
    const lib = InfoLibrary.of([nov, yearly]);
    expect(lib.withoutExpired(d('2027-12-31')).items.map((x) => x.id).sort()).toEqual(['nov', 'year']);
    expect(lib.withoutExpired(d('2028-01-01')).items.map((x) => x.id)).toEqual(['year']);
  });
});
