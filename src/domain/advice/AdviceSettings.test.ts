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
    expect(s.showParade).toBe(true);
    expect(s.showSky).toBe(true);
    expect(s.yearEndIsDayOff).toBe(true);
    expect(s.kidsMode).toBe(false);
    expect(s.audience.isEmpty).toBe(true);
    expect(s.updatedAt).toBeNull();
  });

  it('電車パレード・空模様を出すかを変えられ、値の無い古いスナップショットは出す（Q-A37）', () => {
    const s = AdviceSettings.defaults().update({ showParade: false, showSky: false }, actor, now);
    expect(s.showParade).toBe(false);
    expect(s.showSky).toBe(false);
    expect(s.updatedBy).toBe(actor);
    expect(AdviceSettings.restore(s.toSnapshot())).toEqual(s);
    const old: Partial<ReturnType<AdviceSettings['toSnapshot']>> = AdviceSettings.defaults().toSnapshot();
    delete old.showParade;
    delete old.showSky;
    const restored = AdviceSettings.restore(old as ReturnType<AdviceSettings['toSnapshot']>);
    expect(restored.showParade).toBe(true);
    expect(restored.showSky).toBe(true);
  });

  it('お祝いの日は、電車パレードを表示しない設定でも出す（Q-A52）', () => {
    const on = AdviceSettings.defaults();
    const off = on.update({ showParade: false }, actor, now);
    expect(on.showsParade(false)).toBe(true);
    expect(on.showsParade(true)).toBe(true);
    expect(off.showsParade(false)).toBe(false);
    expect(off.showsParade(true)).toBe(true);
  });

  it('子どもモードを使うかを変えられ、値の無い古いスナップショット・真偽値でない値は使わない（design.md 5.14）', () => {
    const s = AdviceSettings.defaults().update({ kidsMode: true }, actor, now);
    expect(s.kidsMode).toBe(true);
    expect(s.updatedBy).toBe(actor);
    expect(AdviceSettings.restore(s.toSnapshot())).toEqual(s);
    const old: Partial<ReturnType<AdviceSettings['toSnapshot']>> = s.toSnapshot();
    delete old.kidsMode;
    expect(AdviceSettings.restore(old as ReturnType<AdviceSettings['toSnapshot']>).kidsMode).toBe(false);
    expect(AdviceSettings.restore({ ...s.toSnapshot(), kidsMode: 'true' as unknown as boolean }).kidsMode).toBe(false);
  });

  it('時間割・使わない持ち物をたたむをリストごとに切り替えられ、既定・古いスナップショットは使わない（design.md 5.18）', () => {
    expect(AdviceSettings.defaults().usesTimetable('a')).toBe(false);
    expect(AdviceSettings.defaults().foldsUnused('a')).toBe(false);
    const s = AdviceSettings.defaults().withTimetable('a', true, actor, now).withUnusedFolded('b', true, actor, now);
    expect([s.usesTimetable('a'), s.usesTimetable('b')]).toEqual([true, false]);
    expect([s.foldsUnused('a'), s.foldsUnused('b')]).toEqual([false, true]);
    expect(s.updatedBy).toBe(actor);
    expect(AdviceSettings.restore(s.toSnapshot())).toEqual(s);
    expect(s.withTimetable('a', true, actor, now).timetableChecklistIds).toEqual(['a']);
    expect(s.withTimetable('a', false, actor, now).usesTimetable('a')).toBe(false);
    expect(s.withUnusedFolded('b', false, actor, now).foldsUnused('b')).toBe(false);
    const old: Partial<ReturnType<AdviceSettings['toSnapshot']>> = s.toSnapshot();
    delete old.timetableChecklistIds;
    delete old.foldUnusedChecklistIds;
    const restored = AdviceSettings.restore(old as ReturnType<AdviceSettings['toSnapshot']>);
    expect(restored.usesTimetable('a') || restored.foldsUnused('b')).toBe(false);
  });

  it('年末年始をお休みにするかを変えられ、値の無い古いスナップショットはお休み（Q-A39）', () => {
    const s = AdviceSettings.defaults().update({ yearEndIsDayOff: false }, actor, now);
    expect(s.yearEndIsDayOff).toBe(false);
    expect(AdviceSettings.restore(s.toSnapshot())).toEqual(s);
    const old: Partial<ReturnType<AdviceSettings['toSnapshot']>> = s.toSnapshot();
    delete old.yearEndIsDayOff;
    expect(AdviceSettings.restore(old as ReturnType<AdviceSettings['toSnapshot']>).yearEndIsDayOff).toBe(true);
  });

  it('dayOffRuleFor: 土日祝日はリストごと、年末年始は世帯で共通', () => {
    const s = AdviceSettings.defaults().withWeekendDayOff('swim', false, actor, now).update({ yearEndIsDayOff: false }, actor, now);
    expect(s.dayOffRuleFor('swim')).toEqual({ weekendAndHolidays: false, yearEnd: false });
    expect(s.dayOffRuleFor('nursery')).toEqual({ weekendAndHolidays: true, yearEnd: false });
    expect(AdviceSettings.defaults().dayOffRuleFor('nursery')).toEqual({ weekendAndHolidays: true, yearEnd: true });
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

  describe('リストごとの使い分け（Q-A29）', () => {
    const base = AdviceSettings.defaults().update({ audienceKeywords: ['さくら組', '幼児'] }, actor, now);

    it('既定ではどの語・資料もすべてのリストで使う', () => {
      expect(base.audienceFor('swim').words).toEqual(['さくら組', '幼児']);
      expect(base.isKeywordUsedFor('さくら', 'swim')).toBe(true);
      expect(base.usesSource('src-1', 'swim')).toBe(true);
    });

    it('語をリストごとにオフにでき、他のリストには影響しない（表記ゆれも同じ語）', () => {
      const s = base.withKeywordUsed('サクラ', 'swim', false, actor, now);
      expect(s.audienceFor('swim').words).toEqual(['幼児']);
      expect(s.audienceFor('nursery').words).toEqual(['さくら組', '幼児']);
      expect(s.isKeywordUsedFor('さくら組', 'swim')).toBe(false);
      expect(s.updatedBy).toBe(actor);
      expect(s.withKeywordUsed('さくら組', 'swim', true, actor, now).toSnapshot().keywordExclusions).toEqual([]);
    });

    it('そのリストで使う語が無ければ絞り込まない', () => {
      const s = base.withKeywordUsed('さくら組', 'swim', false, actor, now).withKeywordUsed('幼児', 'swim', false, actor, now);
      expect(s.audienceFor('swim').isEmpty).toBe(true);
      expect(s.audienceFor('swim').isTargetOf(['ばら組'])).toBe(true);
    });

    it('語を外すと、その語のオンオフも消える', () => {
      const s = base.withKeywordUsed('さくら組', 'swim', false, actor, now).update({ audienceKeywords: ['幼児'] }, actor, now);
      expect(s.toSnapshot().keywordExclusions).toEqual([]);
      expect(s.update({ audienceKeywords: ['幼児', 'さくら'] }, actor, now).isKeywordUsedFor('さくら', 'swim')).toBe(true);
    });

    it('登録していない語のオンオフは ValidationError', () => {
      expect(() => base.withKeywordUsed('ばら', 'swim', false, actor, now)).toThrow(ValidationError);
    });

    it('資料をリストごとにオフにでき、withoutSource で行を消す', () => {
      const s = base.withSourceUsed('src-1', 'swim', false, actor, now);
      expect(s.usesSource('src-1', 'swim')).toBe(false);
      expect(s.usesSource('src-1', 'nursery')).toBe(true);
      expect(s.usesSource('src-2', 'swim')).toBe(true);
      const cleaned = s.withoutSource('src-1', actor, now);
      expect(cleaned.usesSource('src-1', 'swim')).toBe(true);
      expect(cleaned.toSnapshot().sourceExclusions).toEqual([]);
      expect(base.withoutSource('src-1', actor, now)).toBe(base);
    });

    it('toSnapshot → restore で同じになる。空の行・同じキーの行はまとめる', () => {
      const s = base.withKeywordUsed('幼児', 'a', false, actor, now).withSourceUsed('src-1', 'a', false, actor, now);
      expect(AdviceSettings.restore(s.toSnapshot())).toEqual(s);
      const restored = AdviceSettings.restore({
        ...base.toSnapshot(),
        keywordExclusions: [
          { word: 'さくら組', checklistIds: ['a'] },
          { word: 'サクラ', checklistIds: ['b'] },
          { word: '未登録', checklistIds: ['a'] },
        ],
        sourceExclusions: [
          { sourceId: 'src-1', checklistIds: [] },
          { sourceId: 'src-2', checklistIds: ['a', 'a'] },
        ],
      }).toSnapshot();
      expect(restored.keywordExclusions).toEqual([{ word: 'さくら組', checklistIds: ['a', 'b'] }]);
      expect(restored.sourceExclusions).toEqual([{ sourceId: 'src-2', checklistIds: ['a'] }]);
    });

    it('形が不正・資料が多すぎるときは ValidationError', () => {
      const snap = base.toSnapshot();
      expect(() => AdviceSettings.restore({ ...snap, sourceExclusions: [{ sourceId: '', checklistIds: ['a'] }] })).toThrow(ValidationError);
      expect(() =>
        AdviceSettings.restore({ ...snap, keywordExclusions: [{ word: '幼児', checklistIds: 'a' as unknown as string[] }] }),
      ).toThrow(ValidationError);
      const many = Array.from({ length: 101 }, (_, i) => ({ sourceId: `s${i}`, checklistIds: ['a'] }));
      expect(() => AdviceSettings.restore({ ...snap, sourceExclusions: many })).toThrow(ValidationError);
    });
  });

  describe('誕生日（5.3b・Q-A46）', () => {
    it('既定は空', () => {
      expect(AdviceSettings.defaults().birthdays).toEqual([]);
      expect(AdviceSettings.defaults().toSnapshot().birthdays).toEqual([]);
    });

    it('足す・消すと操作者と日時を記録し、名前の空白を除く', () => {
      const s = AdviceSettings.defaults()
        .withBirthdayAdded({ name: ' さくらちゃん ', month: 6, day: 15 }, actor, now)
        .withBirthdayAdded({ name: 'たろうくん', month: 2, day: 29 }, actor, now);
      expect(s.birthdays).toEqual([
        { name: 'さくらちゃん', month: 6, day: 15 },
        { name: 'たろうくん', month: 2, day: 29 },
      ]);
      expect(s.updatedBy).toBe(actor);
      expect(s.updatedAt).toEqual(now);
      expect(s.withBirthdayRemoved({ name: 'さくらちゃん', month: 6, day: 15 }, actor, now).birthdays).toEqual([
        { name: 'たろうくん', month: 2, day: 29 },
      ]);
      // 中身が一致しなければ消さない（相手が先に消した・直したとき）
      expect(s.withBirthdayRemoved({ name: 'さくらちゃん', month: 6, day: 16 }, actor, now)).toBe(s);
    });

    it('不正な誕生日・11人目は ValidationError', () => {
      const s = AdviceSettings.defaults();
      expect(() => s.withBirthdayAdded({ name: '', month: 6, day: 15 }, actor, now)).toThrow(ValidationError);
      expect(() => s.withBirthdayAdded({ name: 'a', month: 4, day: 31 }, actor, now)).toThrow(ValidationError);
      const ten = Array.from({ length: 10 }, (_, i) => ({ name: `子${i}`, month: 1, day: 1 }));
      const full = s.update({ birthdays: ten }, actor, now);
      expect(() => full.withBirthdayAdded({ name: 'x', month: 1, day: 1 }, actor, now)).toThrow(ValidationError);
    });

    it('スナップショットで往復し、値の無い古い設定は空とみなす', () => {
      const s = AdviceSettings.defaults().withBirthdayAdded({ name: 'さくらちゃん', month: 6, day: 15 }, actor, now);
      expect(AdviceSettings.restore(s.toSnapshot()).birthdays).toEqual(s.birthdays);
      const old: Partial<ReturnType<AdviceSettings['toSnapshot']>> = s.toSnapshot();
      delete old.birthdays;
      expect(AdviceSettings.restore(old as ReturnType<AdviceSettings['toSnapshot']>).birthdays).toEqual([]);
    });
  });

  describe('この先1週間の情報に出す資料（Q-A41）', () => {
    it('既定はどの資料も出さない', () => {
      const s = AdviceSettings.defaults();
      expect(s.upcomingSourceIds).toEqual([]);
      expect(s.showsUpcoming('src-1')).toBe(false);
      expect(s.toSnapshot().upcomingSourceIds).toEqual([]);
    });

    it('資料ごとにオン・オフでき、操作者と日時を記録する', () => {
      const on = AdviceSettings.defaults().withUpcomingShown('src-1', true, actor, now);
      expect(on.showsUpcoming('src-1')).toBe(true);
      expect(on.showsUpcoming('src-2')).toBe(false);
      expect(on.updatedBy).toBe(actor);
      expect(on.updatedAt).toEqual(now);
      // 同じ値にしても重ならない
      expect(on.withUpcomingShown('src-1', true, actor, now).upcomingSourceIds).toEqual(['src-1']);
      const off = on.withUpcomingShown('src-2', true, actor, now).withUpcomingShown('src-1', false, actor, now);
      expect(off.upcomingSourceIds).toEqual(['src-2']);
      expect(off.withUpcomingShown('src-1', false, actor, now).upcomingSourceIds).toEqual(['src-2']);
    });

    it('スナップショットで往復し、値の無い古い設定は空とみなす', () => {
      const s = AdviceSettings.defaults().withUpcomingShown('src-1', true, actor, now);
      expect(AdviceSettings.restore(s.toSnapshot()).showsUpcoming('src-1')).toBe(true);
      const old: Partial<ReturnType<AdviceSettings['toSnapshot']>> = s.toSnapshot();
      delete old.upcomingSourceIds;
      expect(AdviceSettings.restore(old as ReturnType<AdviceSettings['toSnapshot']>).upcomingSourceIds).toEqual([]);
    });

    it('削除した資料は withoutSource で一覧からも消える', () => {
      const s = AdviceSettings.defaults()
        .withUpcomingShown('src-1', true, actor, now)
        .withUpcomingShown('src-2', true, actor, now);
      const cleaned = s.withoutSource('src-1', actor, now);
      expect(cleaned.upcomingSourceIds).toEqual(['src-2']);
      // 使わないリストの行と両方あっても両方消える
      const both = s.withSourceUsed('src-2', 'swim', false, actor, now).withoutSource('src-2', actor, now);
      expect(both.upcomingSourceIds).toEqual(['src-1']);
      expect(both.usesSource('src-2', 'swim')).toBe(true);
      // どちらにも無ければ同じインスタンス
      expect(cleaned.withoutSource('src-9', actor, now)).toBe(cleaned);
    });

    it('形が不正・資料が多すぎるときは ValidationError。空の ID や重複は捨てる', () => {
      const snap = AdviceSettings.defaults().toSnapshot();
      expect(() => AdviceSettings.restore({ ...snap, upcomingSourceIds: 'a' as unknown as string[] })).toThrow(ValidationError);
      const many = Array.from({ length: 101 }, (_, i) => `s${i}`);
      expect(() => AdviceSettings.restore({ ...snap, upcomingSourceIds: many })).toThrow(ValidationError);
      expect(AdviceSettings.restore({ ...snap, upcomingSourceIds: many.slice(0, 100) }).upcomingSourceIds).toHaveLength(100);
      expect(AdviceSettings.restore({ ...snap, upcomingSourceIds: ['a', '', 'a', 'b'] }).upcomingSourceIds).toEqual(['a', 'b']);
    });
  });
});
