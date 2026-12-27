import { describe, expect, it } from 'vitest';
import { AdviceSettings } from '../../domain/advice/AdviceSettings';
import { Checklist } from '../../domain/checklist/Checklist';
import { sourceEntry } from '../../domain/info/infoTestHelpers';
import { LocalDate } from '../../domain/shared/LocalDate';
import { StampBook } from '../../domain/stamps/StampBook';
import { CorruptDataError, NewerSchemaVersionError } from './errors';
import { JsonBackupSerializer } from './JsonBackupSerializer';

const NOW = new Date('2026-12-27T12:00:00.000Z');
const serializer = new JsonBackupSerializer();

const full = () => ({
  checklists: [Checklist.create({ id: 'c1', name: '保育園', now: NOW })],
  sources: [sourceEntry('s1', [{ id: 'e1', date: LocalDate.of(2026, 12, 10), heading: '行事', targets: ['さくら'], content: '遠足' }], { actor: 'm1' })],
  settings: AdviceSettings.defaults()
    .update({ kidsMode: true }, 'm1', NOW)
    .withBirthdayAdded({ name: 'たろう', month: 4, day: 1 }, 'm1', NOW)
    .withNotificationList('c1', true, 'm1', NOW),
  stamps: StampBook.of([{ day: LocalDate.of(2026, 12, 11), stampedAt: NOW }]),
});

describe('JsonBackupSerializer（design.md 5.21）', () => {
  it('全部の部分が往復で同じになる', () => {
    const before = full();
    const after = serializer.deserialize(serializer.serialize(before, NOW));
    expect(after.checklists.map((c) => c.toSnapshot())).toEqual(before.checklists.map((c) => c.toSnapshot()));
    expect(after.sources).toEqual(before.sources);
    expect(after.stamps).toEqual(before.stamps);
    // 変えた人は記録しない（localStorage の形と同じ）
    expect(after.settings!.toSnapshot()).toEqual({ ...before.settings.toSnapshot(), updatedBy: null });
  });

  it('それぞれの部分が自分の schemaVersion を持つ', () => {
    expect(JSON.parse(serializer.serialize(full(), NOW))).toMatchObject({
      schemaVersion: 7,
      exportedAt: '2026-12-27T12:00:00.000Z',
      info: { schemaVersion: 1 },
      adviceSettings: { schemaVersion: 11 },
      stamps: { schemaVersion: 1, stamps: [{ day: '2026-12-11' }] },
    });
  });

  it('リストだけの前のファイルは、ほかの部分が null（変えない）', () => {
    const json = serializer.serialize({ ...full(), sources: null, settings: null, stamps: null }, NOW);
    expect(Object.keys(JSON.parse(json)).sort()).toEqual(['checklists', 'exportedAt', 'schemaVersion']);
    expect(serializer.deserialize(json)).toMatchObject({ sources: null, settings: null, stamps: null });
  });

  it('前の形式の設定は移行して読む', () => {
    const root = JSON.parse(serializer.serialize(full(), NOW));
    root.adviceSettings = { schemaVersion: 10, ...root.adviceSettings, notification: { ...root.adviceSettings.notification } };
    root.adviceSettings.schemaVersion = 10;
    delete root.adviceSettings.notification.breaks;
    expect(serializer.deserialize(JSON.stringify(root)).settings!.kidsMode).toBe(true);
  });

  const broken: [string, (root: ReturnType<typeof JSON.parse>) => void][] = [
    ['資料の部分が null', (r) => (r.info = null)],
    ['資料の項目が空の内容', (r) => (r.info.sources[0].entries[0].content = '')],
    ['資料の ID の重なり', (r) => r.info.sources.push({ ...r.info.sources[0], entries: [] })],
    ['項目の ID の重なり', (r) => r.info.sources.push({ ...r.info.sources[0], id: 's2' })],
    ['設定の種類が違う', (r) => (r.adviceSettings.adviceTarget = 'x')],
    ['スタンプの日付が無い日', (r) => (r.stamps.stamps[0].day = '2026-02-30')],
    ['スタンプが配列でない', (r) => (r.stamps.stamps = {})],
  ];
  it.each(broken)('%s なら全体を拒否する', (_label, change) => {
    const root = JSON.parse(serializer.serialize(full(), NOW));
    change(root);
    expect(() => serializer.deserialize(JSON.stringify(root))).toThrow(CorruptDataError);
  });

  it.each(['info', 'adviceSettings', 'stamps'])('%s だけが新しい形式でも拒否する', (key) => {
    const root = JSON.parse(serializer.serialize(full(), NOW));
    root[key].schemaVersion = 99;
    expect(() => serializer.deserialize(JSON.stringify(root))).toThrow(NewerSchemaVersionError);
  });
});
