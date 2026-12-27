import type { AdviceSettings, AdviceSettingsSnapshot } from '../../domain/advice/AdviceSettings';
import type { Birthday } from '../../domain/advice/birthdays';
import type { NotificationChanges, NotifyBreak, NotifyDays } from '../../domain/notification/NotificationSettings';
import type { Clock } from '../../domain/shared/Clock';
import type { CurrentMemberProvider } from '../CurrentMemberProvider';
import { SerialExecutor } from '../SerialExecutor';
import type { AdviceSettingsRepository } from './AdviceSettingsRepository';

type Changes = Partial<
  Pick<
    AdviceSettingsSnapshot,
    'audienceKeywords' | 'adviceTarget' | 'adviceChecklistIds' | 'noDayOffChecklistIds' | 'useAi' | 'showParade' | 'showSky' | 'yearEndIsDayOff' | 'kidsMode'
  >
>;

/**
 * アドバイスの設定の読み書き（共有モードでは世帯で1つ。後勝ち）。
 * 変更は受け付けた順に1つずつ「最新を読む → 変える → 保存」する（続けて押したとき、前の変更を古い設定で上書きしないように）
 */
export class AdviceSettingsService {
  constructor(
    private readonly repository: AdviceSettingsRepository,
    private readonly clock: Clock,
    private readonly member: CurrentMemberProvider,
    /** BackupService と同じインスタンスを渡す（保存の途中で書き出し・復元をしないように。design.md 5.21） */
    private readonly serial: SerialExecutor = new SerialExecutor(),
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

  /** このリストで時間割を使う・使わない（世帯で共通。design.md 5.18） */
  async setTimetable(checklistId: string, on: boolean): Promise<AdviceSettings> {
    return this.apply((s) => s.withTimetable(checklistId, on, this.member.currentMemberId(), this.clock.now()));
  }

  /** このリストで、対象日に使わない持ち物をたたむ・たたまない（世帯で共通。design.md 5.18） */
  async setUnusedFolded(checklistId: string, on: boolean): Promise<AdviceSettings> {
    return this.apply((s) => s.withUnusedFolded(checklistId, on, this.member.currentMemberId(), this.clock.now()));
  }

  /** このリストを通知する・しない（世帯で共通。design.md 5.17） */
  async setNotificationList(checklistId: string, on: boolean): Promise<AdviceSettings> {
    return this.apply((s) => s.withNotificationList(checklistId, on, this.member.currentMemberId(), this.clock.now()));
  }

  /** 通知するリストの「準備がまだ」を送る日を変える（世帯で共通。design.md 5.17・Q29） */
  async setNotificationDays(checklistId: string, days: NotifyDays): Promise<AdviceSettings> {
    return this.apply((s) => s.withNotificationDays(checklistId, days, this.member.currentMemberId(), this.clock.now()));
  }

  /** 通知するリストのお休みの期間を足す（世帯で共通。design.md 5.17・Q34） */
  async addNotificationBreak(checklistId: string, added: NotifyBreak): Promise<AdviceSettings> {
    return this.apply((s) => s.withNotificationBreakAdded(checklistId, added, this.member.currentMemberId(), this.clock.now()));
  }

  /** 通知するリストのお休みの期間を消す */
  async removeNotificationBreak(checklistId: string, removed: NotifyBreak): Promise<AdviceSettings> {
    return this.apply((s) => s.withNotificationBreakRemoved(checklistId, removed, this.member.currentMemberId(), this.clock.now()));
  }

  /** 通知の種類・「準備がまだ」の時刻を変える（世帯で共通。design.md 5.17） */
  async updateNotification(changes: NotificationChanges): Promise<AdviceSettings> {
    return this.apply((s) => s.withNotification(changes, this.member.currentMemberId(), this.clock.now()));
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

  /** 誕生日を足す（5.3b・Q-A46。10人まで） */
  async addBirthday(birthday: Birthday): Promise<AdviceSettings> {
    return this.apply((s) => s.withBirthdayAdded(birthday, this.member.currentMemberId(), this.clock.now()));
  }

  /** 誕生日を消す（名前・月・日が同じものを1件。無ければ保存しない） */
  async removeBirthday(birthday: Birthday): Promise<void> {
    return this.serial.run(async () => {
      const current = await this.repository.load();
      const next = current.withBirthdayRemoved(birthday, this.member.currentMemberId(), this.clock.now());
      if (next !== current) await this.repository.save(next);
    });
  }

  /** 削除した資料の設定（使わないリスト・この先1週間の情報）を消す（無ければ保存しない） */
  async forgetSource(sourceId: string): Promise<void> {
    return this.serial.run(async () => {
      const current = await this.repository.load();
      const next = current.withoutSource(sourceId, this.member.currentMemberId(), this.clock.now());
      if (next !== current) await this.repository.save(next);
    });
  }

  subscribe(listener: () => void): () => void {
    return this.repository.subscribe(listener);
  }

  private apply(change: (s: AdviceSettings) => AdviceSettings): Promise<AdviceSettings> {
    return this.serial.run(async () => {
      const next = change(await this.repository.load());
      await this.repository.save(next);
      return next;
    });
  }
}
