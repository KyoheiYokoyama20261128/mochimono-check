import type { StampRemoteApi, StampRow } from '../infrastructure/supabase/StampRemoteApi';
import { RemoteCallError } from '../infrastructure/supabase/errors';
import type { RemoteChannelHandlers } from '../infrastructure/supabase/RemoteChangeNotifier';

/**
 * テスト用の StampRemoteApi。メモリ上の行で add_stamp（無ければ入れる・あれば何もしない）をまねる（design.md 5.15）。
 * 同じインスタンスを2つのリポジトリに渡すと「夫婦の2台が同じサーバーを使う」状態になる
 */
export class FakeStampRemoteApi implements StampRemoteApi {
  readonly rows = new Map<string, StampRow>();
  offline = false;
  /** add_stamp が入れる stamped_at */
  stampedAt = '2026-12-10T11:00:00.000+00:00';
  readonly channels: RemoteChannelHandlers[] = [];

  private check(): void {
    if (this.offline) throw new RemoteCallError('network', null, 'Failed to fetch', 0);
  }

  async fetchStamps(): Promise<unknown[]> {
    this.check();
    return [...this.rows.values()].sort((a, b) => a.day.localeCompare(b.day)).map((r) => ({ ...r }));
  }

  async addStamp(day: string): Promise<unknown> {
    this.check();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new RemoteCallError('server', 'P0001', 'invalid_payload', 400);
    if (!this.rows.has(day)) {
      this.rows.set(day, { day, stamped_at: this.stampedAt });
      for (const c of [...this.channels]) c.onChange();
    }
    return { ...this.rows.get(day) };
  }

  subscribeStamps(_: string, handlers: RemoteChannelHandlers): () => void {
    this.channels.push(handlers);
    return () => {
      const i = this.channels.indexOf(handlers);
      if (i >= 0) this.channels.splice(i, 1);
    };
  }
}
