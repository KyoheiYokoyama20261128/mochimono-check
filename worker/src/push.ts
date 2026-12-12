import {
  PUSH_LIMITS,
  validatePushReadyRequest,
  validatePushTestRequest,
  type PushConfigResponse,
  type PushMessage,
  type PushSendResponse,
} from '../../contract/push';
import { AdviceSettings } from '../../src/domain/advice/AdviceSettings';
import type { LocalDate } from '../../src/domain/shared/LocalDate';
import { partnerReadyNotice, testNotice, type NoticeKind } from '../../src/domain/notification/pushNotices';
import { SupabaseAdviceRowMapper } from '../../src/infrastructure/supabase/SupabaseAdviceRowMapper';
import { readJsonBody } from './body';
import { consumeDaily } from './dailyLimit';
import type { CounterStore, Env } from './env';
import type { FetchLike } from './gemini';
import { jstTargetDate } from './jst';
import { RelayError } from './relayError';
import { InvalidTokenError, SupabaseAdmin, SupabaseError, type MemberRow, type SubscriptionRow } from './supabaseAdmin';
import { importVapidKeys, sendPush, VapidKeyError, type PushResult, type VapidKeys } from './webPush';

/**
 * 通知の端点（POST /v1/push/config・ready・test。design.md 5.17）。
 * ログに出すのは件数・状態番号だけ（リスト名・表示名・送り先・鍵・トークンは出さない）
 */

export interface PushDeps {
  fetch: FetchLike;
  now: () => Date;
  log: (line: string) => void;
}

/** 端末に届けられないとき、プッシュサービスが持っておく秒数（相手の準備OKは夜のうちに、準備がまだ・予告は翌朝まで、テストはすぐ） */
export const PUSH_TTL_SECONDS = { partnerReady: 6 * 60 * 60, scheduled: 12 * 60 * 60, test: 10 * 60 } as const;
/** 重複を防ぐ印の有効期限（2日） */
export const SENT_MARK_TTL_SECONDS = 2 * 24 * 60 * 60;

/** 同じ種類・リスト・日の通知は1回だけ（KV の印の鍵） */
export function sentMarkKey(kind: NoticeKind, householdId: string, checklistId: string, date: LocalDate): string {
  return `push:sent:${kind}:${householdId}:${checklistId}:${date.toString()}`;
}

export interface PushContext {
  keys: VapidKeys;
  subject: string;
  admin: SupabaseAdmin;
}

const nonEmpty = (v: string | undefined): v is string => typeof v === 'string' && v.trim().length > 0;

/** 通知に要る設定（鍵・連絡先・Supabase）がそろっていなければ 500 not_configured */
export async function pushContext(env: Env, fetchImpl: FetchLike): Promise<PushContext> {
  if (!nonEmpty(env.VAPID_PRIVATE_KEY) || !nonEmpty(env.VAPID_SUBJECT) || !nonEmpty(env.SUPABASE_URL) || !nonEmpty(env.SUPABASE_SERVICE_ROLE_KEY)) {
    throw new RelayError('internal', 'not_configured');
  }
  if (!/^(https:\/\/|mailto:)\S+$/u.test(env.VAPID_SUBJECT.trim()) || !/^https:\/\/\S+$/u.test(env.SUPABASE_URL.trim())) {
    throw new RelayError('internal', 'not_configured');
  }
  let keys: VapidKeys;
  try {
    keys = await importVapidKeys(env.VAPID_PRIVATE_KEY.trim());
  } catch (e) {
    if (e instanceof VapidKeyError) throw new RelayError('internal', 'not_configured');
    throw e;
  }
  return {
    keys,
    subject: env.VAPID_SUBJECT.trim(),
    admin: new SupabaseAdmin(env.SUPABASE_URL.trim(), env.SUPABASE_SERVICE_ROLE_KEY.trim(), fetchImpl),
  };
}

/** Supabase の失敗を、原因の印（状態番号・種類だけ）の付いた 502 にする */
export async function viaSupabase<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (e) {
    if (e instanceof SupabaseError) throw new RelayError('upstream_error', `supabase_${e.status ?? e.reason}`);
    throw e;
  }
}

const BEARER = /^Bearer ([A-Za-z0-9._~+/-]+=*)$/u;

/**
 * ログインのトークンで本人を確かめ、その人の世帯のメンバーの行を返す。確かめられなければ 401。
 * サービスの鍵が違うために確かめられないときは 502（supabase_<状態番号>）
 */
async function authenticate(request: Request, admin: SupabaseAdmin): Promise<MemberRow> {
  const match = BEARER.exec(request.headers.get('Authorization') ?? '');
  const token = match?.[1];
  if (token === undefined || token.length > 8192) throw new RelayError('unauthorized');
  let userId: string;
  try {
    userId = await viaSupabase(() => admin.userIdOf(token));
  } catch (e) {
    if (e instanceof InvalidTokenError) {
      // サービスの鍵・URL が違っても 401 になる。鍵で読めなければ supabase_<状態番号> の 502 にして見分ける
      await viaSupabase(() => admin.checkServiceKey());
      throw new RelayError('unauthorized');
    }
    throw e;
  }
  const member = await viaSupabase(() => admin.memberOf(userId));
  if (member === null) throw new RelayError('unauthorized', 'no_household');
  return member;
}

async function readBody(request: Request): Promise<unknown> {
  const body = await readJsonBody(request, PUSH_LIMITS.bodyMaxBytes);
  if (!body.ok) throw new RelayError(body.reason);
  return body.value;
}

/** 何台かに送る。無くなった購読（404・410）はデータベースから消す。戻り値は届けた台数 */
export async function deliver(
  targets: readonly SubscriptionRow[],
  message: PushMessage,
  ttlSeconds: number,
  ctx: PushContext,
  deps: PushDeps,
): Promise<{ sent: number; results: PushResult[] }> {
  const now = deps.now();
  const results = await Promise.all(targets.map((t) => sendPush(deps.fetch, t, message, ctx.keys, ctx.subject, { ttlSeconds, now })));
  const gone = targets.filter((_, i) => results[i]?.kind === 'gone');
  await Promise.all(
    gone.map((t) =>
      ctx.admin.deleteSubscription(t.endpoint).catch((e: unknown) => {
        deps.log(JSON.stringify({ push: 'delete_subscription', failed: e instanceof SupabaseError ? (e.status ?? e.reason) : 'unknown' }));
      }),
    ),
  );
  const sent = results.filter((r) => r.kind === 'sent').length;
  // 件数と状態番号だけを残す
  const failed = results.flatMap((r) => (r.kind === 'failed' ? [r.status ?? 'network'] : []));
  // 断った理由の印（Apple の BadJwtToken など。英字だけ）。あるときだけ残す
  const reasons = results.flatMap((r) => (r.kind === 'failed' && r.reason !== undefined ? [r.reason] : []));
  deps.log(
    JSON.stringify({ push: message.tag.split(':')[0], targets: targets.length, sent, gone: gone.length, failed, ...(reasons.length > 0 ? { reasons } : {}) }),
  );
  return { sent, results };
}

async function readSettings(admin: SupabaseAdmin, householdId: string, deps: PushDeps): Promise<AdviceSettings | null> {
  const row = await viaSupabase(() => admin.adviceSettingsRow(householdId));
  if (row === null) return AdviceSettings.defaults();
  try {
    return SupabaseAdviceRowMapper.settingsFromRow(row);
  } catch {
    deps.log(JSON.stringify({ push: 'settings', corrupt: true }));
    return null;
  }
}

async function alreadySent(store: CounterStore, key: string): Promise<boolean> {
  return (await store.get(key)) !== null;
}

/** POST /v1/push/config: 送る元の公開鍵（端末の購読に使う） */
export async function pushConfig(env: Env, deps: PushDeps): Promise<PushConfigResponse> {
  const ctx = await pushContext(env, deps.fetch);
  return { publicKey: ctx.keys.publicKey };
}

/**
 * POST /v1/push/ready: 相手が準備OKにした。準備OKにした人のほかのメンバーの端末にだけ送る。
 * 設定でオフ・通知しないリストなら送らない。同じリスト・同じ対象日には1回だけ
 */
export async function pushReady(request: Request, env: Env, deps: PushDeps): Promise<PushSendResponse> {
  const req = validatePushReadyRequest(await readBody(request));
  if (req === null) throw new RelayError('bad_request');
  const ctx = await pushContext(env, deps.fetch);
  const member = await authenticate(request, ctx.admin);
  await consumeDaily(env, 'push', deps.now());
  const name = await viaSupabase(() => ctx.admin.checklistName(member.householdId, req.checklistId));
  if (name === null) throw new RelayError('not_found');
  const settings = await readSettings(ctx.admin, member.householdId, deps);
  if (settings === null || !settings.notification.partnerReady || !settings.notification.notifies(req.checklistId)) return { sent: 0 };
  const key = sentMarkKey('partnerReady', member.householdId, req.checklistId, jstTargetDate(deps.now()).date);
  if (await alreadySent(env.COUNTERS, key)) return { sent: 0 };
  const targets = (await viaSupabase(() => ctx.admin.subscriptionsOf(member.householdId))).filter((s) => s.memberId !== member.id);
  if (targets.length === 0) return { sent: 0 };
  // 送る前に印を付ける（同時に呼ばれても2回送りにくくする。KV は結果整合なので完全ではない）
  await env.COUNTERS.put(key, '1', { expirationTtl: SENT_MARK_TTL_SECONDS });
  const { sent } = await deliver(targets, partnerReadyNotice(member.displayName, { id: req.checklistId, name }), PUSH_TTL_SECONDS.partnerReady, ctx, deps);
  return { sent };
}

/** POST /v1/push/test: この端末（本人の購読）に「通知のテスト」を送る。本人の購読でなければ 0 台 */
export async function pushTest(request: Request, env: Env, deps: PushDeps): Promise<PushSendResponse> {
  const req = validatePushTestRequest(await readBody(request));
  if (req === null) throw new RelayError('bad_request');
  const ctx = await pushContext(env, deps.fetch);
  const member = await authenticate(request, ctx.admin);
  await consumeDaily(env, 'push', deps.now());
  const targets = (await viaSupabase(() => ctx.admin.subscriptionsOf(member.householdId))).filter(
    (s) => s.memberId === member.id && s.endpoint === req.endpoint,
  );
  if (targets.length === 0) return { sent: 0 };
  const { sent, results } = await deliver(targets, testNotice(), PUSH_TTL_SECONDS.test, ctx, deps);
  const failed = results.find((r): r is Extract<PushResult, { kind: 'failed' }> => r.kind === 'failed');
  if (failed !== undefined) {
    // 原因の印は push_<状態番号>（理由の印があれば push_403_BadJwtToken のように後ろに付ける。画面にも出る）
    throw new RelayError('upstream_error', `push_${failed.status ?? 'network'}${failed.reason === undefined ? '' : `_${failed.reason}`}`);
  }
  return { sent };
}
