import { describe, expect, it } from 'vitest';
import { ValidationError } from '../checklist/errors';
import { YearMonth } from './YearMonth';
import { InfoSourceEntry, INFO_ENTRIES_MAX } from './InfoSourceEntry';
import { d, DEC, FY2026, input, sourceEntry, sourceFields, T0 } from './infoTestHelpers';

const T1 = new Date('2026-12-01T03:00:00Z');

describe('InfoSourceEntry', () => {
  it('position を渡された順に振り直し、作成者・日時を記録する', () => {
    const s = sourceEntry('s1', [{ content: 'a' }, { content: 'b' }], { actor: 'm1' });
    expect(s.entries.map((e) => [e.position, e.content])).toEqual([
      [0, 'a'],
      [1, 'b'],
    ]);
    expect(s.source.createdBy).toBe('m1');
    expect(s.source.updatedBy).toBe('m1');
    expect(s.source.createdAt).toEqual(T0);
    expect(s.entries[0]?.sourceId).toBe('s1');
  });

  it('期間外の日付・月は ValidationError', () => {
    expect(() => sourceEntry('s1', [{ date: d('2027-01-01') }])).toThrow(/1行目の日付/);
    expect(() => sourceEntry('s1', [{}, { month: YearMonth.of(2026, 11) }])).toThrow(/2行目の月/);
  });

  it('日付と月の両方は不正', () => {
    expect(() => sourceEntry('s1', [{ date: d('2026-12-02'), month: YearMonth.of(2026, 12) }])).toThrow(ValidationError);
  });

  it('件数の上限', () => {
    const many = Array.from({ length: INFO_ENTRIES_MAX + 1 }, () => ({}));
    expect(() => sourceEntry('s1', many)).toThrow(/400件/);
    expect(sourceEntry('s1', many.slice(1)).entries).toHaveLength(INFO_ENTRIES_MAX);
  });

  it('題名・内容・見出し・対象を整える', () => {
    const s = sourceEntry('s1', [{ heading: ' 給食 ', content: ' ごはん ', targets: [' さくら組 ', '', 'さくら組'] }], {
      fields: { title: '  献立  ' },
    });
    expect(s.source.title).toBe('献立');
    expect(s.entries[0]).toMatchObject({ heading: '給食', content: 'ごはん', targets: ['さくら組'] });
    expect(() => sourceEntry('s2', [{ content: '  ' }])).toThrow(/内容を入力/);
    expect(() => sourceEntry('s2', [{ content: 'あ'.repeat(301) }])).toThrow(/300文字/);
    expect(() => sourceEntry('s2', [{ heading: 'あ'.repeat(31) }])).toThrow(/30文字/);
    expect(() => sourceEntry('s2', [{ targets: Array.from({ length: 11 }, (_, i) => `t${i}`) }])).toThrow(/10個/);
    expect(() => sourceEntry('s2', [{}], { fields: { title: '' } })).toThrow(/題名/);
    expect(() => sourceEntry('s2', [{}], { fields: { title: 'あ'.repeat(41) } })).toThrow(/40文字/);
  });

  it('revise で id・作成者・作成日時を保ち、変わらない項目は日時もそのまま', () => {
    const s = sourceEntry('s1', [{ id: 'a', content: 'a' }, { id: 'b', content: 'b' }], { actor: 'm1' });
    const r = s.revise(
      sourceFields({ title: '年間予定', period: FY2026, method: 'pdf' }),
      [input({ id: 'b', content: 'b' }), input({ id: 'a', content: 'A' }), input({ id: 'c', content: 'c' })],
      'm2',
      T1,
    );
    expect(r.id).toBe('s1');
    expect(r.source).toMatchObject({ title: '年間予定', method: 'pdf', createdBy: 'm1', updatedBy: 'm2' });
    expect(r.source.createdAt).toEqual(T0);
    expect(r.source.updatedAt).toEqual(T1);
    const [b, a, c] = r.entries;
    expect([b?.id, a?.id, c?.id]).toEqual(['b', 'a', 'c']);
    expect(b?.updatedAt).toEqual(T0);
    expect(a?.createdAt).toEqual(T0);
    expect(a?.updatedAt).toEqual(T1);
    expect(c?.createdAt).toEqual(T1);
  });

  it('restore は別の資料の項目・重複 id を拒否する', () => {
    const s = sourceEntry('s1', [{ id: 'x' }]);
    const other = sourceEntry('s2', [{ id: 'y' }]);
    expect(() => InfoSourceEntry.restore(s.source, other.entries)).toThrow(ValidationError);
    expect(() => sourceEntry('s3', [{ id: 'z' }, { id: 'z' }])).toThrow(/重複/);
    expect(InfoSourceEntry.restore(s.source, s.entries).entries).toHaveLength(1);
    expect(DEC.months).toBe(1);
  });
});
