import type { InfoEntryPayload, InfoRemoteApi, InfoSourcePayload } from '../infrastructure/supabase/InfoRemoteApi';
import { RemoteCallError } from '../infrastructure/supabase/errors';
import type { RemoteChannelHandlers } from '../infrastructure/supabase/RemoteChangeNotifier';

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

interface StoredSource extends InfoSourcePayload {
  created_by: string | null;
  updated_by: string | null;
  info_entries: (InfoEntryPayload & { position: number })[];
}

/**
 * テスト用の InfoRemoteApi。メモリ上の行で save_info_source などの動き（design-advice.md 2.6）をまねる。
 * 同じインスタンスを2つのリポジトリに渡すと「夫婦の2台が同じサーバーを使う」状態になる
 */
export class FakeInfoRemoteApi implements InfoRemoteApi {
  readonly sources = new Map<string, StoredSource>();
  offline = false;
  /** 呼び出した人（created_by / updated_by に入る） */
  memberId = 'member-1';
  readonly channels: { handlers: RemoteChannelHandlers; isKnown: (id: string) => boolean }[] = [];

  private check(): void {
    if (this.offline) throw new RemoteCallError('network', null, 'Failed to fetch', 0);
  }

  async fetchSources(): Promise<unknown[]> {
    this.check();
    return [...this.sources.values()].map(clone);
  }

  async saveSource(source: InfoSourcePayload, entries: InfoEntryPayload[]): Promise<void> {
    this.check();
    if (entries.length > 400) throw new RemoteCallError('server', 'P0001', 'too_many_rows', 400);
    const old = this.sources.get(source.id);
    this.sources.set(source.id, {
      ...clone(source),
      created_at: old?.created_at ?? source.created_at,
      created_by: old ? old.created_by : this.memberId,
      updated_by: this.memberId,
      info_entries: entries.map((e, position) => ({ ...clone(e), position })),
    });
  }

  async deleteSource(sourceId: string): Promise<void> {
    this.check();
    this.sources.delete(sourceId);
  }

  subscribeSources(_: string, handlers: RemoteChannelHandlers, isKnown: (id: string) => boolean): () => void {
    const entry = { handlers, isKnown };
    this.channels.push(entry);
    return () => {
      const i = this.channels.indexOf(entry);
      if (i >= 0) this.channels.splice(i, 1);
    };
  }

  /** Realtime の通知をまねる（deletedId を渡すと DELETE の通知。読み込み済みの資料のときだけ届く） */
  emit(options: { status?: 'subscribed' | 'disconnected'; deletedId?: string } = {}): void {
    for (const c of [...this.channels]) {
      if (options.status) c.handlers.onStatus(options.status);
      else if (options.deletedId !== undefined) {
        if (c.isKnown(options.deletedId)) c.handlers.onChange();
      } else c.handlers.onChange();
    }
  }
}
