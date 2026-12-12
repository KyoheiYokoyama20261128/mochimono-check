import type { LocalDate } from '../../src/domain/shared/LocalDate';
import { INFO_ENTRY_COLUMNS, INFO_SOURCE_COLUMNS_WITHOUT_ENTRIES } from '../../src/infrastructure/supabase/infoRows';
import { CHECKLIST_WITH_ITEMS_SELECT } from '../../src/infrastructure/supabase/rows';
import type { FetchLike } from './gemini';
import type { PushTarget } from './webPush';

/**
 * 中継サーバーから Supabase を読む・消す（design.md 5.17）。サービスの鍵（RLS の外）を使うので、
 * 世帯・メンバーでの絞り込みは呼ぶ側で必ず付ける。鍵・トークン・行の中身はログに出さない
 */

/** Supabase に問い合わせられなかった（状態番号だけを持つ） */
export class SupabaseError extends Error {
  constructor(
    readonly status: number | null,
    readonly reason: 'http' | 'network' | 'timeout' | 'bad_shape',
  ) {
    super(`supabase ${reason}${status === null ? '' : ` (${status})`}`);
    this.name = 'SupabaseError';
  }
}

/** ログインのトークンが無効（期限切れ・偽物） */
export class InvalidTokenError extends Error {
  constructor() {
    super('invalid token');
    this.name = 'InvalidTokenError';
  }
}

export interface MemberRow {
  id: string;
  householdId: string;
  displayName: string;
}

export interface SubscriptionRow extends PushTarget {
  memberId: string;
}

export const SUPABASE_TIMEOUT_MS = 8_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

/** PostgREST の select から空白を除く（supabase-js と同じ） */
const compact = (select: string) => select.replace(/\s+/gu, '');

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function rows(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value) || !value.every(isRecord)) throw new SupabaseError(200, 'bad_shape');
  return value;
}

function str(row: Record<string, unknown>, key: string): string {
  const v = row[key];
  if (typeof v !== 'string') throw new SupabaseError(200, 'bad_shape');
  return v;
}

export class SupabaseAdmin {
  private readonly base: string;

  constructor(
    url: string,
    private readonly serviceKey: string,
    private readonly fetchImpl: FetchLike,
  ) {
    this.base = url.replace(/\/+$/u, '');
  }

  /**
   * サービスの鍵のヘッダー。新しい形の鍵（sb_secret_…）は apikey だけ、
   * 古い形（JWT の service_role。eyJ で始まる）は Authorization にも付ける
   */
  private serviceHeaders(): Record<string, string> {
    return {
      apikey: this.serviceKey,
      ...(this.serviceKey.startsWith('eyJ') ? { Authorization: `Bearer ${this.serviceKey}` } : {}),
    };
  }

  private async request(path: string, init: RequestInit & { headers: Record<string, string> }): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), SUPABASE_TIMEOUT_MS);
    try {
      return await this.fetchImpl(`${this.base}${path}`, { ...init, signal: controller.signal });
    } catch {
      throw new SupabaseError(null, controller.signal.aborted ? 'timeout' : 'network');
    } finally {
      clearTimeout(timer);
    }
  }

  private async select(table: string, query: Record<string, string>): Promise<Record<string, unknown>[]> {
    const res = await this.request(`/rest/v1/${table}?${new URLSearchParams(query).toString()}`, {
      method: 'GET',
      headers: { ...this.serviceHeaders(), Accept: 'application/json' },
    });
    if (!res.ok) {
      await res.body?.cancel().catch(() => undefined);
      throw new SupabaseError(res.status, 'http');
    }
    let body: unknown;
    try {
      body = await res.json();
    } catch {
      throw new SupabaseError(res.status, 'bad_shape');
    }
    return rows(body);
  }

  /** ログインのトークンから本人（auth.users の id）を確かめる。無効なら InvalidTokenError */
  async userIdOf(accessToken: string): Promise<string> {
    const res = await this.request('/auth/v1/user', {
      method: 'GET',
      headers: { apikey: this.serviceKey, Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
    });
    if (res.status === 401 || res.status === 403) {
      await res.body?.cancel().catch(() => undefined);
      throw new InvalidTokenError();
    }
    if (!res.ok) {
      await res.body?.cancel().catch(() => undefined);
      throw new SupabaseError(res.status, 'http');
    }
    let body: unknown;
    try {
      body = await res.json();
    } catch {
      throw new SupabaseError(res.status, 'bad_shape');
    }
    // 読むのは id だけ（メールアドレスなどは使わない）
    if (!isRecord(body) || typeof body.id !== 'string' || !UUID.test(body.id)) throw new SupabaseError(res.status, 'bad_shape');
    return body.id;
  }

  /**
   * サービスの鍵で表を読めるかを確かめる（読むのは id 1件だけ）。読めなければ SupabaseError。
   * 鍵・URL が違っても /auth/v1/user は 401 になるので、本人を確かめられなかったときに
   * 鍵の間違い（supabase_<状態番号>）とログインの切れ（unauthorized）を見分けるのに使う
   */
  async checkServiceKey(): Promise<void> {
    await this.select('household_members', { select: 'id', limit: '1' });
  }

  /** その人の世帯のメンバーの行（世帯に入っていなければ null） */
  async memberOf(userId: string): Promise<MemberRow | null> {
    const found = await this.select('household_members', { select: 'id,household_id,display_name', user_id: `eq.${userId}`, limit: '1' });
    const row = found[0];
    if (row === undefined) return null;
    return { id: str(row, 'id'), householdId: str(row, 'household_id'), displayName: str(row, 'display_name') };
  }

  /** 世帯のアドバイスの設定の行（無ければ null。読み方は SupabaseAdviceRowMapper） */
  async adviceSettingsRow(householdId: string): Promise<Record<string, unknown> | null> {
    const found = await this.select('household_advice_settings', { select: '*', household_id: `eq.${householdId}`, limit: '1' });
    return found[0] ?? null;
  }

  /** 通知するリストがある世帯の設定の行（定期実行。読み方は SupabaseAdviceRowMapper） */
  async notifyingSettingsRows(): Promise<Record<string, unknown>[]> {
    return this.select('household_advice_settings', { select: '*', notify_checklist_ids: 'neq.{}' });
  }

  /** 世帯のリスト（持ち物を埋め込んだ行。読み方は SupabaseRowMapper） */
  async checklistsWithItems(householdId: string, checklistIds: readonly string[]): Promise<Record<string, unknown>[]> {
    const ids = checklistIds.filter((id) => UUID.test(id));
    if (ids.length === 0) return [];
    return this.select('checklists', {
      select: compact(CHECKLIST_WITH_ITEMS_SELECT),
      household_id: `eq.${householdId}`,
      id: `in.(${ids.join(',')})`,
    });
  }

  /** 世帯の資料のうち、その日の項目があるもの（項目はその日の分だけ埋め込む。読み方は SupabaseInfoRowMapper） */
  async infoSourcesOn(householdId: string, date: LocalDate): Promise<Record<string, unknown>[]> {
    return this.select('info_sources', {
      select: compact(`${INFO_SOURCE_COLUMNS_WITHOUT_ENTRIES}, info_entries!inner(${INFO_ENTRY_COLUMNS})`),
      household_id: `eq.${householdId}`,
      'info_entries.date': `eq.${date.toString()}`,
    });
  }

  /** 世帯のリストの名前（その世帯に無ければ null） */
  async checklistName(householdId: string, checklistId: string): Promise<string | null> {
    const found = await this.select('checklists', { select: 'id,name', id: `eq.${checklistId}`, household_id: `eq.${householdId}`, limit: '1' });
    const row = found[0];
    return row === undefined ? null : str(row, 'name');
  }

  /** 世帯の端末の購読（全員分。送り先の絞り込みは呼ぶ側） */
  async subscriptionsOf(householdId: string): Promise<SubscriptionRow[]> {
    const found = await this.select('push_subscriptions', { select: 'endpoint,member_id,p256dh,auth', household_id: `eq.${householdId}` });
    return found.map((r) => ({ endpoint: str(r, 'endpoint'), memberId: str(r, 'member_id'), p256dh: str(r, 'p256dh'), auth: str(r, 'auth') }));
  }

  /** プッシュサービスが「無くなった」と返した購読を消す */
  async deleteSubscription(endpoint: string): Promise<void> {
    const res = await this.request(`/rest/v1/push_subscriptions?${new URLSearchParams({ endpoint: `eq.${endpoint}` }).toString()}`, {
      method: 'DELETE',
      headers: { ...this.serviceHeaders(), Prefer: 'return=minimal' },
    });
    await res.body?.cancel().catch(() => undefined);
    if (!res.ok) throw new SupabaseError(res.status, 'http');
  }
}
