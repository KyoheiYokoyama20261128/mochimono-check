import { ValidationError } from '../checklist/errors';
import type { MemberId } from '../household/Member';
import { AudienceKeywords } from '../info/AudienceKeywords';
import {
  NotificationSettings,
  type NotificationChanges,
  type NotificationSettingsSnapshot,
  type NotifyBreak,
  type NotifyDays,
} from '../notification/NotificationSettings';
import { LocalDate } from '../shared/LocalDate';
import { normalizeBirthdays, type Birthday } from './birthdays';
import type { DayOffRule } from './targetDate';

export type AdviceTarget = 'all' | 'selected';

/** リスト ID の一覧の上限 */
export const ADVICE_CHECKLIST_IDS_MAX = 50;
/** 資料ごとの「使わないリスト」の行の上限 */
export const SOURCE_EXCLUSIONS_MAX = 100;
/** 「この先1週間の情報」に出す資料の上限（Q-A41） */
export const UPCOMING_SOURCES_MAX = 100;

/** 自分向けの語を使わないリスト（Q-A29） */
export interface KeywordExclusion {
  word: string;
  checklistIds: string[];
}

/** 資料を使わないリスト（Q-A29） */
export interface SourceExclusion {
  sourceId: string;
  checklistIds: string[];
}

export interface AdviceSettingsSnapshot {
  audienceKeywords: string[];
  adviceTarget: AdviceTarget;
  adviceChecklistIds: string[];
  noDayOffChecklistIds: string[];
  keywordExclusions: KeywordExclusion[];
  sourceExclusions: SourceExclusion[];
  useAi: boolean;
  /** 準備OKのシートに電車パレードを出すか（世帯で共有。既定はオン。Q-A37） */
  showParade: boolean;
  /** 準備OKのシートに空模様を出すか（世帯で共有。既定はオン。Q-A37） */
  showSky: boolean;
  /** 年末年始（12/29〜1/3）もお休みの日とみなすか（世帯で共有。既定はオン。Q-A39） */
  yearEndIsDayOff: boolean;
  /** 「この先1週間の情報」に出す資料（世帯で共有。既定は空＝どれも出さない。Q-A41） */
  upcomingSourceIds: string[];
  /** 誕生日（世帯で共有。既定は空。5.3b・Q-A46） */
  birthdays: Birthday[];
  /** 子どもモードを使うか（世帯で共有。既定はオフ。design.md 5.14・Q25）。子どもモードで表示するかは端末ごと */
  kidsMode: boolean;
  /** 通知の設定（世帯で共有。既定はどのリストも通知しない。design.md 5.17・Q28）。値の無い古い設定は既定 */
  notification: NotificationSettingsSnapshot;
  /** 時間割を使うリスト（世帯で共有。既定は空＝どのリストも使わない。design.md 5.18・Q33） */
  timetableChecklistIds: string[];
  /** 対象日に使わない持ち物をたたむリスト（世帯で共有。既定は空。design.md 5.18・Q33） */
  foldUnusedChecklistIds: string[];
  updatedBy: MemberId | null;
  updatedAt: Date | null;
}

function ids(list: readonly string[], field: string): readonly string[] {
  const unique = [...new Set(list.filter((x) => typeof x === 'string' && x.length > 0))];
  if (unique.length > ADVICE_CHECKLIST_IDS_MAX) throw new ValidationError('リストが多すぎます', field);
  return Object.freeze(unique);
}

/** 「この先1週間の情報」に出す資料。値の無い古い設定は空（どれも出さない） */
function upcomingSourcesOf(list: readonly string[] | undefined): readonly string[] {
  if (list === undefined || list === null) return Object.freeze([]);
  if (!Array.isArray(list)) throw new ValidationError('この先1週間の情報に出す資料の指定が不正です', 'upcomingSourceIds');
  const unique = [...new Set(list.filter((x) => typeof x === 'string' && x.length > 0))];
  if (unique.length > UPCOMING_SOURCES_MAX) throw new ValidationError('資料が多すぎます', 'upcomingSourceIds');
  return Object.freeze(unique);
}

type ExclusionMap = ReadonlyMap<string, readonly string[]>;

/** 語ごとの「使わないリスト」。登録した語に無い語・空の行は捨て、同じ語の行はまとめる */
function keywordExclusionsOf(list: readonly KeywordExclusion[], audience: AudienceKeywords): ExclusionMap {
  const map = new Map<string, readonly string[]>();
  for (const x of list) {
    if (typeof x !== 'object' || x === null || typeof x.word !== 'string' || !Array.isArray(x.checklistIds)) {
      throw new ValidationError('語ごとのリストの指定が不正です', 'keywordExclusions');
    }
    const word = audience.find(x.word);
    if (word === null) continue;
    const merged = ids([...(map.get(word) ?? []), ...x.checklistIds], 'keywordExclusions');
    if (merged.length > 0) map.set(word, merged);
  }
  return map;
}

/** 資料ごとの「使わないリスト」。空の行は捨て、同じ資料の行はまとめる */
function sourceExclusionsOf(list: readonly SourceExclusion[]): ExclusionMap {
  const map = new Map<string, readonly string[]>();
  for (const x of list) {
    if (typeof x !== 'object' || x === null || typeof x.sourceId !== 'string' || x.sourceId.length === 0 || !Array.isArray(x.checklistIds)) {
      throw new ValidationError('資料ごとのリストの指定が不正です', 'sourceExclusions');
    }
    const merged = ids([...(map.get(x.sourceId) ?? []), ...x.checklistIds], 'sourceExclusions');
    if (merged.length > 0) map.set(x.sourceId, merged);
    else map.delete(x.sourceId);
  }
  if (map.size > SOURCE_EXCLUSIONS_MAX) throw new ValidationError('資料が多すぎます', 'sourceExclusions');
  return map;
}

/** key の「使わないリスト」に checklistId を足す・外す */
function toggled(map: ExclusionMap, key: string, checklistId: string, use: boolean): Map<string, readonly string[]> {
  const next = new Map(map);
  const rest = (map.get(key) ?? []).filter((x) => x !== checklistId);
  const value = use ? rest : [...rest, checklistId];
  if (value.length > 0) next.set(key, value);
  else next.delete(key);
  return next;
}

/**
 * アドバイスの設定（値オブジェクト。design-advice.md 1.1・2.3）。
 * 共有モードでは世帯で1つ、ローカルモードは端末ごと
 */
export class AdviceSettings {
  private constructor(
    readonly audience: AudienceKeywords,
    readonly adviceTarget: AdviceTarget,
    readonly adviceChecklistIds: readonly string[],
    readonly noDayOffChecklistIds: readonly string[],
    private readonly keywordExclusionMap: ExclusionMap,
    private readonly sourceExclusionMap: ExclusionMap,
    readonly useAi: boolean,
    readonly showParade: boolean,
    readonly showSky: boolean,
    readonly yearEndIsDayOff: boolean,
    readonly upcomingSourceIds: readonly string[],
    readonly birthdays: readonly Birthday[],
    readonly kidsMode: boolean,
    readonly notification: NotificationSettings,
    readonly timetableChecklistIds: readonly string[],
    readonly foldUnusedChecklistIds: readonly string[],
    readonly updatedBy: MemberId | null,
    private readonly updatedAtMs: number | null,
  ) {
    Object.freeze(this);
  }

  /**
   * 何も保存されていないときの設定（すべてのリストで出す・語なし・AI を使う・電車パレードと空模様を出す・
   * 年末年始はお休み・この先1週間の情報にはどの資料も出さない・子どもモードは使わない・どのリストも通知しない・
   * 時間割も、使わない持ち物をたたむのも使わない）
   */
  static defaults(): AdviceSettings {
    return new AdviceSettings(
      AudienceKeywords.empty(), 'all', [], [], new Map(), new Map(), true, true, true, true, Object.freeze([]), Object.freeze([]), false,
      NotificationSettings.defaults(), Object.freeze([]), Object.freeze([]), null, null,
    );
  }

  static restore(s: AdviceSettingsSnapshot): AdviceSettings {
    if (s.adviceTarget !== 'all' && s.adviceTarget !== 'selected') {
      throw new ValidationError('アドバイスを出すリストの指定が不正です', 'adviceTarget');
    }
    if (!Array.isArray(s.keywordExclusions) || !Array.isArray(s.sourceExclusions)) {
      throw new ValidationError('リストごとの指定が不正です', 'exclusions');
    }
    const audience = AudienceKeywords.of(s.audienceKeywords);
    return new AdviceSettings(
      audience,
      s.adviceTarget,
      ids(s.adviceChecklistIds, 'adviceChecklistIds'),
      ids(s.noDayOffChecklistIds, 'noDayOffChecklistIds'),
      keywordExclusionsOf(s.keywordExclusions, audience),
      sourceExclusionsOf(s.sourceExclusions),
      s.useAi === true,
      // 足す前に保存した設定（値が無い）は出す
      s.showParade !== false,
      s.showSky !== false,
      s.yearEndIsDayOff !== false,
      upcomingSourcesOf(s.upcomingSourceIds),
      normalizeBirthdays(s.birthdays),
      // 足す前に保存した設定（値が無い）は使わない
      s.kidsMode === true,
      // 足す前に保存した設定（値が無い）は既定（どのリストも通知しない）
      NotificationSettings.restore(s.notification),
      // 足す前に保存した設定（値が無い）はどのリストも使わない
      ids(s.timetableChecklistIds ?? [], 'timetableChecklistIds'),
      ids(s.foldUnusedChecklistIds ?? [], 'foldUnusedChecklistIds'),
      s.updatedBy,
      s.updatedAt ? s.updatedAt.getTime() : null,
    );
  }

  get updatedAt(): Date | null {
    return this.updatedAtMs === null ? null : new Date(this.updatedAtMs);
  }

  /** このリストでアドバイス（とパレード）を出すか */
  isAdviceEnabledFor(checklistId: string): boolean {
    return this.adviceTarget === 'all' || this.adviceChecklistIds.includes(checklistId);
  }

  /**
   * 準備OKのシートに電車パレードを出すか。お祝いの日（誕生日・スタンプが10個目・20個目…の日）は、
   * 表示しない設定でも「おめでとう」の旗を引いて走らせる（design-advice.md 5.3b・Q-A52）
   */
  showsParade(celebrating: boolean): boolean {
    return this.showParade || celebrating;
  }

  /** このリストで「土日祝日で情報なし」をお休みの日とみなすか（既定はオン） */
  treatsWeekendAsDayOff(checklistId: string): boolean {
    return !this.noDayOffChecklistIds.includes(checklistId);
  }

  /** このリストのお休みの日の決め方（土日祝日はリストごと、年末年始は世帯で共通） */
  dayOffRuleFor(checklistId: string): DayOffRule {
    return { weekendAndHolidays: this.treatsWeekendAsDayOff(checklistId), yearEnd: this.yearEndIsDayOff };
  }

  /** このリストで時間割を使うか（既定はオフ。design.md 5.18） */
  usesTimetable(checklistId: string): boolean {
    return this.timetableChecklistIds.includes(checklistId);
  }

  /** このリストで、対象日に使わない持ち物をたたむか（既定はオフ。design.md 5.18） */
  foldsUnused(checklistId: string): boolean {
    return this.foldUnusedChecklistIds.includes(checklistId);
  }

  /** このリストで使う自分向けの語（語ごとの「使わないリスト」を除く。1つも無ければ絞り込まない） */
  audienceFor(checklistId: string): AudienceKeywords {
    return this.audience.only((w) => this.isKeywordUsedFor(w, checklistId));
  }

  /** この語をこのリストで使うか（既定は使う） */
  isKeywordUsedFor(word: string, checklistId: string): boolean {
    const w = this.audience.find(word);
    return w === null || !(this.keywordExclusionMap.get(w) ?? []).includes(checklistId);
  }

  /** この資料をこのリストで使うか（既定は使う） */
  usesSource(sourceId: string, checklistId: string): boolean {
    return !(this.sourceExclusionMap.get(sourceId) ?? []).includes(checklistId);
  }

  /** この資料の日付のある項目を「この先1週間の情報」に出すか（既定は出さない。Q-A41） */
  showsUpcoming(sourceId: string): boolean {
    return this.upcomingSourceIds.includes(sourceId);
  }

  /** 変更した新しい設定。操作者と日時を記録する */
  update(
    changes: Partial<
      Pick<
        AdviceSettingsSnapshot,
        | 'audienceKeywords'
        | 'adviceTarget'
        | 'adviceChecklistIds'
        | 'noDayOffChecklistIds'
        | 'keywordExclusions'
        | 'sourceExclusions'
        | 'useAi'
        | 'showParade'
        | 'showSky'
        | 'yearEndIsDayOff'
        | 'upcomingSourceIds'
        | 'birthdays'
        | 'kidsMode'
        | 'notification'
        | 'timetableChecklistIds'
        | 'foldUnusedChecklistIds'
      >
    >,
    actor: MemberId | null,
    now: Date,
  ): AdviceSettings {
    const s = this.toSnapshot();
    return AdviceSettings.restore({ ...s, ...changes, updatedBy: actor, updatedAt: now });
  }

  /** 通知の設定を変える（design.md 5.17） */
  withNotification(changes: NotificationChanges, actor: MemberId | null, now: Date): AdviceSettings {
    return this.update({ notification: this.notification.with(changes).toSnapshot() }, actor, now);
  }

  /** リストを通知する・しない（design.md 5.17） */
  withNotificationList(checklistId: string, on: boolean, actor: MemberId | null, now: Date): AdviceSettings {
    return this.update({ notification: this.notification.withList(checklistId, on).toSnapshot() }, actor, now);
  }

  /** 通知するリストの「準備がまだ」を送る日を変える（design.md 5.17・Q29） */
  withNotificationDays(checklistId: string, days: NotifyDays, actor: MemberId | null, now: Date): AdviceSettings {
    return this.update({ notification: this.notification.withDays(checklistId, days).toSnapshot() }, actor, now);
  }

  /** 通知するリストのお休みの期間を足す（design.md 5.17・Q34）。今日（now）より前に終わった期間は消す */
  withNotificationBreakAdded(checklistId: string, added: NotifyBreak, actor: MemberId | null, now: Date): AdviceSettings {
    const next = this.notification.withBreakAdded(checklistId, added, LocalDate.fromDate(now));
    return this.update({ notification: next.toSnapshot() }, actor, now);
  }

  /** 通知するリストのお休みの期間を消す（Q34） */
  withNotificationBreakRemoved(checklistId: string, removed: NotifyBreak, actor: MemberId | null, now: Date): AdviceSettings {
    return this.update({ notification: this.notification.withBreakRemoved(checklistId, removed).toSnapshot() }, actor, now);
  }

  /** リストの「アドバイスを出す」を切り替える（adviceTarget が 'selected' のときに使う） */
  withAdviceEnabled(checklistId: string, enabled: boolean, actor: MemberId | null, now: Date): AdviceSettings {
    const rest = this.adviceChecklistIds.filter((x) => x !== checklistId);
    return this.update({ adviceChecklistIds: enabled ? [...rest, checklistId] : rest }, actor, now);
  }

  /** リストの「土日祝日はお休みの日とみなす」を切り替える */
  withWeekendDayOff(checklistId: string, dayOff: boolean, actor: MemberId | null, now: Date): AdviceSettings {
    const rest = this.noDayOffChecklistIds.filter((x) => x !== checklistId);
    return this.update({ noDayOffChecklistIds: dayOff ? rest : [...rest, checklistId] }, actor, now);
  }

  /** リストの「時間割を使う」を切り替える（design.md 5.18） */
  withTimetable(checklistId: string, on: boolean, actor: MemberId | null, now: Date): AdviceSettings {
    const rest = this.timetableChecklistIds.filter((x) => x !== checklistId);
    return this.update({ timetableChecklistIds: on ? [...rest, checklistId] : rest }, actor, now);
  }

  /** リストの「使わない持ち物をたたむ」を切り替える（design.md 5.18） */
  withUnusedFolded(checklistId: string, on: boolean, actor: MemberId | null, now: Date): AdviceSettings {
    const rest = this.foldUnusedChecklistIds.filter((x) => x !== checklistId);
    return this.update({ foldUnusedChecklistIds: on ? [...rest, checklistId] : rest }, actor, now);
  }

  /** 語をこのリストで使う・使わない */
  withKeywordUsed(word: string, checklistId: string, used: boolean, actor: MemberId | null, now: Date): AdviceSettings {
    const w = this.audience.find(word);
    if (w === null) throw new ValidationError('登録していない語です', 'keywordExclusions');
    const map = toggled(this.keywordExclusionMap, w, checklistId, used);
    return this.update({ keywordExclusions: [...map].map(([k, v]) => ({ word: k, checklistIds: [...v] })) }, actor, now);
  }

  /** 資料をこのリストで使う・使わない */
  withSourceUsed(sourceId: string, checklistId: string, used: boolean, actor: MemberId | null, now: Date): AdviceSettings {
    const map = toggled(this.sourceExclusionMap, sourceId, checklistId, used);
    return this.update({ sourceExclusions: [...map].map(([k, v]) => ({ sourceId: k, checklistIds: [...v] })) }, actor, now);
  }

  /** 資料を「この先1週間の情報」に出す・出さない（Q-A41） */
  withUpcomingShown(sourceId: string, shown: boolean, actor: MemberId | null, now: Date): AdviceSettings {
    const rest = this.upcomingSourceIds.filter((x) => x !== sourceId);
    return this.update({ upcomingSourceIds: shown ? [...rest, sourceId] : rest }, actor, now);
  }

  /** 誕生日を末尾に足す（BIRTHDAYS_MAX 人まで。5.3b） */
  withBirthdayAdded(birthday: Birthday, actor: MemberId | null, now: Date): AdviceSettings {
    return this.update({ birthdays: [...this.birthdays, birthday] }, actor, now);
  }

  /**
   * 名前・月・日が同じ誕生日を1件消す（無ければ同じインスタンス）。順番ではなく中身で選ぶので、
   * 消す前に相手が並びを変えても、別の人を消さない
   */
  withBirthdayRemoved(birthday: Birthday, actor: MemberId | null, now: Date): AdviceSettings {
    const index = this.birthdays.findIndex((b) => b.name === birthday.name && b.month === birthday.month && b.day === birthday.day);
    if (index < 0) return this;
    return this.update({ birthdays: this.birthdays.filter((_, i) => i !== index) }, actor, now);
  }

  /** 削除した資料の行（使わないリスト・この先1週間の情報）を消す（どちらにも無ければ同じインスタンス） */
  withoutSource(sourceId: string, actor: MemberId | null, now: Date): AdviceSettings {
    const excluded = this.sourceExclusionMap.has(sourceId);
    const upcoming = this.showsUpcoming(sourceId);
    if (!excluded && !upcoming) return this;
    const map = new Map(this.sourceExclusionMap);
    map.delete(sourceId);
    return this.update(
      {
        sourceExclusions: [...map].map(([k, v]) => ({ sourceId: k, checklistIds: [...v] })),
        upcomingSourceIds: this.upcomingSourceIds.filter((x) => x !== sourceId),
      },
      actor,
      now,
    );
  }

  toSnapshot(): AdviceSettingsSnapshot {
    return {
      audienceKeywords: [...this.audience.words],
      adviceTarget: this.adviceTarget,
      adviceChecklistIds: [...this.adviceChecklistIds],
      noDayOffChecklistIds: [...this.noDayOffChecklistIds],
      keywordExclusions: [...this.keywordExclusionMap].map(([word, v]) => ({ word, checklistIds: [...v] })),
      sourceExclusions: [...this.sourceExclusionMap].map(([sourceId, v]) => ({ sourceId, checklistIds: [...v] })),
      useAi: this.useAi,
      showParade: this.showParade,
      showSky: this.showSky,
      yearEndIsDayOff: this.yearEndIsDayOff,
      upcomingSourceIds: [...this.upcomingSourceIds],
      birthdays: this.birthdays.map((b) => ({ ...b })),
      kidsMode: this.kidsMode,
      notification: this.notification.toSnapshot(),
      timetableChecklistIds: [...this.timetableChecklistIds],
      foldUnusedChecklistIds: [...this.foldUnusedChecklistIds],
      updatedBy: this.updatedBy,
      updatedAt: this.updatedAt,
    };
  }
}
