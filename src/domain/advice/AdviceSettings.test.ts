import { describe, expect, it } from 'vitest';
import { ValidationError } from '../checklist/errors';
import type { MemberId } from '../household/Member';
import { AdviceSettings } from './AdviceSettings';

const now = new Date('2026-12-02T01:00:00Z');
const actor = 'member-1' as MemberId;

describe('AdviceSettings', () => {
  it('既定はすべてのリストで出す・土日はお休み・AI を使う', () => {
    const s = AdviceSettings.defaults();
    expect(s.isAdviceEnabledFor('x')).toBe(true);
    expect(s.treatsWeekendAsDayOff('x')).toBe(true);
    expect(s.useAi).toBe(true);
    expect(s.audience.isEmpty).toBe(true);
    expect(s.updatedAt).toBeNull();
  });

  it('選んだリストだけで出す', () => {
    const s = AdviceSettings.defaults().update({ adviceTarget: 'selected' }, actor, now).withAdviceEnabled('a', true, actor, now);
    expect(s.isAdviceEnabledFor('a')).toBe(true);
    expect(s.isAdviceEnabledFor('b')).toBe(false);
    expect(s.withAdviceEnabled('a', false, actor, now).isAdviceEnabledFor('a')).toBe(false);
  });

  it('リストごとに「土日はお休み」を切り替える', () => {
    const s = AdviceSettings.defaults().withWeekendDayOff('weekend-list', false, actor, now);
    expect(s.treatsWeekendAsDayOff('weekend-list')).toBe(false);
    expect(s.treatsWeekendAsDayOff('other')).toBe(true);
    expect(s.withWeekendDayOff('weekend-list', true, actor, now).treatsWeekendAsDayOff('weekend-list')).toBe(true);
  });

  it('更新で操作者と日時を記録し、元は変わらない', () => {
    const before = AdviceSettings.defaults();
    const after = before.update({ useAi: false, audienceKeywords: ['さくら組'] }, actor, now);
    expect(after.useAi).toBe(false);
    expect(after.audience.isTargetOf(['さくら'])).toBe(true);
    expect(after.updatedBy).toBe(actor);
    expect(after.updatedAt).toEqual(now);
    expect(before.useAi).toBe(true);
  });

  it('同じリストを2回足しても1つ', () => {
    const s = AdviceSettings.defaults().withAdviceEnabled('a', true, actor, now).withAdviceEnabled('a', true, actor, now);
    expect(s.adviceChecklistIds).toEqual(['a']);
  });

  it('toSnapshot → restore で同じになる', () => {
    const s = AdviceSettings.defaults().update({ adviceTarget: 'selected', adviceChecklistIds: ['a'], noDayOffChecklistIds: ['b'] }, actor, now);
    expect(AdviceSettings.restore(s.toSnapshot())).toEqual(s);
  });

  it('不正な adviceTarget・多すぎるリストは ValidationError', () => {
    const snap = AdviceSettings.defaults().toSnapshot();
    expect(() => AdviceSettings.restore({ ...snap, adviceTarget: 'none' as 'all' })).toThrow(ValidationError);
    const many = Array.from({ length: 51 }, (_, i) => `l${i}`);
    expect(() => AdviceSettings.restore({ ...snap, adviceChecklistIds: many })).toThrow(ValidationError);
  });
});
