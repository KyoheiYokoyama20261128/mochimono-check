import type { AdviceSettings, AdviceSettingsSnapshot } from '../../domain/advice/AdviceSettings';
import type { Clock } from '../../domain/shared/Clock';
import type { CurrentMemberProvider } from '../CurrentMemberProvider';
import type { AdviceSettingsRepository } from './AdviceSettingsRepository';

type Changes = Partial<
  Pick<
    AdviceSettingsSnapshot,
    'audienceKeywords' | 'adviceTarget' | 'adviceChecklistIds' | 'noDayOffChecklistIds' | 'useAi' | 'showParade' | 'showSky' | 'yearEndIsDayOff'
  >
>;

/** アドバイスの設定の読み書き（共有モードでは世帯で1つ。後勝ち） */
export class AdviceSettingsService {
  constructor(
    private readonly repository: AdviceSettingsRepository,
    private readonly clock: Clock,
    private readonly member: CurrentMemberProvider,
  ) {}

  load(): Promise<AdviceSettings> {
    return this.repository.load();
  }

  /** 最新を読んで変更を当てて保存する */
  async update(changes: Changes): Promise<AdviceSettings> {
    return this.apply((s) => s.update(changes, this.member.currentMemberId(), this.clock.now()));
  }

  async setAdviceEnabled(checklistId: string, enabled: boolean): Promise<AdviceSettings> {
    return this.apply((s) => s.withAdviceEnabled(checklistId, enabled, this.member.currentMemberId(), this.clock.now()));
  }

  async setWeekendDayOff(checklistId: string, dayOff: boolean): Promise<AdviceSettings> {
    return this.apply((s) => s.withWeekendDayOff(checklistId, dayOff, this.member.currentMemberId(), this.clock.now()));
  }

  /** 自分向けの語をこのリストで使う・使わない（Q-A29） */
  async setKeywordUsed(word: string, checklistId: string, used: boolean): Promise<AdviceSettings> {
    return this.apply((s) => s.withKeywordUsed(word, checklistId, used, this.member.currentMemberId(), this.clock.now()));
  }

  /** 資料をこのリストで使う・使わない（Q-A29） */
  async setSourceUsed(sourceId: string, checklistId: string, used: boolean): Promise<AdviceSettings> {
    return this.apply((s) => s.withSourceUsed(sourceId, checklistId, used, this.member.currentMemberId(), this.clock.now()));
  }

  /** 資料を「この先1週間の情報」に出す・出さない（Q-A41） */
  async setUpcomingShown(sourceId: string, shown: boolean): Promise<AdviceSettings> {
    return this.apply((s) => s.withUpcomingShown(sourceId, shown, this.member.currentMemberId(), this.clock.now()));
  }

  /** 削除した資料の設定（使わないリスト・この先1週間の情報）を消す（無ければ保存しない） */
  async forgetSource(sourceId: string): Promise<void> {
    const current = await this.repository.load();
    const next = current.withoutSource(sourceId, this.member.currentMemberId(), this.clock.now());
    if (next !== current) await this.repository.save(next);
  }

  subscribe(listener: () => void): () => void {
    return this.repository.subscribe(listener);
  }

  private async apply(change: (s: AdviceSettings) => AdviceSettings): Promise<AdviceSettings> {
    const next = change(await this.repository.load());
    await this.repository.save(next);
    return next;
  }
}
