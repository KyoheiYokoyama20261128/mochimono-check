import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChecklistService } from '../../application/ChecklistService';
import { FixedCurrentMemberProvider } from '../../application/CurrentMemberProvider';
import { OfflineError, RemoteServiceError } from '../../application/errors';
import { BackupIdConflictError } from '../../application/household/errors';
import { SerialExecutor } from '../../application/SerialExecutor';
import { Checklist } from '../../domain/checklist/Checklist';
import { LocalDate } from '../../domain/shared/LocalDate';
import type { ChecklistChangeEvent } from '../../domain/checklist/ChecklistRepository';
import { ChecklistNotFoundError } from '../../domain/checklist/errors';
import { FakeChecklistRemoteApi } from '../../testing/FakeChecklistRemoteApi';
import { FixedClock, SequentialIdGenerator } from '../../testing/fakes';
import type { ResumeEventSource } from '../BrowserLifecycle';
import { RemoteCallError } from './errors';
import { SupabaseChecklistRepository, type SupabaseChecklistRepositoryOptions } from './SupabaseChecklistRepository';
import { SupabaseRowMapper } from './SupabaseRowMapper';

const at = (m: number) => new Date(Date.UTC(2026, 10, 28, 7, 0) + m * 60_000);
const silent = { warn: vi.fn() };

function sample(id = 'c1', minute = 0): Checklist {
  return Checklist.create({ id, name: `リスト${id}`, now: at(minute) })
    .addItem({ id: `${id}-i1`, name: '着替え', quantity: 3 }, at(minute + 1))
    .addItem({ id: `${id}-i2`, name: '連絡帳' }, at(minute + 2));
}

class FakeLifecycle implements ResumeEventSource {
  readonly listeners = new Set<() => void>();
  onResume(listener: () => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
  resume() {
    for (const l of [...this.listeners]) l();
  }
}

function setup(options: SupabaseChecklistRepositoryOptions = {}, api = new FakeChecklistRemoteApi()) {
  const lifecycle = new FakeLifecycle();
  const repo = new SupabaseChecklistRepository(api, 'h1', { lifecycle, logger: silent, ...options });
  const events: ChecklistChangeEvent[] = [];
  return { api, repo, lifecycle, events, listen: () => repo.subscribe((e) => events.push(e)) };
}

describe('SupabaseChecklistRepository', () => {
  describe('読み書き', () => {
    it('往復: save → findById で同じ内容（checkedBy / lastResetBy を含む）', async () => {
      const { repo } = setup();
      const c = sample().toggleItem('c1-i1', at(5), 'm1').reset(at(6), 'm2').toggleItem('c1-i2', at(7), 'm2');
      await repo.save(c);
      const back = await repo.findById('c1');
      expect(back?.toSnapshot()).toEqual(c.toSnapshot());
      expect(await repo.findById('none')).toBeNull();
    });

    it('アイコンを保存して読み込める。icon を送らない古いアプリの保存でも消えない（5.7）', async () => {
      const { api, repo } = setup();
      const c = sample().updateItem('c1-i1', { icon: 'tshirt' }, at(5));
      await repo.save(c);
      expect((await repo.findById('c1'))?.getItem('c1-i1').icon).toBe('tshirt');
      // 古いアプリ: icon キーの無い持ち物の行を送る
      const payload = api.savedPayloads.at(-1)!;
      const oldItem: Record<string, unknown> = { ...payload.upsertItems[0]!, name: 'シャツ' };
      delete oldItem.icon;
      await api.saveChecklist({ ...payload, mode: 'items_only', upsertItems: [oldItem as never] });
      expect(api.items.get('c1-i1')).toMatchObject({ name: 'シャツ', icon: 'tshirt' });
    });

    it('曜日を保存して読み込める。weekdays を送らない古いアプリの保存でも消えない（5.9）', async () => {
      const { api, repo } = setup();
      const c = sample().updateItem('c1-i1', { weekdays: [1, 4] }, at(5));
      await repo.save(c);
      expect((await repo.findById('c1'))?.getItem('c1-i1').weekdays).toEqual([1, 4]);
      // 古いアプリ: weekdays キーの無い持ち物の行を送る
      const payload = api.savedPayloads.at(-1)!;
      const oldItem: Record<string, unknown> = { ...payload.upsertItems[0]!, name: 'シーツ' };
      delete oldItem.weekdays;
      await api.saveChecklist({ ...payload, mode: 'items_only', upsertItems: [oldItem as never] });
      expect(api.items.get('c1-i1')).toMatchObject({ name: 'シーツ', weekdays: [1, 4] });
    });

    it('今回だけの日付を保存して読み込める。only_on を送らない古いアプリの保存でも消えない（5.10）', async () => {
      const { api, repo } = setup();
      const c = sample().updateItem('c1-i1', { onlyOn: LocalDate.of(2026, 12, 10) }, at(5));
      await repo.save(c);
      expect((await repo.findById('c1'))?.getItem('c1-i1').onlyOn?.toString()).toBe('2026-12-10');
      // 古いアプリ（曜日まで対応）: only_on キーの無い持ち物の行を送る
      const payload = api.savedPayloads.at(-1)!;
      const oldItem: Record<string, unknown> = { ...payload.upsertItems[0]!, name: 'お弁当' };
      delete oldItem.only_on;
      await api.saveChecklist({ ...payload, mode: 'items_only', upsertItems: [oldItem as never] });
      expect(api.items.get('c1-i1')).toMatchObject({ name: 'お弁当', only_on: '2026-12-10', weekdays: null });
      // その古いアプリで曜日を付けると、日付は消える
      await api.saveChecklist({ ...payload, mode: 'items_only', upsertItems: [{ ...oldItem, weekdays: [3] } as never] });
      expect(api.items.get('c1-i1')).toMatchObject({ only_on: null, weekdays: [3] });
    });

    it('スキップを保存して読み込める。skipped_at を送らない古いアプリの保存でも消えない（5.13）', async () => {
      const { api, repo } = setup();
      await repo.save(sample().skipItem('c1-i1', at(5), 'm1'));
      const loaded = (await repo.findById('c1'))!;
      expect(loaded.isItemSkipped('c1-i1')).toBe(true);
      expect(loaded.skipOf('c1-i1')).toEqual({ at: at(5), by: 'm1' });
      // 古いアプリ: skipped_at / skipped_by キーの無い持ち物の行を送る
      const payload = api.savedPayloads.at(-1)!;
      const oldItem: Record<string, unknown> = { ...payload.upsertItems[0]!, name: 'シーツ' };
      delete oldItem.skipped_at;
      delete oldItem.skipped_by;
      await api.saveChecklist({ ...payload, mode: 'items_only', upsertItems: [oldItem as never] });
      expect(api.items.get('c1-i1')).toMatchObject({ name: 'シーツ', skipped_at: at(5).toISOString(), skipped_by: 'm1' });
      // スキップをやめると両方消える
      await repo.save((await repo.findById('c1'))!.unskipItem('c1-i1', at(6)));
      expect(api.items.get('c1-i1')).toMatchObject({ skipped_at: null, skipped_by: null });
    });

    it('リセットで終わった今回だけの持ち物を消すと、サーバーからも消える（5.10）', async () => {
      const { api, repo } = setup();
      await repo.save(sample().updateItem('c1-i2', { onlyOn: LocalDate.of(2026, 12, 10) }, at(5)));
      const loaded = (await repo.findById('c1'))!;
      await repo.save(loaded.reset(at(10), 'm1', LocalDate.of(2026, 12, 11)));
      expect(api.items.has('c1-i2')).toBe(false);
      expect((await repo.findById('c1'))?.items.map((i) => i.id)).toEqual(['c1-i1']);
    });

    it('並び順を保存して読み込め、findAll は並び順の順。sort_order を送らない古いアプリの保存でも消えない（5.11）', async () => {
      const { api, repo } = setup();
      await repo.save(sample('c1', 0));
      await repo.save(sample('c2', 10).withSortOrder(2000, at(11)));
      await repo.save((await repo.findById('c1'))!.withSortOrder(3000, at(20)));
      expect(api.savedPayloads.at(-1)).toMatchObject({ mode: 'update', checklist: { id: 'c1', sort_order: 3000 } });
      expect((await setup({}, api).repo.findAll()).map((c) => [c.id, c.sortOrder])).toEqual([
        ['c2', 2000],
        ['c1', 3000],
      ]);
      // 古いアプリ: sort_order キーの無いリストの行を送る。既存のリストは保存済みの値、新しいリストは世帯の末尾
      const payload = api.savedPayloads.at(-1)!;
      const oldList: Record<string, unknown> = { ...payload.checklist, name: '保育園' };
      delete oldList.sort_order;
      await api.saveChecklist({ ...payload, checklist: oldList as never });
      expect(api.checklists.get('c1')).toMatchObject({ name: '保育園', sort_order: 3000 });
      await api.saveChecklist({ ...payload, mode: 'upsert', checklist: { ...oldList, id: 'c3' } as never, upsertItems: [] });
      expect(api.checklists.get('c3')?.sort_order).toBe(4000);
    });

    it('findAll は（並び順が同じなら）作成日時順。読めない行は読み飛ばして警告する', async () => {
      const { api, repo } = setup();
      api.seed(SupabaseRowMapper.toChecklistWithItemsRow(sample('c2', 10), 'h1'));
      api.seed(SupabaseRowMapper.toChecklistWithItemsRow(sample('c1', 0), 'h1'));
      api.seed({ ...SupabaseRowMapper.toChecklistWithItemsRow(sample('bad', 5), 'h1'), name: '' });
      api.seed(SupabaseRowMapper.toChecklistWithItemsRow(sample('other', 1), 'h2'));
      silent.warn.mockClear();
      expect((await repo.findAll()).map((c) => c.id)).toEqual(['c1', 'c2']);
      expect(silent.warn).toHaveBeenCalledTimes(1);
      expect(api.checklists.has('bad')).toBe(true); // サーバーのデータは消さない
      expect(await repo.takeSkippedDataReport()).toBeNull();
    });

    it('新規は upsert、チェック1件は items_only・1行だけ送る', async () => {
      const { api, repo } = setup();
      const c = sample();
      await repo.save(c);
      expect(api.savedPayloads[0]?.mode).toBe('upsert');
      const loaded = (await repo.findById('c1'))!;
      await repo.save(loaded.toggleItem('c1-i2', at(5), 'm1'));
      expect(api.savedPayloads[1]).toMatchObject({ mode: 'items_only', deleteItemIds: [] });
      expect(api.savedPayloads[1]?.upsertItems.map((i) => i.id)).toEqual(['c1-i2']);
    });

    it('変更がなければ通信しない', async () => {
      const { api, repo } = setup();
      await repo.save(sample());
      await repo.save((await repo.findById('c1'))!);
      expect(api.calls.saveChecklist).toBe(1);
    });

    it('2台で同じリストの別の持ち物を続けてチェックしても、両方のチェックが残る（差分保存）', async () => {
      const api = new FakeChecklistRemoteApi();
      const clock = new FixedClock(at(10));
      const ids = new SequentialIdGenerator();
      const papaRepo = new SupabaseChecklistRepository(api, 'h1', { logger: silent });
      const mamaRepo = new SupabaseChecklistRepository(api, 'h1', { logger: silent });
      const papa = new ChecklistService(papaRepo, clock, ids, new SerialExecutor(), new FixedCurrentMemberProvider('papa'));
      const mama = new ChecklistService(mamaRepo, clock, ids, new SerialExecutor(), new FixedCurrentMemberProvider('mama'));
      await papaRepo.save(sample());
      // 2台とも同じ内容を表示している
      await papaRepo.findAll();
      await mamaRepo.findAll();
      await papa.toggleItem('c1', 'c1-i1');
      clock.advanceMinutes(1);
      await mama.toggleItem('c1', 'c1-i2');
      const result = (await papaRepo.findById('c1'))!;
      expect(result.checkOf('c1-i1')?.by).toBe('papa');
      expect(result.checkOf('c1-i2')?.by).toBe('mama');
    });

    it('delete はキャッシュから消して deleted を通知する', async () => {
      const { api, repo, events, listen } = setup();
      listen();
      await repo.save(sample());
      await repo.delete('c1');
      expect(api.checklists.has('c1')).toBe(false);
      expect(events).toEqual([
        { type: 'saved', id: 'c1' },
        { type: 'deleted', id: 'c1' },
      ]);
    });

    it('replaceAll は置き換えて replacedAll を通知。ID の重なり（23505）は BackupIdConflictError', async () => {
      const { api, repo, events, listen } = setup();
      listen();
      await repo.save(sample('old'));
      await repo.replaceAll([sample('c1'), sample('c2', 5)]);
      expect([...api.checklists.keys()].sort()).toEqual(['c1', 'c2']);
      expect(events.at(-1)).toEqual({ type: 'replacedAll' });
      api.foreignIds.add('c3');
      await expect(repo.replaceAll([sample('c3')])).rejects.toBeInstanceOf(BackupIdConflictError);
      expect([...api.checklists.keys()].sort()).toEqual(['c1', 'c2']);
    });

    it('サーバーの想定外のエラーは RemoteServiceError', async () => {
      const { api, repo } = setup();
      api.failNext('fetchAll', new RemoteCallError('server', '42501', 'permission denied', 403));
      await expect(repo.findAll()).rejects.toBeInstanceOf(RemoteServiceError);
    });
  });

  describe('画面を速く変える（Q16）', () => {
    /** saveChecklist を release() まで止める */
    function holdSaves(api: FakeChecklistRemoteApi) {
      const original = api.saveChecklist.bind(api);
      let release!: () => void;
      const gate = new Promise<void>((r) => (release = r));
      vi.spyOn(api, 'saveChecklist').mockImplementation(async (p) => {
        await gate;
        return original(p);
      });
      return () => release();
    }

    it('保存の完了を待たずに saved を通知し、保存中の findById は保存する内容を返す（取り直さない）', async () => {
      const { api, repo, events, listen } = setup();
      await repo.save(sample());
      listen();
      const release = holdSaves(api);
      const next = (await repo.findById('c1'))!.toggleItem('c1-i1', at(5), 'm1');
      const fetchesBefore = api.calls.fetchOne;
      const saving = repo.save(next);
      expect(events).toEqual([{ type: 'saved', id: 'c1' }]);
      expect((await repo.findById('c1'))?.isItemChecked('c1-i1')).toBe(true);
      expect(api.calls.fetchOne).toBe(fetchesBefore);
      release();
      await saving;
      expect(events).toEqual([{ type: 'saved', id: 'c1' }]);
      expect(api.items.get('c1-i1')?.checked_at).not.toBeNull();
    });

    it('保存に失敗したら元に戻して saved を通知し直し、エラーを投げる', async () => {
      const { api, repo, events, listen } = setup();
      await repo.save(sample());
      listen();
      api.failNext('saveChecklist', new RemoteCallError('network', null, 'Load failed'));
      const next = sample().toggleItem('c1-i1', at(5), 'm1');
      await expect(repo.save(next)).rejects.toBeInstanceOf(OfflineError);
      expect(events).toEqual([
        { type: 'saved', id: 'c1' },
        { type: 'saved', id: 'c1' },
      ]);
      api.offline = true;
      expect((await repo.findById('c1'))?.isItemChecked('c1-i1')).toBe(false);
    });

    it('新しいリストの保存に失敗したら、キャッシュから消す', async () => {
      const { api, repo } = setup();
      api.failNext('saveChecklist', new RemoteCallError('server', 'XX000', 'boom'));
      await expect(repo.save(sample())).rejects.toBeInstanceOf(RemoteServiceError);
      api.offline = true;
      await expect(repo.findById('c1')).rejects.toBeInstanceOf(OfflineError);
    });

    describe('Realtime がつながっている間', () => {
      beforeEach(() => {
        vi.useFakeTimers();
      });
      afterEach(() => {
        vi.useRealTimers();
      });

      it('読んでから相手の変更の通知が無いリストは取り直さない。通知が来たら取り直す', async () => {
        const { api, repo, listen } = setup();
        api.seed(SupabaseRowMapper.toChecklistWithItemsRow(sample(), 'h1'));
        listen();
        api.emitStatus('subscribed');
        await repo.findById('c1');
        const fetches = api.calls.fetchOne;
        await repo.findById('c1');
        expect(api.calls.fetchOne).toBe(fetches);
        api.emitItemChanged('c1');
        vi.advanceTimersByTime(100);
        await repo.findById('c1');
        expect(api.calls.fetchOne).toBe(fetches + 1);
      });

      it('つながる前・切れたあと・前面に戻ったときは取り直す', async () => {
        const { api, repo, lifecycle, listen } = setup();
        api.seed(SupabaseRowMapper.toChecklistWithItemsRow(sample(), 'h1'));
        listen();
        await repo.findById('c1');
        await repo.findById('c1');
        expect(api.calls.fetchOne).toBe(2); // まだつながっていない
        api.emitStatus('subscribed');
        await repo.findById('c1'); // つながる前に読んだ内容は信じない
        await repo.findById('c1');
        expect(api.calls.fetchOne).toBe(3);
        lifecycle.resume();
        await repo.findById('c1');
        expect(api.calls.fetchOne).toBe(4);
        api.emitStatus('disconnected');
        await repo.findById('c1');
        expect(api.calls.fetchOne).toBe(5);
      });

      it('保存中に相手の変更の通知が来たら、保存が終わってから saved を通知し直す', async () => {
        const { api, repo, events, listen } = setup();
        listen();
        api.emitStatus('subscribed');
        await repo.save(sample());
        const original = api.saveChecklist.bind(api);
        let release!: () => void;
        const gate = new Promise<void>((r) => (release = r));
        vi.spyOn(api, 'saveChecklist').mockImplementation(async (p) => {
          await gate;
          return original(p);
        });
        events.length = 0;
        const saving = repo.save(sample().toggleItem('c1-i1', at(5), 'm1'));
        api.emitItemChanged('c1');
        vi.advanceTimersByTime(100);
        expect(events).toEqual([
          { type: 'saved', id: 'c1' },
          { type: 'saved', id: 'c1' },
        ]);
        release();
        await saving;
        expect(events).toHaveLength(3);
      });
    });

    it('ChecklistService.toggleItem の onApplied は保存の前に呼ばれる', async () => {
      const { api, repo } = setup();
      await repo.save(sample());
      const release = holdSaves(api);
      const service = new ChecklistService(repo, new FixedClock(at(9)), new SequentialIdGenerator(), new SerialExecutor());
      let applied: Checklist | null = null;
      const done = service.toggleItem('c1', 'c1-i1', (next) => (applied = next));
      await vi.waitFor(() => expect(applied).not.toBeNull());
      expect(api.items.get('c1-i1')?.checked_at).toBeNull();
      release();
      await done;
      expect(api.items.get('c1-i1')?.checked_at).not.toBeNull();
    });
  });

  describe('相手が削除したリスト', () => {
    it('保存すると ChecklistNotFoundError、deleted を通知し、復活させない', async () => {
      const { api, repo, events, listen } = setup();
      listen();
      await repo.save(sample());
      const loaded = (await repo.findById('c1'))!;
      api.remove('c1'); // 相手が削除
      await expect(repo.save(loaded.toggleItem('c1-i1', at(5), 'm1'))).rejects.toBeInstanceOf(ChecklistNotFoundError);
      expect(events.at(-1)).toEqual({ type: 'deleted', id: 'c1' });
      expect(api.checklists.has('c1')).toBe(false);
    });

    it('ChecklistService 経由でも ChecklistNotFoundError', async () => {
      const { api, repo } = setup();
      const service = new ChecklistService(repo, new FixedClock(at(5)), new SequentialIdGenerator());
      await repo.save(sample());
      api.remove('c1');
      await expect(service.toggleItem('c1', 'c1-i1')).rejects.toBeInstanceOf(ChecklistNotFoundError);
    });

    it('複製したリスト（キャッシュに無い新しいリスト）は upsert で全持ち物を1回で送る（5.5）', async () => {
      const { api, repo, events, listen } = setup();
      listen();
      const service = new ChecklistService(
        repo,
        new FixedClock(at(30)),
        new SequentialIdGenerator('new'),
        new SerialExecutor(),
        new FixedCurrentMemberProvider('m1'),
      );
      // 元のリストはチェック・リセット済み
      await repo.save(sample().toggleItem('c1-i1', at(5), 'm1').reset(at(6), 'm2').toggleItem('c1-i2', at(7), 'm2'));
      await repo.findAll();
      const originalRows = await api.fetchOne('c1');
      api.savedPayloads.length = 0;

      const copy = await service.duplicateChecklist('c1', 'リストc1のコピー');

      expect(api.savedPayloads).toHaveLength(1);
      const payload = api.savedPayloads[0]!;
      expect(payload.mode).toBe('upsert');
      expect(payload.deleteItemIds).toEqual([]);
      expect(payload.checklist).toMatchObject({
        id: 'new-1',
        household_id: 'h1',
        name: 'リストc1のコピー',
        last_reset_at: null,
        last_reset_by: null,
        created_at: at(30).toISOString(),
        updated_at: at(30).toISOString(),
      });
      expect(payload.upsertItems.map((i) => [i.id, i.checklist_id, i.name, i.quantity, i.sort_order])).toEqual([
        ['new-2', 'new-1', '着替え', 3, 1000],
        ['new-3', 'new-1', '連絡帳', 1, 2000],
      ]);
      for (const item of payload.upsertItems) {
        expect(item).toMatchObject({ checked_at: null, checked_by: null, created_at: at(30).toISOString() });
      }
      // 保存した内容が読み戻せ、元のリストはサーバーでも変わらない
      expect((await repo.findById('new-1'))?.toSnapshot()).toEqual(copy.toSnapshot());
      expect(await api.fetchOne('c1')).toEqual(originalRows);
      expect(events).toContainEqual({ type: 'saved', id: 'new-1' });
    });
  });

  describe('オフライン', () => {
    it('読み込み済みならキャッシュを返し、保存は OfflineError(write)', async () => {
      const { api, repo } = setup();
      await repo.save(sample());
      await repo.findAll();
      api.offline = true;
      expect((await repo.findAll()).map((c) => c.id)).toEqual(['c1']);
      const cached = (await repo.findById('c1'))!;
      expect(cached.id).toBe('c1');
      const error = await repo.save(cached.toggleItem('c1-i1', at(5), 'm1')).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(OfflineError);
      expect((error as OfflineError).operation).toBe('write');
      await expect(repo.delete('c1')).rejects.toBeInstanceOf(OfflineError);
      await expect(repo.replaceAll([])).rejects.toBeInstanceOf(OfflineError);
      // 失敗した保存はキャッシュに入らない
      expect((await repo.findById('c1'))?.checkOf('c1-i1')).toBeNull();
    });

    it('未読み込みなら OfflineError(read)', async () => {
      const { api, repo } = setup();
      api.offline = true;
      const error = await repo.findAll().catch((e: unknown) => e);
      expect(error).toBeInstanceOf(OfflineError);
      expect((error as OfflineError).operation).toBe('read');
      await expect(repo.findById('c1')).rejects.toBeInstanceOf(OfflineError);
    });

    it('通信が戻ればサーバーの内容を読む', async () => {
      const { api, repo } = setup();
      await repo.findAll();
      api.offline = true;
      expect(await repo.findAll()).toEqual([]);
      api.offline = false;
      api.seed(SupabaseRowMapper.toChecklistWithItemsRow(sample(), 'h1'));
      expect((await repo.findAll()).map((c) => c.id)).toEqual(['c1']);
    });
  });

  describe('Realtime の通知', () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it('対応表どおりに saved / deleted を出す。キャッシュに無い ID の DELETE は無視する', async () => {
      const { api, repo, events, listen } = setup();
      await repo.save(sample('c1'));
      listen();
      api.emitChecklistChanged('c1');
      vi.advanceTimersByTime(100);
      api.emitItemChanged('c2');
      vi.advanceTimersByTime(100);
      api.emitChecklistDeleted('other-household-list');
      api.emitChecklistDeleted('c1');
      vi.advanceTimersByTime(100);
      expect(events).toEqual([
        { type: 'saved', id: 'c1' },
        { type: 'saved', id: 'c2' },
        { type: 'deleted', id: 'c1' },
      ]);
    });

    it('100ms ためて同じ ID は最後の1つにまとめる', async () => {
      const { api, repo, events, listen } = setup();
      await repo.save(sample('c1'));
      listen();
      api.emitChecklistChanged('c1');
      api.emitItemChanged('c1');
      api.emitItemChanged('c2');
      vi.advanceTimersByTime(99);
      expect(events).toEqual([]);
      vi.advanceTimersByTime(1);
      expect(events).toEqual([
        { type: 'saved', id: 'c1' },
        { type: 'saved', id: 'c2' },
      ]);
    });

    it('異なるリストが4つ以上なら replacedAll 1つにまとめる', () => {
      const { api, events, listen } = setup();
      listen();
      for (const id of ['a', 'b', 'c', 'd', 'a']) api.emitItemChanged(id);
      vi.advanceTimersByTime(100);
      expect(events).toEqual([{ type: 'replacedAll' }]);
    });

    it('自分の保存はすぐ通知する（Realtime を待たない）', async () => {
      const { repo, events, listen } = setup();
      listen();
      await repo.save(sample());
      expect(events).toEqual([{ type: 'saved', id: 'c1' }]);
    });

    it('disconnected → subscribed で replacedAll。最初の subscribed では出さない', () => {
      const { api, events, listen } = setup();
      listen();
      api.emitStatus('subscribed');
      vi.advanceTimersByTime(100);
      expect(events).toEqual([]);
      api.emitStatus('disconnected');
      api.emitStatus('disconnected');
      vi.advanceTimersByTime(100);
      expect(events).toEqual([]);
      api.emitStatus('subscribed');
      vi.advanceTimersByTime(100);
      expect(events).toEqual([{ type: 'replacedAll' }]);
    });

    it('前面復帰・オンライン復帰（lifecycle）で replacedAll', () => {
      const { lifecycle, events, listen } = setup();
      listen();
      lifecycle.resume();
      vi.advanceTimersByTime(100);
      expect(events).toEqual([{ type: 'replacedAll' }]);
    });

    it('最初のリスナーでチャンネルを開き、最後のリスナーが外れて少したつと閉じる', () => {
      const { api, repo, lifecycle } = setup({ closeDelayMs: 5000 });
      const a = repo.subscribe(() => {});
      const b = repo.subscribe(() => {});
      expect(api.subscriptionCount).toBe(1);
      expect(lifecycle.listeners.size).toBe(1);
      a();
      b();
      // 画面の切り替え（外してすぐ付け直す）では開き直さない
      vi.advanceTimersByTime(4999);
      const c = repo.subscribe(() => {});
      vi.advanceTimersByTime(10_000);
      expect(api.subscriptionCount).toBe(1);
      c();
      vi.advanceTimersByTime(5000);
      expect(api.subscriptionCount).toBe(0);
      expect(lifecycle.listeners.size).toBe(0);
    });

    it('閉じたあとは通知しない', () => {
      const { api, repo, events } = setup({ closeDelayMs: 0 });
      const off = repo.subscribe((e) => events.push(e));
      api.emitItemChanged('c1');
      off();
      vi.advanceTimersByTime(100);
      expect(events).toEqual([]);
    });
  });
});
