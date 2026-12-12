import { describe, expect, it } from 'vitest';
import { AdviceSettings } from '../advice/AdviceSettings';
import { ValidationError } from '../checklist/errors';
import type { MemberId } from '../household/Member';
import { isNotReadyTime, NotificationSettings, NOTIFY_CHECKLIST_IDS_MAX } from './NotificationSettings';

const now = new Date('2026-12-12T11:00:00Z');
const actor = 'member-1' as MemberId;

describe('NotificationSettings（design.md 5.17・Q28）', () => {
  it('既定はどのリストも通知しない・種類はすべてオン・準備がまだは 20:30', () => {
    const s = NotificationSettings.defaults();
    expect(s.notifies('a')).toBe(false);
    expect(s.hasLists).toBe(false);
    expect(s.notReady).toBe(true);
    expect(s.notReadyAt).toBe('20:30');
    expect(s.upcoming).toBe(true);
    expect(s.partnerReady).toBe(true);
  });

  it('値が無い（足す前の）設定は既定', () => {
    expect(NotificationSettings.restore(undefined)).toEqual(NotificationSettings.defaults());
    expect(NotificationSettings.restore(null)).toEqual(NotificationSettings.defaults());
    expect(NotificationSettings.restore({})).toEqual(NotificationSettings.defaults());
    expect(NotificationSettings.restore({ notReady: false }).upcoming).toBe(true);
  });

  it('リストを通知する・しないを切り替えられ、新しいリストは通知しない', () => {
    const s = NotificationSettings.defaults().withList('a', true).withList('b', true);
    expect(s.notifies('a')).toBe(true);
    expect(s.notifies('b')).toBe(true);
    expect(s.notifies('c')).toBe(false);
    expect(s.checklistIds).toEqual(['a', 'b']);
    const off = s.withList('a', false);
    expect(off.notifies('a')).toBe(false);
    expect(off.checklistIds).toEqual(['b']);
    // 同じリストを2回オンにしても1つ
    expect(s.withList('b', true).checklistIds).toEqual(['a', 'b']);
    expect(() => s.withList('', true)).toThrow(ValidationError);
  });

  it('重複・空の ID はまとめ、上限を超えれば ValidationError', () => {
    expect(NotificationSettings.restore({ checklistIds: ['a', 'a', '', 'b'] }).checklistIds).toEqual(['a', 'b']);
    const many = Array.from({ length: NOTIFY_CHECKLIST_IDS_MAX + 1 }, (_, i) => `id-${i}`);
    expect(() => NotificationSettings.restore({ checklistIds: many })).toThrow(ValidationError);
    expect(() => NotificationSettings.restore({ checklistIds: 'a' as unknown as string[] })).toThrow(ValidationError);
  });

  it('準備がまだの時刻は30分刻みの "HH:MM" だけ', () => {
    for (const ok of ['00:00', '06:30', '20:30', '23:30']) expect(isNotReadyTime(ok)).toBe(true);
    for (const ng of ['20:15', '24:00', '7:00', '20:30:00', '', 2030, null]) expect(isNotReadyTime(ng)).toBe(false);
    expect(NotificationSettings.defaults().with({ notReadyAt: '21:00' }).notReadyAt).toBe('21:00');
    expect(() => NotificationSettings.defaults().with({ notReadyAt: '21:15' })).toThrow(ValidationError);
  });

  it('種類のスイッチを変えられ、スナップショットで往復できる', () => {
    const s = NotificationSettings.defaults().withList('a', true).with({ notReady: false, upcoming: false, partnerReady: false, notReadyAt: '07:00' });
    expect(s.toSnapshot()).toEqual({ checklistIds: ['a'], notReady: false, notReadyAt: '07:00', upcoming: false, partnerReady: false });
    expect(NotificationSettings.restore(s.toSnapshot())).toEqual(s);
  });
});

describe('AdviceSettings.notification', () => {
  it('既定は通知しない。値の無い古いスナップショットも既定', () => {
    expect(AdviceSettings.defaults().notification).toEqual(NotificationSettings.defaults());
    const old: Partial<ReturnType<AdviceSettings['toSnapshot']>> = AdviceSettings.defaults().toSnapshot();
    delete old.notification;
    expect(AdviceSettings.restore(old as ReturnType<AdviceSettings['toSnapshot']>).notification).toEqual(NotificationSettings.defaults());
  });

  it('リスト・種類を変えると、ほかの設定はそのままで操作者と日時を記録する', () => {
    const base = AdviceSettings.defaults().update({ kidsMode: true }, null, now);
    const s = base.withNotificationList('a', true, actor, now).withNotification({ notReadyAt: '21:30' }, actor, now);
    expect(s.notification.notifies('a')).toBe(true);
    expect(s.notification.notReadyAt).toBe('21:30');
    expect(s.kidsMode).toBe(true);
    expect(s.updatedBy).toBe(actor);
    expect(s.updatedAt).toEqual(now);
    expect(AdviceSettings.restore(s.toSnapshot())).toEqual(s);
  });
});
