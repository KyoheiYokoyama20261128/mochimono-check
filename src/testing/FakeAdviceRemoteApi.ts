import type {
  AdviceRemoteApi,
  AdviceSettingsPayload,
  DailyAdvicePayload,
  DailyAdviceRow,
} from '../infrastructure/supabase/AdviceRemoteApi';
import { RemoteCallError } from '../infrastructure/supabase/errors';
import type { RemoteChannelHandlers } from '../infrastructure/supabase/RemoteChangeNotifier';

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/**
 * テスト用の AdviceRemoteApi。メモリ上の行で save_daily_advice などの動き（design-advice.md 2.6）をまねる。
 * 同じインスタンスを2つのリポジトリに渡すと「夫婦の2台が同じサーバーを使う」状態になる
 */
export class FakeAdviceRemoteApi implements AdviceRemoteApi {
  readonly advices = new Map<string, DailyAdviceRow>();
  settings: Record<string, unknown> | null = null;
  /** 存在するリスト（無いリストへの保存は checklist_not_found） */
  readonly checklistIds = new Set<string>();
  offline = false;
  readonly channels: { kind: 'advice' | 'settings'; handlers: RemoteChannelHandlers }[] = [];
  private readonly checkChecklists: boolean;

  /** checkChecklists が false なら、リストの有無を確かめない（開発用の偽の共有モード） */
  constructor(options: { checkChecklists?: boolean } = {}) {
    this.checkChecklists = options.checkChecklists ?? true;
  }

  private key = (checklistId: string, date: string) => `${checklistId}|${date}`;
  private check(): void {
    if (this.offline) throw new RemoteCallError('network', null, 'Failed to fetch', 0);
  }
  private p0001(message: string): never {
    throw new RemoteCallError('server', 'P0001', message, 400);
  }

  async fetchAdvice(_: string, checklistId: string, date: string) {
    this.check();
    const row = this.advices.get(this.key(checklistId, date));
    return row ? clone(row) : null;
  }
  async fetchAdvicesByDate(_: string, date: string) {
    this.check();
    return [...this.advices.values()].filter((r) => r.date === date).map(clone);
  }
  async saveDailyAdvice(p: DailyAdvicePayload) {
    this.check();
    if (this.checkChecklists && !this.checklistIds.has(p.checklist_id)) this.p0001('checklist_not_found');
    const k = this.key(p.checklist_id, p.date);
    if (!this.advices.has(k)) this.advices.set(k, { ...clone(p), regeneration_count: 0 });
    return clone(this.advices.get(k));
  }
  async regenerateDailyAdvice(p: DailyAdvicePayload) {
    this.check();
    if (this.checkChecklists && !this.checklistIds.has(p.checklist_id)) this.p0001('checklist_not_found');
    const k = this.key(p.checklist_id, p.date);
    const old = this.advices.get(k);
    if (old && old.regeneration_count >= 3) this.p0001('regeneration_limit');
    this.advices.set(k, { ...clone(p), regeneration_count: old ? old.regeneration_count + 1 : 0 });
    return clone(this.advices.get(k));
  }
  async fetchSettings() {
    this.check();
    return this.settings ? clone(this.settings) : null;
  }
  async saveSettings(p: AdviceSettingsPayload) {
    this.check();
    this.settings = { ...clone(p), updated_by: 'member-1', updated_at: '2026-12-01T10:00:00.000+00:00' };
    return clone(this.settings);
  }
  subscribeAdvices(_: string, handlers: RemoteChannelHandlers) {
    return this.open('advice', handlers);
  }
  subscribeSettings(_: string, handlers: RemoteChannelHandlers) {
    return this.open('settings', handlers);
  }
  /** Realtime の通知をまねる */
  emit(kind: 'advice' | 'settings', status?: 'subscribed' | 'disconnected'): void {
    for (const c of this.channels.filter((x) => x.kind === kind)) {
      if (status) c.handlers.onStatus(status);
      else c.handlers.onChange();
    }
  }
  private open(kind: 'advice' | 'settings', handlers: RemoteChannelHandlers) {
    const entry = { kind, handlers };
    this.channels.push(entry);
    return () => {
      const i = this.channels.indexOf(entry);
      if (i >= 0) this.channels.splice(i, 1);
    };
  }
}
