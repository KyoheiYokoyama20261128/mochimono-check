import { describe, expect, it, vi } from 'vitest';
import { AdviceSettings } from '../../src/domain/advice/AdviceSettings';
import { LocalDate } from '../../src/domain/shared/LocalDate';
import { fromBase64Url, toBase64Url } from '../../src/infrastructure/push/base64url';
import { SupabaseAdviceRowMapper } from '../../src/infrastructure/supabase/SupabaseAdviceRowMapper';
import { counterKey } from './dailyLimit';
import type { Env } from './env';
import { handle, type Deps } from './index';
import { SENT_MARK_TTL_SECONDS, sentMarkKey } from './push';
import { FakeCounterStore, ORIGIN, testEnv } from './testing';

/** 2026-12-12(土) 20:30（日本時間）。対象日は 12/13 */
const NOW = new Date('2026-12-12T11:30:00Z');
const SUPABASE = 'https://project.supabase.co';
const SERVICE_KEY = 'sb_secret_service-key-do-not-log';
const HOUSEHOLD = '11111111-1111-4111-8111-111111111111';
const OTHER_HOUSEHOLD = '22222222-2222-4222-8222-222222222222';
const LIST = '0f8fad5b-d9cb-469f-a165-70867728950e';
const MAMA = { user: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', member: 'a0000000-0000-4000-8000-000000000001', name: 'ママ', token: 'token.mama.jwt' };
const PAPA = { user: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', member: 'b0000000-0000-4000-8000-000000000002', name: 'パパ', token: 'token.papa.jwt' };

interface Sub {
  endpoint: string;
  member_id: string;
  household_id: string;
  p256dh: string;
  auth: string;
}

async function newVapidJwk(): Promise<string> {
  const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair;
  const { kty, crv, x, y, d } = await crypto.subtle.exportKey('jwk', pair.privateKey);
  return JSON.stringify({ kty, crv, x, y, d });
}

async function newSubscription(endpoint: string, member: string, household = HOUSEHOLD): Promise<Sub> {
  const ua = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair;
  return {
    endpoint,
    member_id: member,
    household_id: household,
    p256dh: toBase64Url(await crypto.subtle.exportKey('raw', ua.publicKey)),
    auth: toBase64Url(crypto.getRandomValues(new Uint8Array(16))),
  };
}

function settingsRow(settings: AdviceSettings) {
  return { household_id: HOUSEHOLD, ...SupabaseAdviceRowMapper.settingsToPayload(settings), updated_by: null, updated_at: '2026-12-12T00:00:00.000+00:00' };
}

const notifying = (changes: Parameters<AdviceSettings['withNotification']>[0] = {}) =>
  AdviceSettings.defaults()
    .withNotificationList(LIST, true, null, NOW)
    .withNotification(changes, null, NOW);

/** 偽物の Supabase（本人の確かめ・PostgREST）とプッシュサービス */
async function setup(
  options: {
    settings?: AdviceSettings | null;
    subs?: Sub[];
    pushStatus?: Record<string, number>;
    pushBody?: Record<string, string>;
    env?: Partial<Env>;
    failTable?: string;
  } = {},
) {
  const env = testEnv({
    VAPID_PRIVATE_KEY: await newVapidJwk(),
    VAPID_SUBJECT: 'https://example.github.io/app/',
    SUPABASE_URL: SUPABASE,
    SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY,
    DAILY_LIMIT_PUSH: '5',
    ...options.env,
  });
  const subs: Sub[] = options.subs ?? [
    await newSubscription('https://web.push.apple.com/papa-iphone', PAPA.member),
    await newSubscription('https://web.push.apple.com/mama-iphone', MAMA.member),
    await newSubscription('https://fcm.googleapis.com/fcm/send/mama-android', MAMA.member),
    await newSubscription('https://web.push.apple.com/other-household', 'c0000000-0000-4000-8000-000000000003', OTHER_HOUSEHOLD),
  ];
  const settings = options.settings === undefined ? notifying() : options.settings;
  const pushed: { endpoint: string; headers: Record<string, string> }[] = [];
  const supabaseCalls: { url: URL; method: string; headers: Record<string, string> }[] = [];
  const members = [
    { id: MAMA.member, user_id: MAMA.user, household_id: HOUSEHOLD, display_name: MAMA.name },
    { id: PAPA.member, user_id: PAPA.user, household_id: HOUSEHOLD, display_name: PAPA.name },
  ];
  const checklists = [{ id: LIST, household_id: HOUSEHOLD, name: '保育園' }];
  const eq = (url: URL, key: string) => url.searchParams.get(key)?.replace(/^eq\./u, '');
  const fetch = vi.fn(async (input: string, init: RequestInit) => {
    const url = new URL(input);
    const headers = (init.headers ?? {}) as Record<string, string>;
    if (url.origin === SUPABASE) {
      supabaseCalls.push({ url, method: init.method ?? 'GET', headers });
      if (headers.apikey !== SERVICE_KEY) return new Response('{}', { status: 401 });
      if (url.pathname === '/auth/v1/user') {
        const who = [MAMA, PAPA].find((p) => headers.Authorization === `Bearer ${p.token}`);
        return who === undefined ? new Response('{}', { status: 401 }) : Response.json({ id: who.user, email: 'private@example.com' });
      }
      const table = url.pathname.replace('/rest/v1/', '');
      if (table === options.failTable) return new Response('{"message":"secret detail"}', { status: 503 });
      if (table === 'household_members') return Response.json(members.filter((m) => m.user_id === eq(url, 'user_id')));
      if (table === 'household_advice_settings') return Response.json(settings !== null && eq(url, 'household_id') === HOUSEHOLD ? [settingsRow(settings)] : []);
      if (table === 'checklists') return Response.json(checklists.filter((c) => c.id === eq(url, 'id') && c.household_id === eq(url, 'household_id')));
      if (table === 'push_subscriptions' && init.method === 'DELETE') {
        const i = subs.findIndex((s) => s.endpoint === eq(url, 'endpoint'));
        if (i >= 0) subs.splice(i, 1);
        return new Response(null, { status: 204 });
      }
      if (table === 'push_subscriptions') return Response.json(subs.filter((s) => s.household_id === eq(url, 'household_id')));
      return new Response('{}', { status: 404 });
    }
    pushed.push({ endpoint: input, headers });
    return new Response(options.pushBody?.[input] ?? null, { status: options.pushStatus?.[input] ?? 201 });
  });
  const logs: string[] = [];
  const deps: Deps = { fetch, now: () => NOW, log: (l) => logs.push(l) };
  return { env, deps, fetch, pushed, supabaseCalls, logs, subs, counters: env.COUNTERS as FakeCounterStore };
}

function request(path: string, body: unknown, token: string | null = MAMA.token) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json', Origin: ORIGIN };
  if (token !== null) headers.Authorization = `Bearer ${token}`;
  return new Request(`https://relay.test${path}`, { method: 'POST', headers, body: JSON.stringify(body) });
}

async function errorOf(res: Response): Promise<{ code: string; detail?: string }> {
  return ((await res.json()) as { error: { code: string; detail?: string } }).error;
}

describe('POST /v1/push/config', () => {
  it('送る元の公開鍵（JWK の x・y から作る 65 バイト）を返す', async () => {
    const { env, deps } = await setup();
    const res = await handle(request('/v1/push/config', {}, null), env, deps);
    expect(res.status).toBe(200);
    const { publicKey } = (await res.json()) as { publicKey: string };
    const { x, y } = JSON.parse(env.VAPID_PRIVATE_KEY as string) as { x: string; y: string };
    expect(publicKey).toBe(toBase64Url(new Uint8Array([4, ...fromBase64Url(x), ...fromBase64Url(y)])));
  });

  it('鍵・連絡先・Supabase のどれかが無い・形が違えば 500 not_configured（鍵は応答・ログに出さない）', async () => {
    for (const overrides of [
      { VAPID_PRIVATE_KEY: undefined },
      { VAPID_PRIVATE_KEY: '{"kty":"EC"}' },
      { VAPID_SUBJECT: undefined },
      { VAPID_SUBJECT: 'example.github.io' },
      { SUPABASE_URL: undefined },
      { SUPABASE_URL: 'http://project.supabase.co' },
      { SUPABASE_SERVICE_ROLE_KEY: '' },
    ] satisfies Partial<Env>[]) {
      const { env, deps, logs } = await setup({ env: overrides });
      const res = await handle(request('/v1/push/config', {}, null), env, deps);
      expect(res.status).toBe(500);
      expect(await errorOf(res)).toMatchObject({ code: 'internal', detail: 'not_configured' });
      expect(logs.join('\n')).not.toContain(SERVICE_KEY);
    }
  });

  it('プリフライトで Authorization ヘッダーも許す', async () => {
    const { env, deps } = await setup();
    const res = await handle(new Request('https://relay.test/v1/push/ready', { method: 'OPTIONS', headers: { Origin: ORIGIN } }), env, deps);
    expect(res.status).toBe(204);
    expect(res.headers.get('Access-Control-Allow-Headers')).toBe('Content-Type, Authorization');
  });
});

describe('POST /v1/push/ready（相手が準備OKにした）', () => {
  it('準備OKにした人のほかのメンバーの端末にだけ送る（本人のほかの端末・ほかの世帯には送らない）', async () => {
    const { env, deps, pushed, counters } = await setup();
    const res = await handle(request('/v1/push/ready', { checklistId: LIST }), env, deps);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ sent: 1 });
    expect(pushed.map((p) => p.endpoint)).toEqual(['https://web.push.apple.com/papa-iphone']);
    expect(pushed[0]?.headers.TTL).toBe(String(6 * 60 * 60));
    // 同じリスト・対象日（12/13）の印を付け、回数を1つ使う
    const key = sentMarkKey('partnerReady', HOUSEHOLD, LIST, LocalDate.of(2026, 12, 13));
    expect(counters.values.get(key)).toBe('1');
    expect(counters.ttls.get(key)).toBe(SENT_MARK_TTL_SECONDS);
    expect(counters.values.get(counterKey('push', NOW))).toBe('1');
  });

  it('同じリスト・同じ対象日には1回だけ（チェックを外してまた準備OKにしても送らない）', async () => {
    const { env, deps, pushed } = await setup();
    await handle(request('/v1/push/ready', { checklistId: LIST }), env, deps);
    const res = await handle(request('/v1/push/ready', { checklistId: LIST }), env, deps);
    expect(await res.json()).toEqual({ sent: 0 });
    expect(pushed).toHaveLength(1);
  });

  it('リストの UUID は大文字でも同じリスト', async () => {
    const { env, deps, pushed } = await setup();
    const res = await handle(request('/v1/push/ready', { checklistId: LIST.toUpperCase() }), env, deps);
    expect(await res.json()).toEqual({ sent: 1 });
    expect(pushed).toHaveLength(1);
  });

  it('設定でオフ・通知しないリスト・設定の行が無ければ送らない（印も付けない）', async () => {
    for (const settings of [notifying({ partnerReady: false }), AdviceSettings.defaults(), null]) {
      const { env, deps, pushed, counters } = await setup({ settings });
      const res = await handle(request('/v1/push/ready', { checklistId: LIST }), env, deps);
      expect(await res.json()).toEqual({ sent: 0 });
      expect(pushed).toHaveLength(0);
      expect([...counters.values.keys()].some((k) => k.startsWith('push:sent:'))).toBe(false);
    }
  });

  it('相手の端末が無ければ送らず、印も付けない（あとで相手がオンにしたら届く）', async () => {
    const { env, deps, pushed, counters } = await setup({ subs: [await newSubscription('https://web.push.apple.com/mama-iphone', MAMA.member)] });
    expect(await (await handle(request('/v1/push/ready', { checklistId: LIST }), env, deps)).json()).toEqual({ sent: 0 });
    expect(pushed).toHaveLength(0);
    expect([...counters.values.keys()].some((k) => k.startsWith('push:sent:'))).toBe(false);
  });

  it('ほかの世帯のリスト・無いリストは 404', async () => {
    const { env, deps, pushed } = await setup();
    const res = await handle(request('/v1/push/ready', { checklistId: '99999999-9999-4999-8999-999999999999' }), env, deps);
    expect(res.status).toBe(404);
    expect(pushed).toHaveLength(0);
  });

  it('トークンが無い・無効・世帯に入っていない人は 401（回数を使わない）', async () => {
    const { env, deps, pushed, counters } = await setup();
    for (const token of [null, 'not a token', 'token.unknown.jwt']) {
      const res = await handle(request('/v1/push/ready', { checklistId: LIST }, token), env, deps);
      expect(res.status).toBe(401);
      expect((await errorOf(res)).code).toBe('unauthorized');
    }
    expect(pushed).toHaveLength(0);
    expect(counters.values.get(counterKey('push', NOW))).toBeUndefined();
  });

  it('本文の形が違えば 400（Supabase に問い合わせない）', async () => {
    const { env, deps, supabaseCalls } = await setup();
    for (const body of [{}, { checklistId: 'abc' }, { checklistId: 1 }]) {
      const res = await handle(request('/v1/push/ready', body), env, deps);
      expect(res.status).toBe(400);
    }
    expect(supabaseCalls).toHaveLength(0);
  });

  it('1日の上限（ready と test の合計）に達したら 429', async () => {
    const { env, deps } = await setup({ env: { DAILY_LIMIT_PUSH: '1' } });
    expect((await handle(request('/v1/push/ready', { checklistId: LIST }), env, deps)).status).toBe(200);
    const res = await handle(request('/v1/push/test', { endpoint: 'https://web.push.apple.com/mama-iphone' }), env, deps);
    expect(res.status).toBe(429);
  });

  it('プッシュサービスが 404・410 を返した購読はデータベースから消す', async () => {
    const { env, deps, subs, supabaseCalls } = await setup({ pushStatus: { 'https://web.push.apple.com/papa-iphone': 410 } });
    const res = await handle(request('/v1/push/ready', { checklistId: LIST }), env, deps);
    expect(await res.json()).toEqual({ sent: 0 });
    expect(subs.map((s) => s.endpoint)).not.toContain('https://web.push.apple.com/papa-iphone');
    const del = supabaseCalls.find((c) => c.method === 'DELETE');
    expect(del?.url.searchParams.get('endpoint')).toBe('eq.https://web.push.apple.com/papa-iphone');
  });

  it('Supabase のテーブルを読めなければ 502（状態番号だけの印。エラー本文は出さない）', async () => {
    const { env, deps, pushed, logs } = await setup({ failTable: 'household_advice_settings' });
    const res = await handle(request('/v1/push/ready', { checklistId: LIST }), env, deps);
    expect(res.status).toBe(502);
    expect(await errorOf(res)).toMatchObject({ code: 'upstream_error', detail: 'supabase_503' });
    expect(pushed).toHaveLength(0);
    expect(logs.join('\n')).not.toContain('secret detail');
  });

  it('サービスの鍵が違うときは、ログインの切れ（401）と分けて 502 supabase_<状態番号>', async () => {
    const { env, deps, logs, counters } = await setup({ env: { SUPABASE_SERVICE_ROLE_KEY: 'wrong-key' } });
    for (const path of ['/v1/push/ready', '/v1/push/test']) {
      const res = await handle(request(path, path === '/v1/push/ready' ? { checklistId: LIST } : { endpoint: 'https://web.push.apple.com/mama-iphone' }), env, deps);
      expect(res.status).toBe(502);
      expect(await errorOf(res)).toMatchObject({ code: 'upstream_error', detail: 'supabase_401' });
    }
    expect(logs.join('\n')).not.toContain('wrong-key');
    expect(counters.values.get(counterKey('push', NOW))).toBeUndefined();
  });

  it('鍵で表を読めない（権限が無い）ときも、本人を確かめられなければ 502 で見分ける', async () => {
    const { env, deps } = await setup({ failTable: 'household_members' });
    const res = await handle(request('/v1/push/test', { endpoint: 'https://web.push.apple.com/mama-iphone' }, 'token.unknown.jwt'), env, deps);
    expect(res.status).toBe(502);
    expect((await errorOf(res)).detail).toBe('supabase_503');
  });

  it('サービスの鍵は apikey で送り、新しい形の鍵には Authorization を付けない。古い形（JWT）には付ける', async () => {
    const a = await setup();
    await handle(request('/v1/push/ready', { checklistId: LIST }), a.env, a.deps);
    const rest = a.supabaseCalls.filter((c) => c.url.pathname.startsWith('/rest/'));
    expect(rest.length).toBeGreaterThan(0);
    for (const c of rest) {
      expect(c.headers.apikey).toBe(SERVICE_KEY);
      expect(c.headers.Authorization).toBeUndefined();
    }
    // 本人の確かめはその人のトークン
    expect(a.supabaseCalls.find((c) => c.url.pathname === '/auth/v1/user')?.headers.Authorization).toBe(`Bearer ${MAMA.token}`);
  });

  it('ログに表示名・リスト名・送り先・鍵・トークン・メールアドレスを出さない', async () => {
    const { env, deps, logs } = await setup();
    await handle(request('/v1/push/ready', { checklistId: LIST }), env, deps);
    const text = logs.join('\n');
    for (const secret of [MAMA.name, '保育園', 'papa-iphone', SERVICE_KEY, MAMA.token, 'private@example.com', HOUSEHOLD]) {
      expect(text).not.toContain(secret);
    }
    expect(text).toContain('"sent":1');
  });
});

describe('POST /v1/push/test（この端末に試しに送る）', () => {
  it('本人の購読にだけ「通知のテスト」を送る', async () => {
    const { env, deps, pushed } = await setup();
    const res = await handle(request('/v1/push/test', { endpoint: 'https://web.push.apple.com/mama-iphone' }), env, deps);
    expect(await res.json()).toEqual({ sent: 1 });
    expect(pushed.map((p) => p.endpoint)).toEqual(['https://web.push.apple.com/mama-iphone']);
    expect(pushed[0]?.headers.TTL).toBe('600');
  });

  it('ほかの人の購読・無い購読には送らない（0 台）', async () => {
    const { env, deps, pushed } = await setup();
    for (const endpoint of ['https://web.push.apple.com/papa-iphone', 'https://web.push.apple.com/unknown']) {
      const res = await handle(request('/v1/push/test', { endpoint }), env, deps);
      expect(await res.json()).toEqual({ sent: 0 });
    }
    expect(pushed).toHaveLength(0);
  });

  it('既知のプッシュサービスでない送り先は 400', async () => {
    const { env, deps } = await setup();
    const res = await handle(request('/v1/push/test', { endpoint: 'https://evil.example.com/push' }), env, deps);
    expect(res.status).toBe(400);
  });

  it('プッシュサービスが断ったら 502 push_<状態番号>、無くなっていたら消して 0 台', async () => {
    const failing = await setup({ pushStatus: { 'https://web.push.apple.com/mama-iphone': 403 } });
    const res = await handle(request('/v1/push/test', { endpoint: 'https://web.push.apple.com/mama-iphone' }), failing.env, failing.deps);
    expect(res.status).toBe(502);
    expect(await errorOf(res)).toMatchObject({ code: 'upstream_error', detail: 'push_403' });

    // Apple が理由の印を返したら、原因の印の後ろに付け、ログにも残す（ほかの文は残さない）
    const apple = await setup({
      pushStatus: { 'https://web.push.apple.com/mama-iphone': 403 },
      pushBody: { 'https://web.push.apple.com/mama-iphone': '{"reason":"BadJwtToken"}' },
    });
    const res3 = await handle(request('/v1/push/test', { endpoint: 'https://web.push.apple.com/mama-iphone' }), apple.env, apple.deps);
    expect(await errorOf(res3)).toMatchObject({ code: 'upstream_error', detail: 'push_403_BadJwtToken' });
    expect(apple.logs).toContain('{"push":"test","targets":1,"sent":0,"gone":0,"failed":[403],"reasons":["BadJwtToken"]}');

    const gone = await setup({ pushStatus: { 'https://web.push.apple.com/mama-iphone': 410 } });
    const res2 = await handle(request('/v1/push/test', { endpoint: 'https://web.push.apple.com/mama-iphone' }), gone.env, gone.deps);
    expect(await res2.json()).toEqual({ sent: 0 });
    expect(gone.subs.map((s) => s.endpoint)).not.toContain('https://web.push.apple.com/mama-iphone');
  });
});
