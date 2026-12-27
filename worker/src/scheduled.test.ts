import { describe, expect, it, vi } from 'vitest';
import { AdviceSettings } from '../../src/domain/advice/AdviceSettings';
import { Checklist } from '../../src/domain/checklist/Checklist';
import { LocalDate } from '../../src/domain/shared/LocalDate';
import { toBase64Url } from '../../src/infrastructure/push/base64url';
import { SupabaseAdviceRowMapper } from '../../src/infrastructure/supabase/SupabaseAdviceRowMapper';
import { SupabaseRowMapper } from '../../src/infrastructure/supabase/SupabaseRowMapper';
import type { Env } from './env';
import { scheduled, type Deps } from './index';
import { sentMarkKey } from './push';
import { runScheduled, slotOf } from './scheduled';
import { FakeCounterStore, testEnv } from './testing';

const SUPABASE = 'https://project.supabase.co';
const SERVICE_KEY = 'sb_secret_service-key-do-not-log';
const HOUSEHOLD = '11111111-1111-4111-8111-111111111111';
const LIST = '0f8fad5b-d9cb-469f-a165-70867728950e';
const OTHER_LIST = '1f8fad5b-d9cb-469f-a165-70867728950f';
const MAMA = 'a0000000-0000-4000-8000-000000000001';
const PAPA = 'b0000000-0000-4000-8000-000000000002';

/** 日曜 2026-12-13 20:30（日本時間）。対象日は月曜 12/14 */
const SUN_NIGHT = new Date('2026-12-13T11:30:00Z');
/** 金曜 2026-12-11 20:30（日本時間）。対象日は土曜 12/12（お休みの日） */
const FRI_NIGHT = new Date('2026-12-11T11:30:00Z');
/** 金曜 2026-12-11 12:00（日本時間）。対象日は土曜 12/12 に切り替わる */
const FRI_NOON = new Date('2026-12-11T03:00:00Z');
/** 月曜 2026-12-14 20:30（日本時間）。対象日は火曜 12/15 */
const MON_NIGHT = new Date('2026-12-14T11:30:00Z');
const LONG_AGO = new Date('2026-12-01T00:00:00Z');

async function newVapidJwk(): Promise<string> {
  const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair;
  const { kty, crv, x, y, d } = await crypto.subtle.exportKey('jwk', pair.privateKey);
  return JSON.stringify({ kty, crv, x, y, d });
}

async function subscription(endpoint: string, member: string) {
  const ua = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair;
  return {
    endpoint,
    member_id: member,
    household_id: HOUSEHOLD,
    p256dh: toBase64Url(await crypto.subtle.exportKey('raw', ua.publicKey)),
    auth: toBase64Url(crypto.getRandomValues(new Uint8Array(16))),
  };
}

/** 持ち物 着替え・連絡帳（毎日）。まだ何もチェックしていない */
function nursery(id = LIST, name = '保育園'): Checklist {
  return Checklist.create({ id, name, now: LONG_AGO })
    .addItem({ id: 'a0000000-0000-4000-8000-0000000000a1', name: '着替え', quantity: 3 }, LONG_AGO)
    .addItem({ id: 'a0000000-0000-4000-8000-0000000000a2', name: '連絡帳' }, LONG_AGO);
}

function settingsWith(changes: Parameters<AdviceSettings['withNotification']>[0] = {}, lists: string[] = [LIST]) {
  return lists.reduce((s, id) => s.withNotificationList(id, true, null, LONG_AGO), AdviceSettings.defaults()).withNotification(changes, null, LONG_AGO);
}

function infoSourceRow(date: string, content: string) {
  return {
    id: 'c0000000-0000-4000-8000-0000000000c1',
    title: '園だより',
    method: 'manual',
    file_name: null,
    period_from: '2026-12',
    period_to: '2026-12',
    created_by: null,
    updated_by: null,
    created_at: '2026-12-01T00:00:00.000+00:00',
    updated_at: '2026-12-01T00:00:00.000+00:00',
    info_entries: [
      {
        id: 'c0000000-0000-4000-8000-0000000000e1',
        position: 0,
        date,
        month: null,
        heading: '',
        targets: [],
        content,
        created_at: '2026-12-01T00:00:00.000+00:00',
        updated_at: '2026-12-01T00:00:00.000+00:00',
      },
    ],
  };
}

interface Options {
  settings?: AdviceSettings;
  checklists?: Checklist[];
  info?: ReturnType<typeof infoSourceRow>[];
  holidays?: Record<string, string> | 'fail';
  noSubscriptions?: boolean;
  pushStatus?: Record<string, number>;
  env?: Partial<Env>;
}

async function setup(options: Options = {}) {
  const env = testEnv({
    VAPID_PRIVATE_KEY: await newVapidJwk(),
    VAPID_SUBJECT: 'https://example.github.io/app/',
    SUPABASE_URL: SUPABASE,
    SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY,
    ...options.env,
  });
  const settings = options.settings ?? settingsWith();
  const checklists = options.checklists ?? [nursery()];
  const subs = options.noSubscriptions
    ? []
    : [await subscription('https://web.push.apple.com/mama', MAMA), await subscription('https://fcm.googleapis.com/fcm/send/papa', PAPA)];
  const pushed: { endpoint: string; ttl: string | undefined }[] = [];
  const reads: string[] = [];
  const eq = (url: URL, key: string) => url.searchParams.get(key)?.replace(/^eq\./u, '');
  const fetch = vi.fn(async (input: string, init: RequestInit) => {
    const url = new URL(input);
    if (url.hostname === 'holidays-jp.github.io') {
      reads.push('holidays');
      if (options.holidays === 'fail') throw new TypeError('network');
      return Response.json(options.holidays ?? { '2026-01-01': '元日' });
    }
    if (url.origin === SUPABASE) {
      const table = url.pathname.replace('/rest/v1/', '');
      reads.push(`${init.method ?? 'GET'} ${table}`);
      if (table === 'household_advice_settings') {
        expect(url.searchParams.get('notify_checklist_ids')).toBe('neq.{}');
        return Response.json([{ household_id: HOUSEHOLD, ...SupabaseAdviceRowMapper.settingsToPayload(settings), updated_by: null, updated_at: '2026-12-01T00:00:00.000+00:00' }]);
      }
      if (table === 'checklists') {
        const ids = (url.searchParams.get('id') ?? '').replace(/^in\.\(|\)$/gu, '').split(',');
        expect(eq(url, 'household_id')).toBe(HOUSEHOLD);
        return Response.json(checklists.filter((c) => ids.includes(c.id)).map((c) => SupabaseRowMapper.toChecklistWithItemsRow(c, HOUSEHOLD)));
      }
      if (table === 'info_sources') {
        const date = eq(url, 'info_entries.date');
        return Response.json((options.info ?? []).filter((s) => s.info_entries.some((e) => e.date === date)));
      }
      if (table === 'push_subscriptions' && init.method === 'DELETE') {
        const i = subs.findIndex((s) => s.endpoint === eq(url, 'endpoint'));
        if (i >= 0) subs.splice(i, 1);
        return new Response(null, { status: 204 });
      }
      if (table === 'push_subscriptions') return Response.json(subs.filter((s) => s.household_id === eq(url, 'household_id')));
      return new Response('[]', { status: 404 });
    }
    pushed.push({ endpoint: input, ttl: (init.headers as Record<string, string>).TTL });
    return new Response(null, { status: options.pushStatus?.[input] ?? 201 });
  });
  const logs: string[] = [];
  const deps: Deps = { fetch, now: () => new Date(), log: (l) => logs.push(l) };
  return { env, deps, fetch, pushed, reads, logs, subs, counters: env.COUNTERS as FakeCounterStore };
}

describe('slotOf', () => {
  it('実行の予定時刻を日本時間の30分刻みにする', () => {
    expect(slotOf(new Date('2026-12-13T11:30:00Z'))).toBe('20:30');
    expect(slotOf(new Date('2026-12-13T11:59:59Z'))).toBe('20:30');
    expect(slotOf(new Date('2026-12-13T03:00:00Z'))).toBe('12:00');
    expect(slotOf(new Date('2026-12-13T15:00:00Z'))).toBe('00:00');
  });
});

describe('定期実行: 準備がまだ', () => {
  it('世帯の時刻（既定 20:30）に、世帯の全員の端末へ送り、同じリスト・対象日には1回だけ', async () => {
    const { env, deps, pushed, counters } = await setup();
    const summary = await runScheduled(SUN_NIGHT, env, deps);
    expect(summary).toMatchObject({ slot: '20:30', households: 1, notices: 1, sent: 2, errors: [] });
    expect(pushed.map((p) => p.endpoint).sort()).toEqual(['https://fcm.googleapis.com/fcm/send/papa', 'https://web.push.apple.com/mama']);
    expect(pushed[0]?.ttl).toBe(String(12 * 60 * 60));
    expect(counters.values.has(sentMarkKey('notReady', HOUSEHOLD, LIST, LocalDate.of(2026, 12, 14)))).toBe(true);

    // 同じ時刻にもう一度動いても送らない
    const again = await runScheduled(SUN_NIGHT, env, deps);
    expect(again.notices).toBe(0);
    expect(pushed).toHaveLength(2);
  });

  it('時刻が違えば、設定の行のほかは読まない', async () => {
    const { env, deps, pushed, reads } = await setup();
    const summary = await runScheduled(new Date('2026-12-13T12:00:00Z'), env, deps);
    expect(summary).toMatchObject({ slot: '21:00', households: 0, notices: 0 });
    expect(reads).toEqual(['GET household_advice_settings']);
    expect(pushed).toHaveLength(0);
  });

  it('準備OKのリスト・通知しないリストには送らない', async () => {
    const ready = [nursery().toggleItem('a0000000-0000-4000-8000-0000000000a1', new Date('2026-12-13T10:00:00Z')).toggleItem('a0000000-0000-4000-8000-0000000000a2', new Date('2026-12-13T10:00:00Z')), nursery(OTHER_LIST, '習い事')];
    const { env, deps, pushed } = await setup({ checklists: ready });
    expect((await runScheduled(SUN_NIGHT, env, deps)).notices).toBe(0);
    expect(pushed).toHaveLength(0);
  });

  it('金曜の夜（対象日が土曜でその日の情報が無い）は送らない。その日の情報があれば送る', async () => {
    const off = await setup();
    expect((await runScheduled(FRI_NIGHT, off.env, off.deps)).notices).toBe(0);
    expect(off.pushed).toHaveLength(0);

    const withInfo = await setup({ info: [infoSourceRow('2026-12-12', '親子遠足')] });
    expect((await runScheduled(FRI_NIGHT, withInfo.env, withInfo.deps)).notices).toBe(1);
  });

  it('お休みの日でも、その日の今回だけの持ち物があれば送る', async () => {
    const c = nursery().addItem({ id: 'a0000000-0000-4000-8000-0000000000a3', name: 'お弁当', onlyOn: LocalDate.of(2026, 12, 12) }, LONG_AGO);
    const { env, deps } = await setup({ checklists: [c] });
    expect((await runScheduled(FRI_NIGHT, env, deps)).notices).toBe(1);
  });

  it('祝日は holidays-jp の一覧で決め、取れなければ計算で決める', async () => {
    // 一覧に 12/15 があれば、火曜でもお休みの日
    const listed = await setup({ holidays: { '2026-12-15': '試しの祝日' } });
    expect((await runScheduled(MON_NIGHT, listed.env, listed.deps)).notices).toBe(0);
    expect(listed.reads).toContain('holidays');
    // 取れなければ計算（12/15 は祝日ではない）
    const failed = await setup({ holidays: 'fail' });
    expect((await runScheduled(MON_NIGHT, failed.env, failed.deps)).notices).toBe(1);
  });

  it('リストの通知する日（Q29）を設定の行から読み、選んだ日の分だけ送る', async () => {
    // 週末用: 土日・祝日だけ（「土日祝日はお休みの日とみなす」はオフ）
    const weekendOnly = settingsWith()
      .withWeekendDayOff(LIST, false, null, LONG_AGO)
      .withNotificationDays(LIST, { weekdays: [0, 6], holidays: true }, null, LONG_AGO);
    // 日曜の夜（月曜の分）は送らない
    const sun = await setup({ settings: weekendOnly });
    expect((await runScheduled(SUN_NIGHT, sun.env, sun.deps)).notices).toBe(0);
    expect(sun.pushed).toHaveLength(0);
    // 金曜の夜（土曜の分）は送る
    const fri = await setup({ settings: weekendOnly });
    expect((await runScheduled(FRI_NIGHT, fri.env, fri.deps)).notices).toBe(1);
  });

  it('リストのお休みの期間（Q34）を設定の行から読み、その間の分は送らない', async () => {
    const onBreak = settingsWith().withNotificationBreakAdded(
      LIST,
      { from: LocalDate.of(2026, 12, 14), to: LocalDate.of(2026, 12, 14) },
      null,
      LONG_AGO,
    );
    const sun = await setup({ settings: onBreak });
    expect((await runScheduled(SUN_NIGHT, sun.env, sun.deps)).notices).toBe(0);
    expect(sun.pushed).toHaveLength(0);
    const mon = await setup({ settings: onBreak });
    expect((await runScheduled(MON_NIGHT, mon.env, mon.deps)).notices).toBe(1);
  });

  it('世帯に端末がまだ無ければ送らず、印も付けない', async () => {
    const { env, deps, counters } = await setup({ noSubscriptions: true });
    expect((await runScheduled(SUN_NIGHT, env, deps)).notices).toBe(0);
    expect([...counters.values.keys()].some((k) => k.startsWith('push:sent:'))).toBe(false);
  });
});

describe('定期実行: 今回だけの持ち物の予告', () => {
  const withOnlyOn = () =>
    nursery()
      .addItem({ id: 'a0000000-0000-4000-8000-0000000000a3', name: 'お弁当', onlyOn: LocalDate.of(2026, 12, 12) }, LONG_AGO)
      .addItem({ id: 'a0000000-0000-4000-8000-0000000000a4', name: '水筒', onlyOn: LocalDate.of(2026, 12, 13) }, LONG_AGO);

  it('12:00 に、明日の今回だけの持ち物を送る（お休みの日でも。祝日・登録情報は読まない）', async () => {
    const { env, deps, pushed, reads, counters } = await setup({ checklists: [withOnlyOn()] });
    const summary = await runScheduled(FRI_NOON, env, deps);
    expect(summary).toMatchObject({ slot: '12:00', notices: 1, sent: 2 });
    expect(pushed).toHaveLength(2);
    expect(reads).not.toContain('holidays');
    expect(reads).not.toContain('GET info_sources');
    expect(counters.values.has(sentMarkKey('upcoming', HOUSEHOLD, LIST, LocalDate.of(2026, 12, 12)))).toBe(true);
  });

  it('予告がオフなら送らない', async () => {
    const { env, deps, pushed } = await setup({ checklists: [withOnlyOn()], settings: settingsWith({ upcoming: false }) });
    expect((await runScheduled(FRI_NOON, env, deps)).notices).toBe(0);
    expect(pushed).toHaveLength(0);
  });

  it('予告と準備がまだを同じ回に送るとき、無くなった購読には2回目を送らない', async () => {
    const { env, deps, pushed, subs } = await setup({
      checklists: [withOnlyOn()],
      settings: settingsWith({ notReadyAt: '12:00' }),
      info: [infoSourceRow('2026-12-12', '親子遠足')],
      pushStatus: { 'https://web.push.apple.com/mama': 410 },
    });
    const summary = await runScheduled(FRI_NOON, env, deps);
    expect(summary.notices).toBe(2);
    expect(pushed.filter((p) => p.endpoint === 'https://web.push.apple.com/mama')).toHaveLength(1);
    expect(pushed.filter((p) => p.endpoint === 'https://fcm.googleapis.com/fcm/send/papa')).toHaveLength(2);
    expect(subs.map((s) => s.endpoint)).toEqual(['https://fcm.googleapis.com/fcm/send/papa']);
  });
});

describe('scheduled（Workers の定期実行の入り口）', () => {
  it('件数だけをログに出す（リスト名・持ち物・送り先・鍵は出さない）', async () => {
    const { env, deps, logs } = await setup();
    await scheduled({ scheduledTime: SUN_NIGHT.getTime() }, env, deps);
    const text = logs.join('\n');
    expect(text).toContain('"cron":"push"');
    expect(text).toContain('"sent":2');
    for (const secret of ['保育園', '連絡帳', 'web.push.apple.com', SERVICE_KEY, HOUSEHOLD]) expect(text).not.toContain(secret);
  });

  it('通知の設定が無ければ何も読まずに終える', async () => {
    const { env, deps, fetch, logs } = await setup({ env: { VAPID_PRIVATE_KEY: undefined } });
    await scheduled({ scheduledTime: SUN_NIGHT.getTime() }, env, deps);
    expect(fetch).not.toHaveBeenCalled();
    expect(logs.join('\n')).toContain('"skipped":"not_configured"');
  });

  it('Supabase を読めなくても例外を投げない（状態番号だけを残す）', async () => {
    const { env, deps, logs } = await setup({ env: { SUPABASE_URL: 'https://down.supabase.co' } });
    deps.fetch = async () => new Response('{"message":"secret"}', { status: 503 });
    await expect(scheduled({ scheduledTime: SUN_NIGHT.getTime() }, env, deps)).resolves.toBeUndefined();
    expect(logs.join('\n')).toContain('supabase_503');
    expect(logs.join('\n')).not.toContain('secret');
  });
});
