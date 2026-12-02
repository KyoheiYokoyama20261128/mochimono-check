import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OfflineError } from '../../application/errors';
import { AudienceKeywords } from '../../domain/info/AudienceKeywords';
import { d, FY2026, sourceEntry } from '../../domain/info/infoTestHelpers';
import { YearMonth } from '../../domain/info/YearMonth';
import { FakeInfoRemoteApi } from '../../testing/FakeInfoRemoteApi';
import { SupabaseInfoRepository, SupabaseInfoRowMapper } from './SupabaseInfoRepository';

const quiet = { warn: vi.fn() };

const sample = () =>
  sourceEntry(
    's1',
    [
      { id: 'a', date: d('2026-12-01'), heading: '給食', targets: ['さくら組'], content: 'ごはん' },
      { id: 'b', month: YearMonth.of(2026, 12), content: '避難訓練' },
      { id: 'c', content: 'お知らせ' },
    ],
    { actor: 'member-1', fields: { method: 'pdf', fileName: '12月.pdf' } },
  );

function setup() {
  const api = new FakeInfoRemoteApi();
  const options = { logger: quiet, coalesceMs: 0, closeDelayMs: 0 };
  return { api, repo: new SupabaseInfoRepository(api, 'hh-1', options), partner: new SupabaseInfoRepository(api, 'hh-1', options) };
}

describe('SupabaseInfoRowMapper', () => {
  it('行 ⇔ InfoSourceEntry の往復（日付は時差でずれない）', () => {
    const s = sample();
    const { source, entries } = SupabaseInfoRowMapper.toPayload(s);
    expect(entries.map((e) => [e.date, e.month])).toEqual([
      ['2026-12-01', null],
      [null, '2026-12'],
      [null, null],
    ]);
    const row = {
      ...source,
      created_at: '2026-11-30T03:00:00+00:00',
      created_by: 'member-1',
      updated_by: 'member-1',
      info_entries: entries.map((e, position) => ({ ...e, position })),
    };
    const back = SupabaseInfoRowMapper.fromRow(JSON.parse(JSON.stringify(row)));
    expect(back.source.toSnapshot()).toEqual(s.source.toSnapshot());
    expect(back.entries.map((e) => e.toSnapshot())).toEqual(s.entries.map((e) => e.toSnapshot()));
  });

  it('メンバーが抜けた資料（created_by が null）も読める', () => {
    const { source } = SupabaseInfoRowMapper.toPayload(sample());
    const back = SupabaseInfoRowMapper.fromRow({ ...source, created_by: null, updated_by: null, info_entries: [] });
    expect(back.source.createdBy).toBeNull();
  });
});

describe('SupabaseInfoRepository', () => {
  it('保存した資料を夫婦のどちらからも読める', async () => {
    const { repo, partner } = setup();
    await repo.saveSource(sample());
    const lib = await partner.load();
    expect(lib.entriesOn(d('2026-12-01'), AudienceKeywords.empty()).map((e) => e.content)).toEqual(['ごはん']);
    await partner.deleteSource('s1');
    expect((await repo.load()).isEmpty).toBe(true);
  });

  it('読めない資料は読み飛ばす', async () => {
    const { api, repo } = setup();
    await repo.saveSource(sample());
    await repo.saveSource(sourceEntry('s2', [{}], { fields: { period: FY2026 } }));
    const broken = api.sources.get('s2');
    if (broken) broken.period_from = 'oops';
    expect((await repo.load()).items.map((x) => x.id)).toEqual(['s1']);
  });

  it('通信できないときは最後に読んだ一覧を返し、保存・削除は OfflineError', async () => {
    const { api, repo } = setup();
    await repo.saveSource(sample());
    await repo.load();
    api.offline = true;
    expect((await repo.load()).find('s1')).not.toBeNull();
    await expect(repo.saveSource(sample())).rejects.toBeInstanceOf(OfflineError);
    await expect(repo.deleteSource('s1')).rejects.toBeInstanceOf(OfflineError);
  });

  it('一度も読めていなければ OfflineError', async () => {
    const { api, repo } = setup();
    api.offline = true;
    await expect(repo.load()).rejects.toBeInstanceOf(OfflineError);
  });

  describe('通知', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('相手の登録・読み込み済みの資料の削除だけを通知し、自分の保存もすぐ通知する', async () => {
      const { api, repo } = setup();
      const listener = vi.fn();
      const off = repo.subscribe(listener);
      await repo.saveSource(sample());
      await vi.runAllTimersAsync();
      expect(listener).toHaveBeenCalledTimes(1);

      api.emit();
      await vi.runAllTimersAsync();
      expect(listener).toHaveBeenCalledTimes(2);

      await repo.load();
      api.emit({ deletedId: 'other-household' });
      await vi.runAllTimersAsync();
      expect(listener).toHaveBeenCalledTimes(2);
      api.emit({ deletedId: 's1' });
      await vi.runAllTimersAsync();
      expect(listener).toHaveBeenCalledTimes(3);
      off();
    });
  });
});
