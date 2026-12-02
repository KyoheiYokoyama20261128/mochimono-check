import { describe, expect, it } from 'vitest';
import { YearMonth } from './YearMonth';
import { blankEntryDraft, DATE_WARNING, draftsFromEntries, draftsFromExtracted, EntryDraftError, parseTargets, validateDrafts } from './entryDrafts';
import { d, DEC, FY2026, sourceEntry } from './infoTestHelpers';

let n = 0;
const key = () => `k${++n}`;
const ex = (o: Partial<{ month: number | null; day: number | null; heading: string; targets: string[]; content: string }>) => ({
  month: null,
  day: null,
  heading: '',
  targets: [],
  content: '内容',
  ...o,
});

describe('draftsFromExtracted', () => {
  it('年は資料の期間から決める（年度の1月は翌年）', () => {
    const [a, b] = draftsFromExtracted([ex({ month: 1, day: 15 }), ex({ month: 5, day: 5 })], FY2026, key);
    expect(a?.date?.toString()).toBe('2027-01-15');
    expect(b?.date?.toString()).toBe('2026-05-05');
    expect(a?.warning).toBeNull();
  });

  it('解決できない日付は日付なし＋警告', () => {
    const [a, b] = draftsFromExtracted([ex({ month: 11, day: 3 }), ex({ month: 12, day: 32 })], DEC, key);
    expect(a).toMatchObject({ date: null, month: null, warning: DATE_WARNING });
    expect(b?.warning).toBe(DATE_WARNING);
  });

  it('月だけなら月の項目、期間外の月は警告。どちらも無ければお知らせ', () => {
    const [a, b, c] = draftsFromExtracted([ex({ month: 12 }), ex({ month: 1 }), ex({})], DEC, key);
    expect(a?.month?.toString()).toBe('2026-12');
    expect(b).toMatchObject({ month: null, warning: DATE_WARNING });
    expect(c).toMatchObject({ date: null, month: null, warning: null });
  });

  it('内容が空の行は捨て、上限で切る', () => {
    const drafts = draftsFromExtracted(
      [ex({ content: '  ' }), ex({ content: 'あ'.repeat(350), heading: 'い'.repeat(40), targets: ['', 'さくら', 'さくら', ...Array.from({ length: 12 }, (_, i) => `t${i}`)] })],
      DEC,
      key,
    );
    expect(drafts).toHaveLength(1);
    expect([...(drafts[0]?.content ?? '')]).toHaveLength(300);
    expect([...(drafts[0]?.heading ?? '')]).toHaveLength(30);
    expect(drafts[0]?.targets).toHaveLength(10);
    expect(drafts[0]?.targets[0]).toBe('さくら');
  });
});

describe('validateDrafts', () => {
  it('正しい下書きを項目の中身にする', () => {
    const out = validateDrafts([{ ...blankEntryDraft('a', d('2026-12-02')), content: ' 上履き ' }], DEC);
    expect(out[0]?.content).toBe('上履き');
  });

  it('何行目のエラーかを返す', () => {
    const drafts = [{ ...blankEntryDraft('a'), content: 'ok' }, blankEntryDraft('b')];
    try {
      validateDrafts(drafts, DEC);
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(EntryDraftError);
      expect((e as EntryDraftError).index).toBe(1);
      expect((e as EntryDraftError).message).toBe('2行目: 内容を入力してください');
    }
    expect(() => validateDrafts([{ ...blankEntryDraft('a', d('2027-01-01')), content: 'x' }], DEC)).toThrow('1行目の日付が対象期間に入っていません');
    expect(() => validateDrafts([{ ...blankEntryDraft('a'), month: YearMonth.of(2026, 11), content: 'x' }], DEC)).toThrow(EntryDraftError);
  });

  it('0件は保存できない', () => {
    expect(() => validateDrafts([], DEC)).toThrow(/1つ以上/);
  });
});

describe('そのほか', () => {
  it('parseTargets はカンマ・読点で区切る', () => {
    expect(parseTargets('さくら組, 幼児、3歳児，  ')).toEqual(['さくら組', '幼児', '3歳児']);
  });

  it('draftsFromEntries は保存済みの id を持つ', () => {
    const s = sourceEntry('s', [{ id: 'x', content: 'a', targets: ['t'] }]);
    expect(draftsFromEntries(s.entries, key)[0]).toMatchObject({ entryId: 'x', content: 'a', targets: ['t'] });
  });
});
