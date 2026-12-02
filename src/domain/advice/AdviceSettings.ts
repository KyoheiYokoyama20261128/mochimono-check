import { ValidationError } from '../checklist/errors';
import type { MemberId } from '../household/Member';
import { AudienceKeywords } from '../info/AudienceKeywords';

export type AdviceTarget = 'all' | 'selected';

/** リスト ID の一覧の上限 */
export const ADVICE_CHECKLIST_IDS_MAX = 50;

export interface AdviceSettingsSnapshot {
  audienceKeywords: string[];
  adviceTarget: AdviceTarget;
  adviceChecklistIds: string[];
  noDayOffChecklistIds: string[];
  useAi: boolean;
  updatedBy: MemberId | null;
  updatedAt: Date | null;
}

function ids(list: readonly string[], field: string): readonly string[] {
  const unique = [...new Set(list.filter((x) => typeof x === 'string' && x.length > 0))];
  if (unique.length > ADVICE_CHECKLIST_IDS_MAX) throw new ValidationError('リストが多すぎます', field);
  return Object.freeze(unique);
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
    readonly useAi: boolean,
    readonly updatedBy: MemberId | null,
    private readonly updatedAtMs: number | null,
  ) {
    Object.freeze(this);
  }

  /** 何も保存されていないときの設定（すべてのリストで出す・語なし・AI を使う） */
  static defaults(): AdviceSettings {
    return new AdviceSettings(AudienceKeywords.empty(), 'all', [], [], true, null, null);
  }

  static restore(s: AdviceSettingsSnapshot): AdviceSettings {
    if (s.adviceTarget !== 'all' && s.adviceTarget !== 'selected') {
      throw new ValidationError('アドバイスを出すリストの指定が不正です', 'adviceTarget');
    }
    return new AdviceSettings(
      AudienceKeywords.of(s.audienceKeywords),
      s.adviceTarget,
      ids(s.adviceChecklistIds, 'adviceChecklistIds'),
      ids(s.noDayOffChecklistIds, 'noDayOffChecklistIds'),
      s.useAi === true,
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

  /** このリストで「土日で情報なし」をお休みの日とみなすか（既定はオン） */
  treatsWeekendAsDayOff(checklistId: string): boolean {
    return !this.noDayOffChecklistIds.includes(checklistId);
  }

  /** 変更した新しい設定。操作者と日時を記録する */
  update(
    changes: Partial<Pick<AdviceSettingsSnapshot, 'audienceKeywords' | 'adviceTarget' | 'adviceChecklistIds' | 'noDayOffChecklistIds' | 'useAi'>>,
    actor: MemberId | null,
    now: Date,
  ): AdviceSettings {
    const s = this.toSnapshot();
    return AdviceSettings.restore({ ...s, ...changes, updatedBy: actor, updatedAt: now });
  }

  /** リストの「アドバイスを出す」を切り替える（adviceTarget が 'selected' のときに使う） */
  withAdviceEnabled(checklistId: string, enabled: boolean, actor: MemberId | null, now: Date): AdviceSettings {
    const rest = this.adviceChecklistIds.filter((x) => x !== checklistId);
    return this.update({ adviceChecklistIds: enabled ? [...rest, checklistId] : rest }, actor, now);
  }

  /** リストの「土日はお休みの日とみなす」を切り替える */
  withWeekendDayOff(checklistId: string, dayOff: boolean, actor: MemberId | null, now: Date): AdviceSettings {
    const rest = this.noDayOffChecklistIds.filter((x) => x !== checklistId);
    return this.update({ noDayOffChecklistIds: dayOff ? rest : [...rest, checklistId] }, actor, now);
  }

  toSnapshot(): AdviceSettingsSnapshot {
    return {
      audienceKeywords: [...this.audience.words],
      adviceTarget: this.adviceTarget,
      adviceChecklistIds: [...this.adviceChecklistIds],
      noDayOffChecklistIds: [...this.noDayOffChecklistIds],
      useAi: this.useAi,
      updatedBy: this.updatedBy,
      updatedAt: this.updatedAt,
    };
  }
}
