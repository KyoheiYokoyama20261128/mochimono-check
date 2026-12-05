import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';

export type RealtimeClient = Pick<SupabaseClient, 'channel' | 'removeChannel'>;

/** postgres_changes の1つの登録 */
export interface PostgresChangeBinding {
  event: 'INSERT' | 'UPDATE' | 'DELETE' | '*';
  table: string;
  /** 例: household_id=eq.<id>（DELETE はフィルタできない） */
  filter?: string;
  /** new（INSERT/UPDATE）または old（DELETE）の行。中身は未検証 */
  onChange(row: Record<string, unknown>): void;
}

export type ChannelStatus = 'subscribed' | 'disconnected';

/** 購読ごとに topic に付ける通し番号 */
let channelSeq = 0;

/**
 * チャンネル topic に postgres_changes を登録して購読する（design.md 9.5）。
 * supabase-js は同じ topic のチャンネルがあるとそれを返し、購読済みのチャンネルに登録を足すと例外を投げる。
 * 同じ購読を2か所で使えるように（例: 所属の確認とメンバー一覧が両方 household_members を見る）、
 * 実際の topic には購読ごとの番号を付ける（`<topic>:<番号>`）。
 * 状態は SUBSCRIBED → 'subscribed'、CHANNEL_ERROR / TIMED_OUT / CLOSED → 'disconnected' として通知する
 * （supabase-js が自動で再接続し、つながり直すと再び 'subscribed'）。
 * 戻り値で購読を解除する。解除後の通知は呼ばない。
 */
export function subscribePostgresChanges(
  client: RealtimeClient,
  topic: string,
  bindings: readonly PostgresChangeBinding[],
  onStatus: (status: ChannelStatus) => void,
): () => void {
  let active = true;
  channelSeq += 1;
  let channel: RealtimeChannel = client.channel(`${topic}:${channelSeq}`);
  for (const b of bindings) {
    channel = channel.on(
      'postgres_changes',
      { event: b.event, schema: 'public', table: b.table, ...(b.filter !== undefined ? { filter: b.filter } : {}) },
      (payload: { new?: unknown; old?: unknown; eventType?: string }) => {
        if (!active) return;
        const row = payload.eventType === 'DELETE' ? payload.old : payload.new;
        if (typeof row === 'object' && row !== null) b.onChange(row as Record<string, unknown>);
      },
    );
  }
  channel.subscribe((status) => {
    if (!active) return;
    if (status === 'SUBSCRIBED') onStatus('subscribed');
    else onStatus('disconnected');
  });
  return () => {
    if (!active) return;
    active = false;
    void client.removeChannel(channel).catch(() => {});
  };
}

/** 行の文字列の列（無ければ null） */
export function rowString(row: Record<string, unknown>, key: string): string | null {
  const v = row[key];
  return typeof v === 'string' && v !== '' ? v : null;
}
