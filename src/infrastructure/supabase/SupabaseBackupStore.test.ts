import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OfflineError } from '../../application/errors';
import { BackupIdConflictError } from '../../application/household/errors';
import { AdviceSettings } from '../../domain/advice/AdviceSettings';
import { Checklist } from '../../domain/checklist/Checklist';
import { sourceEntry } from '../../domain/info/infoTestHelpers';
import { LocalDate } from '../../domain/shared/LocalDate';
import { StampBook } from '../../domain/stamps/StampBook';
import { FakeAdviceRemoteApi } from '../../testing/FakeAdviceRemoteApi';
import { FakeBackupRemoteApi } from '../../testing/FakeBackupRemoteApi';
import { FakeChecklistRemoteApi } from '../../testing/FakeChecklistRemoteApi';
import { FakeInfoRemoteApi } from '../../testing/FakeInfoRemoteApi';
import { FakeStampRemoteApi } from '../../testing/FakeStampRemoteApi';
import { SupabaseAdviceSettingsRepository } from './SupabaseAdviceRepository';
import { SupabaseBackupStore } from './SupabaseBackupStore';
import { SupabaseChecklistRepository } from './SupabaseChecklistRepository';
import { SupabaseInfoRepository } from './SupabaseInfoRepository';
import { SupabaseStampRepository } from './SupabaseStampRepository';

const NOW = new Date('2026-12-27T12:00:00.000Z');
const H = 'h1';

const contents = () => ({
  checklists: [Checklist.create({ id: 'c1', name: '保育園', now: NOW })],
  sources: [sourceEntry('s1', [{ id: 'e1', content: '遠足' }], { actor: 'm-papa' })],
  settings: AdviceSettings.defaults().update({ kidsMode: true }, null, NOW),
  stamps: StampBook.of([{ day: LocalDate.of(2026, 1, 10), stampedAt: NOW }]),
});

describe('SupabaseBackupStore（共有モード。design.md 5.21）', () => {
  let lists: FakeChecklistRemoteApi;
  let info: FakeInfoRemoteApi;
  let advice: FakeAdviceRemoteApi;
  let stamps: FakeStampRemoteApi;
  let api: FakeBackupRemoteApi;
  let repos: ConstructorParameters<typeof SupabaseBackupStore>[2];
  let store: SupabaseBackupStore;

  beforeEach(() => {
    lists = new FakeChecklistRemoteApi();
    info = new FakeInfoRemoteApi();
    advice = new FakeAdviceRemoteApi();
    stamps = new FakeStampRemoteApi();
    api = new FakeBackupRemoteApi(lists, info, advice, stamps);
    repos = {
      checklists: new SupabaseChecklistRepository(lists, H),
      info: new SupabaseInfoRepository(info, H),
      settings: new SupabaseAdviceSettingsRepository(advice, H),
      stamps: new SupabaseStampRepository(stamps, H),
    };
    store = new SupabaseBackupStore(api, H, repos);
  });

  it('1回の呼び出しで全部を送り、読み直すと戻っている', async () => {
    await repos.stamps.addIfAbsent(LocalDate.of(2026, 12, 11));
    await store.restore(contents());
    expect(api.payloads).toHaveLength(1);
    expect(api.payloads[0]).toMatchObject({
      checklists: [{ id: 'c1', household_id: H }],
      info_sources: [{ source: { id: 's1', created_by: 'm-papa', updated_by: 'm-papa' }, entries: [{ id: 'e1', content: '遠足' }] }],
      settings: { kids_mode: true },
      stamps: [{ day: '2026-01-10', stamped_at: '2026-12-27T12:00:00.000Z' }],
    });
    const after = await store.load();
    expect(after.checklists.map((c) => c.name)).toEqual(['保育園']);
    expect(after.sources!.map((s) => s.id)).toEqual(['s1']);
    expect(after.settings!.kidsMode).toBe(true);
    expect(after.stamps!.stamps.map((s) => s.day.toString())).toEqual(['2026-01-10', '2026-12-11']);
  });

  it('入っていない部分は送らない', async () => {
    await store.restore({ ...contents(), sources: null, settings: null, stamps: null });
    expect(Object.keys(api.payloads[0]!)).toEqual(['checklists']);
  });

  it('復元したら、変わった部分の画面に通知する', async () => {
    const notified: string[] = [];
    repos.checklists.subscribe((e) => notified.push(e.type));
    repos.info.subscribe(() => notified.push('info'));
    repos.settings.subscribe(() => notified.push('settings'));
    repos.stamps.subscribe(() => notified.push('stamps'));
    await store.restore(contents());
    expect(notified.sort()).toEqual(['info', 'replacedAll', 'settings', 'stamps']);
  });

  it('復元したあと通信できなくなっても、復元した内容を表示できる', async () => {
    await store.restore(contents());
    for (const f of [lists, info, advice, stamps]) f.offline = true;
    const after = await store.load();
    expect(after.checklists).toHaveLength(1);
    expect(after.sources).toHaveLength(1);
    expect(after.settings!.kidsMode).toBe(true);
    expect(after.stamps!.count).toBe(1);
  });

  it('失敗したら通知せず、オフライン・他の世帯の ID を区別する', async () => {
    const listener = vi.fn();
    repos.info.subscribe(listener);
    lists.offline = true;
    await expect(store.restore(contents())).rejects.toBeInstanceOf(OfflineError);
    lists.offline = false;
    lists.foreignIds.add('c1');
    await expect(store.restore(contents())).rejects.toBeInstanceOf(BackupIdConflictError);
    expect(listener).not.toHaveBeenCalled();
  });
});
