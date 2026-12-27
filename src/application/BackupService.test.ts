import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChecklistChangeEvent } from '../domain/checklist/ChecklistRepository';
import { InMemoryChecklistRepository } from '../infrastructure/repository/InMemoryChecklistRepository';
import { JsonBackupSerializer } from '../infrastructure/serialization/JsonBackupSerializer';
import { RepositoryBackupStore } from '../infrastructure/backup/RepositoryBackupStore';
import { InMemoryAdviceSettingsRepository } from '../infrastructure/repository/InMemoryAdviceRepository';
import { InMemoryInfoRepository } from '../infrastructure/repository/InMemoryInfoRepository';
import { InMemoryStampRepository } from '../infrastructure/repository/InMemoryStampRepository';
import type { ChecklistRepository } from '../domain/checklist/ChecklistRepository';
import { AdviceSettings } from '../domain/advice/AdviceSettings';
import { sourceEntry } from '../domain/info/infoTestHelpers';
import { FixedClock, SequentialIdGenerator } from '../testing/fakes';
import { BackupImportError, BackupService, backupFileName } from './BackupService';
import { AdviceSettingsService } from './advice/AdviceSettingsService';
import { ChecklistService } from './ChecklistService';
import { SerialExecutor } from './SerialExecutor';
import { LocalDate } from '../domain/shared/LocalDate';

/** 数える日（曜日付きの持ち物が無いリストでは、どの日でも結果は同じ。design.md 5.9） */
const DAY = LocalDate.of(2026, 11, 28);

describe('BackupService', () => {
  const stores = (checklists: ChecklistRepository) => ({
    checklists,
    info: new InMemoryInfoRepository(),
    settings: new InMemoryAdviceSettingsRepository(),
    stamps: new InMemoryStampRepository(),
  });
  let others: ReturnType<typeof stores>;
  let repo: InMemoryChecklistRepository;
  let clock: FixedClock;
  let checklists: ChecklistService;
  let backup: BackupService;

  beforeEach(async () => {
    repo = new InMemoryChecklistRepository();
    // JST 2026-11-28 21:05
    clock = new FixedClock(new Date('2026-11-28T12:05:00.000Z'));
    checklists = new ChecklistService(repo, clock, new SequentialIdGenerator());
    others = stores(repo);
    backup = new BackupService(new RepositoryBackupStore(others), clock, new JsonBackupSerializer());

    const { id } = await checklists.createChecklist('保育園');
    const c = await checklists.addItem(id, '着替え', 3);
    await checklists.addItem(id, '連絡帳', 1);
    clock.advanceMinutes(1);
    await checklists.toggleItem(id, c.items[0]!.id);
    await checklists.createChecklist('旅行');
  });

  const snapshots = async () => (await repo.findAll()).map((c) => c.toSnapshot());

  it('ファイル名は mochimono-check-backup-YYYYMMDD-HHmm.json（端末ローカル時刻）', async () => {
    const { fileName } = await backup.exportAll();
    expect(fileName).toBe('mochimono-check-backup-20261128-2106.json');
    // UTC では前日でも JST の日付になる
    expect(backupFileName(new Date('2026-01-01T15:04:00.000Z'))).toBe('mochimono-check-backup-20260102-0004.json');
  });

  it('書き出しは保存形式（schemaVersion・exportedAt 付き）の JSON', async () => {
    const { json } = await backup.exportAll();
    const parsed = JSON.parse(json);
    expect(parsed.schemaVersion).toBe(7);
    expect(parsed.exportedAt).toBe('2026-11-28T12:06:00.000Z');
    expect(parsed.checklists.map((c: { name: string }) => c.name)).toEqual(['保育園', '旅行']);
  });

  it('書き出し → 読み込みで同じ内容に戻る', async () => {
    const before = await snapshots();
    const { json } = await backup.exportAll();
    await repo.replaceAll([]);
    expect(await backup.importReplacingAll(json)).toMatchObject({ checklistCount: 2 });
    expect(await snapshots()).toEqual(before);
  });

  it('並べ替えた順も書き出して、読み込むとその順に戻る（5.11）', async () => {
    const travel = (await repo.findAll()).find((c) => c.name === '旅行')!;
    await checklists.moveChecklist(travel.id, 0);
    const { json } = await backup.exportAll();
    await repo.replaceAll([]);
    await backup.importReplacingAll(json);
    expect((await repo.findAll()).map((c) => c.name)).toEqual(['旅行', '保育園']);
  });

  it('読み込みは全置き換え（今のデータは消える）', async () => {
    const { json } = await backup.exportAll();
    await checklists.createChecklist('公園');
    await backup.importReplacingAll(json);
    expect((await repo.findAll()).map((c) => c.name)).toEqual(['保育園', '旅行']);
  });

  it('読み込み後に replacedAll が通知される', async () => {
    const { json } = await backup.exportAll();
    const events: ChecklistChangeEvent[] = [];
    repo.subscribe((e) => events.push(e));
    await backup.importReplacingAll(json);
    expect(events).toEqual([{ type: 'replacedAll' }]);
  });

  it.each([
    ['不正なJSON', '{"schemaVersion": 1, '],
    ['空文字', ''],
    ['root が配列', '[]'],
    ['schemaVersion がない', '{"checklists": []}'],
    ['未対応のバージョン', '{"schemaVersion": 99, "checklists": []}'],
  ])('%s では何も変更せず BackupImportError', async (_label, json) => {
    const before = await snapshots();
    const replaceSpy = vi.spyOn(repo, 'replaceAll');
    await expect(backup.importReplacingAll(json)).rejects.toBeInstanceOf(BackupImportError);
    expect(replaceSpy).not.toHaveBeenCalled();
    expect(await snapshots()).toEqual(before);
  });

  it('1件でも不正な持ち物があれば何も変更しない', async () => {
    const before = await snapshots();
    const parsed = JSON.parse((await backup.exportAll()).json);
    parsed.checklists[0].items[1].quantity = 0;
    await expect(backup.importReplacingAll(JSON.stringify(parsed))).rejects.toBeInstanceOf(BackupImportError);
    expect(await snapshots()).toEqual(before);
  });

  it('エラーの cause に原因が入る', async () => {
    const error = await backup.importReplacingAll('{').catch((e: unknown) => e);
    expect((error as BackupImportError).cause).toBeInstanceOf(Error);
  });

  it('リストが0件のバックアップも書き出し・読み込みできる', async () => {
    await repo.replaceAll([]);
    const { json } = await backup.exportAll();
    await checklists.createChecklist('公園');
    expect(await backup.importReplacingAll(json)).toMatchObject({ checklistCount: 0 });
    expect(await repo.findAll()).toEqual([]);
  });

  describe('リスト以外（design.md 5.21）', () => {
    beforeEach(async () => {
      await others.info.saveSource(sourceEntry('s1', [{ id: 'e1', content: '遠足' }]));
      await others.settings.save(AdviceSettings.defaults().update({ kidsMode: true, audienceKeywords: ['さくら'] }, null, clock.now()));
      await others.stamps.addIfAbsent(LocalDate.of(2026, 11, 28), clock.now());
    });

    it('資料・設定・スタンプも書き出し、読み込むと戻る。スタンプは足すだけで消さない', async () => {
      const { json } = await backup.exportAll();
      expect(backup.inspect(json)).toEqual({ checklistCount: 2, sourceCount: 1, hasSettings: true, stampCount: 1 });

      await others.info.deleteSource('s1');
      await others.info.saveSource(sourceEntry('s2', [{ id: 'e2' }]));
      await others.settings.save(AdviceSettings.defaults());
      await others.stamps.addIfAbsent(LocalDate.of(2026, 12, 1), clock.now());

      await backup.importReplacingAll(json);
      expect((await others.info.load()).items.map((x) => x.id)).toEqual(['s1']);
      const settings = await others.settings.load();
      expect(settings.kidsMode).toBe(true);
      expect(settings.audience.words).toEqual(['さくら']);
      expect((await others.stamps.load()).stamps.map((s) => s.day.toString())).toEqual(['2026-11-28', '2026-12-01']);
    });

    it('リストだけの前のファイルでは、資料・設定・スタンプは変えない', async () => {
      const { schemaVersion, exportedAt, checklists: lists } = JSON.parse((await backup.exportAll()).json);
      const old = JSON.stringify({ schemaVersion, exportedAt, checklists: lists });
      expect(await backup.importReplacingAll(old)).toEqual({ checklistCount: 2, sourceCount: null, hasSettings: false, stampCount: null });
      expect((await others.info.load()).items).toHaveLength(1);
      expect((await others.settings.load()).kidsMode).toBe(true);
      expect((await others.stamps.load()).count).toBe(1);
    });

    it('inspect は何も変更せず、不正なファイルは BackupImportError', async () => {
      const before = await snapshots();
      expect(() => backup.inspect('{')).toThrow(BackupImportError);
      expect(await snapshots()).toEqual(before);
    });

    it.each(['info', 'adviceSettings', 'stamps'])('%s が不正なら、リストも含めて何も変更しない', async (key) => {
      const parsed = JSON.parse((await backup.exportAll()).json);
      parsed.checklists = [];
      parsed[key] = { schemaVersion: 1 };
      const before = await snapshots();
      await expect(backup.importReplacingAll(JSON.stringify(parsed))).rejects.toBeInstanceOf(BackupImportError);
      expect(await snapshots()).toEqual(before);
    });
  });

  describe('ChecklistService との順序（SerialExecutor を共有）', () => {
    /** findById を gate が開くまで止められるリポジトリ（取得〜保存の途中の操作を再現する） */
    class GatedRepository extends InMemoryChecklistRepository {
      gate: Promise<void> | null = null;
      override async findById(id: string) {
        if (this.gate) await this.gate;
        return super.findById(id);
      }
    }

    async function setup(shared: boolean) {
      const gated = new GatedRepository();
      const serial = new SerialExecutor();
      const service = new ChecklistService(gated, clock, new SequentialIdGenerator('x'), serial);
      const backupService = new BackupService(
        new RepositoryBackupStore(stores(gated)),
        clock,
        new JsonBackupSerializer(),
        shared ? serial : new SerialExecutor(),
      );
      const { id } = await service.createChecklist('保育園');
      const c = await service.addItem(id, '着替え', 1);
      // 何もチェックしていない状態のバックアップ
      const { json } = await backupService.exportAll();
      clock.advanceMinutes(1);
      let open!: () => void;
      gated.gate = new Promise<void>((r) => (open = r));
      // 消し込みが取得の途中で止まっている間に復元を始める
      const toggling = service.toggleItem(id, c.items[0]!.id);
      const restoring = backupService.importReplacingAll(json);
      // 共有しないと、復元は消し込みを待たずに終わる（共有すると、消し込みが終わるまで始まらない）
      if (shared) await Promise.resolve();
      else await restoring;
      open();
      await Promise.all([toggling, restoring]);
      return (await gated.findById(id))!;
    }

    it('実行中の消し込みが終わってから復元するので、復元した内容が残る', async () => {
      const after = await setup(true);
      expect(after.checkedCount(DAY)).toBe(0);
    });

    it('設定の保存の途中で書き出し・復元をしない（design.md 5.21）', async () => {
      class SlowSettings extends InMemoryAdviceSettingsRepository {
        override async save(s: AdviceSettings) {
          await new Promise((r) => setTimeout(r, 5));
          await super.save(s);
        }
      }
      const slow = { ...stores(new InMemoryChecklistRepository()), settings: new SlowSettings() };
      const settingsSerial = new SerialExecutor();
      const settings = new AdviceSettingsService(slow.settings, clock, { currentMemberId: () => null }, settingsSerial);
      const service = new BackupService(new RepositoryBackupStore(slow), clock, new JsonBackupSerializer(), new SerialExecutor(), settingsSerial);

      // 押した直後に書き出しても、変えたあとの設定が入る
      const [, { json }] = await Promise.all([settings.update({ kidsMode: true }), service.exportAll()]);
      expect(JSON.parse(json).adviceSettings.kidsMode).toBe(true);
      // 保存の途中に復元しても、復元した設定が残る
      await Promise.all([settings.update({ kidsMode: false }), service.importReplacingAll(json)]);
      expect((await slow.settings.load()).kidsMode).toBe(true);
    });

    it('（参考）共有しないと、消し込みが復元の後に保存されて復元内容を上書きしてしまう', async () => {
      const after = await setup(false);
      expect(after.checkedCount(DAY)).toBe(1);
    });
  });
});
