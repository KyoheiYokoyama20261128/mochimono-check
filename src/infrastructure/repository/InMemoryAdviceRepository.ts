import type { Advice } from '../../domain/advice/Advice';
import type { AdviceRepository } from '../../domain/advice/AdviceRepository';
import type { AdviceSettingsRepository } from '../../application/advice/AdviceSettingsRepository';
import { AdviceSettings } from '../../domain/advice/AdviceSettings';
import type { LocalDate } from '../../domain/shared/LocalDate';

/** テスト用: メモリに持つアドバイス */
export class InMemoryAdviceRepository implements AdviceRepository {
  readonly advices: Advice[] = [];
  private readonly listeners = new Set<() => void>();

  async find(checklistId: string, date: LocalDate): Promise<Advice | null> {
    return this.advices.find((a) => a.checklistId === checklistId && a.date.equals(date)) ?? null;
  }
  async findByDate(date: LocalDate): Promise<Advice[]> {
    return this.advices.filter((a) => a.date.equals(date));
  }
  async saveIfAbsent(advice: Advice): Promise<Advice> {
    const existing = await this.find(advice.checklistId, advice.date);
    if (existing) return existing;
    this.advices.push(advice);
    this.emit();
    return advice;
  }
  async replace(advice: Advice, limit: number): Promise<Advice> {
    const existing = await this.find(advice.checklistId, advice.date);
    const next = advice.asRegenerationOf(existing, limit);
    if (existing) this.advices.splice(this.advices.indexOf(existing), 1);
    this.advices.push(next);
    this.emit();
    return next;
  }
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  emit(): void {
    for (const l of [...this.listeners]) l();
  }
}

/** テスト用: メモリに持つアドバイスの設定 */
export class InMemoryAdviceSettingsRepository implements AdviceSettingsRepository {
  private readonly listeners = new Set<() => void>();
  constructor(public settings: AdviceSettings = AdviceSettings.defaults()) {}
  async load(): Promise<AdviceSettings> {
    return this.settings;
  }
  async save(settings: AdviceSettings): Promise<void> {
    this.settings = settings;
    for (const l of [...this.listeners]) l();
  }
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}
