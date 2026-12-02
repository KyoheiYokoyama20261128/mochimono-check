import type { AdviceSettings, AdviceSettingsSnapshot } from '../../domain/advice/AdviceSettings';
import type { Clock } from '../../domain/shared/Clock';
import type { CurrentMemberProvider } from '../CurrentMemberProvider';
import type { AdviceSettingsRepository } from './AdviceSettingsRepository';

type Changes = Partial<
  Pick<AdviceSettingsSnapshot, 'audienceKeywords' | 'adviceTarget' | 'adviceChecklistIds' | 'noDayOffChecklistIds' | 'useAi'>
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

  subscribe(listener: () => void): () => void {
    return this.repository.subscribe(listener);
  }

  private async apply(change: (s: AdviceSettings) => AdviceSettings): Promise<AdviceSettings> {
    const next = change(await this.repository.load());
    await this.repository.save(next);
    return next;
  }
}
