import type { SupabaseClient } from '@supabase/supabase-js';
import type { PushSubscriptionInfo, PushSubscriptionRegistry } from '../../application/push/PushService';
import { toAppError } from './errors';
import { request as call } from './request';

/**
 * 端末の購読の保存（push_subscriptions。書き込みは RPC だけ。design.md 5.17）。
 * supabase-js を呼ぶだけの薄い層（ほかの RemoteApi と同じく単体テストはしない）
 */
export class SupabasePushSubscriptionRegistry implements PushSubscriptionRegistry {
  constructor(private readonly client: SupabaseClient) {}

  async save(s: PushSubscriptionInfo): Promise<void> {
    try {
      await call(() => this.client.rpc('save_push_subscription', { p_endpoint: s.endpoint, p_p256dh: s.p256dh, p_auth: s.auth }));
    } catch (e) {
      throw toAppError(e, 'write');
    }
  }

  async remove(endpoint: string): Promise<void> {
    try {
      await call(() => this.client.rpc('delete_push_subscription', { p_endpoint: endpoint }));
    } catch (e) {
      throw toAppError(e, 'write');
    }
  }
}
