import { describe, expect, it } from 'vitest';
import { EntryDraftError } from '../../domain/info/entryDrafts';
import { AudienceKeywords } from '../../domain/info/AudienceKeywords';
import { d, DEC, sourceEntry } from '../../domain/info/infoTestHelpers';
import { InMemoryInfoRepository } from '../../infrastructure/repository/InMemoryInfoRepository';
import { FixedClock, SequentialIdGenerator } from '../../testing/fakes';
import { FixedCurrentMemberProvider, NO_CURRENT_MEMBER } from '../CurrentMemberProvider';
import { InfoImportService, InfoSourceNotFoundError } from './InfoImportService';
import { InfoLibraryService } from './InfoLibraryService';
import { LibraryAdviceInfoQuery } from './LibraryAdviceInfoQuery';

const T = new Date('2026-11-30T03:00:00Z');

function setup(member = NO_CURRENT_MEMBER) {
  const repository = new InMemoryInfoRepository();
  const clock = new FixedClock(T);
  const service = new InfoImportService({ repository, clock, ids: new SequentialIdGenerator(), member });
  return { repository, clock, service };
}

describe('InfoImportService', () => {
  it('既定の対象期間は来月の1か月', () => {
    const { service } = setup();
    expect(service.defaultPeriod().from.toString()).toBe('2026-12');
    expect(service.defaultPeriod().months).toBe(1);
  });

  it('手入力の下書きは空の行が1つで、直した内容を保存できる', async () => {
    const { repository, service } = setup(new FixedCurrentMemberProvider('m1'));
    const draft = service.blankDraft({ period: DEC, title: '園だより' });
    expect(draft).toMatchObject({ sourceId: null, method: 'manual', title: '園だより' });
    expect(draft.entries).toHaveLength(1);
    const first = draft.entries[0];
    if (first === undefined) throw new Error('no row');
    const saved = await service.save({ ...draft, entries: [{ ...first, date: d('2026-12-02'), content: '上履きを持ち帰ります' }] });
    expect(saved.source.createdBy).toBe('m1');
    const lib = await repository.load();
    expect(lib.entriesOn(d('2026-12-02'), AudienceKeywords.empty()).map((e) => e.content)).toEqual(['上履きを持ち帰ります']);
  });

  it('不正な行があれば保存しない', async () => {
    const { repository, service } = setup();
    const draft = service.blankDraft({ period: DEC, title: 'x' });
    await expect(service.save(draft)).rejects.toBeInstanceOf(EntryDraftError);
    await expect(service.save({ ...draft, title: '', entries: draft.entries.map((e) => ({ ...e, content: 'a' })) })).rejects.toThrow(/題名/);
    expect((await repository.load()).isEmpty).toBe(true);
  });

  it('直す: 保存済みの項目で下書きを作り、id と作成者を保って保存する', async () => {
    const { repository, clock, service } = setup(new FixedCurrentMemberProvider('m2'));
    await repository.saveSource(sourceEntry('s1', [{ id: 'a', content: 'A', date: d('2026-12-05') }, { id: 'b', content: 'B' }], { actor: 'm1' }));
    const draft = await service.draftOf('s1');
    expect(draft.sourceId).toBe('s1');
    expect(draft.entries.map((e) => e.entryId)).toEqual(['a', 'b']);
    clock.set(new Date('2026-12-01T00:00:00Z'));
    const [a, b] = draft.entries;
    if (!a || !b) throw new Error('rows');
    const saved = await service.save({ ...draft, entries: [a, { ...b, content: 'B2' }, { ...b, content: 'コピー' }] });
    expect(saved.id).toBe('s1');
    expect(saved.source).toMatchObject({ createdBy: 'm1', updatedBy: 'm2' });
    const ids = saved.entries.map((e) => e.id);
    expect(ids.slice(0, 2)).toEqual(['a', 'b']);
    expect(new Set(ids).size).toBe(3);
    await expect(service.draftOf('none')).rejects.toBeInstanceOf(InfoSourceNotFoundError);
  });

  it('直している間に相手が消した資料は、同じ id で作り直す', async () => {
    const { repository, service } = setup();
    await repository.saveSource(sourceEntry('s1', [{ content: 'A' }]));
    const draft = await service.draftOf('s1');
    await repository.deleteSource('s1');
    const saved = await service.save(draft);
    expect(saved.id).toBe('s1');
    expect((await repository.load()).find('s1')).not.toBeNull();
  });
});

describe('InfoLibraryService', () => {
  it('削除と購読', async () => {
    const repository = new InMemoryInfoRepository([sourceEntry('s1', [{}])]);
    const service = new InfoLibraryService(repository);
    let calls = 0;
    const off = service.subscribe(() => (calls += 1));
    await service.delete('s1');
    await service.delete('s1');
    off();
    expect(calls).toBe(1);
    expect((await service.load()).isEmpty).toBe(true);
  });

  it('削除すると資料ごとの「使うリスト」の設定も消す。失敗しても削除は成功とする（Q-A29）', async () => {
    const repository = new InMemoryInfoRepository([sourceEntry('s1', [{}]), sourceEntry('s2', [{}])]);
    const forgotten: string[] = [];
    await new InfoLibraryService(repository, { forgetSource: async (id) => void forgotten.push(id) }).delete('s1');
    expect(forgotten).toEqual(['s1']);
    const failing = new InfoLibraryService(repository, { forgetSource: () => Promise.reject(new Error('offline')) });
    await expect(failing.delete('s2')).resolves.toBeUndefined();
    expect((await repository.load()).isEmpty).toBe(true);
  });
});

describe('LibraryAdviceInfoQuery', () => {
  it('対象日の情報とお知らせを資料の題名付きで返す', async () => {
    const repository = new InMemoryInfoRepository([
      sourceEntry('s1', [{ date: d('2026-12-02'), heading: '給食', content: 'ごはん', targets: ['幼児'] }, { content: 'お知らせ' }], {
        fields: { title: '12月の献立' },
      }),
    ]);
    const info = await new LibraryAdviceInfoQuery(repository).infoFor(d('2026-12-02'), { audience: AudienceKeywords.empty(), usesSource: () => true });
    expect(info.entries).toEqual([{ heading: '給食', targets: ['幼児'], content: 'ごはん', sourceTitle: '12月の献立' }]);
    expect(info.notices.map((n) => n.content)).toEqual(['お知らせ']);
  });

  it('この先の情報を日付と資料の題名付きで返す（Q-A41）', async () => {
    const repository = new InMemoryInfoRepository([
      sourceEntry('s1', [
        { date: d('2026-12-05'), heading: '遠足', content: 'お弁当' },
        { date: d('2026-12-03'), content: '避難訓練' },
        { date: d('2026-12-09'), content: '範囲外' },
        { content: '日付なし' },
      ], { fields: { title: '12月のおたより' } }),
    ]);
    const got = await new LibraryAdviceInfoQuery(repository).upcomingFor(d('2026-12-03'), d('2026-12-08'), {
      audience: AudienceKeywords.empty(),
      usesSource: () => true,
    });
    expect(got.map((e) => [e.date.toString(), e.heading, e.content, e.sourceTitle])).toEqual([
      ['2026-12-03', '', '避難訓練', '12月のおたより'],
      ['2026-12-05', '遠足', 'お弁当', '12月のおたより'],
    ]);
  });
});
