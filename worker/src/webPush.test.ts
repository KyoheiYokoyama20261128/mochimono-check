import { describe, expect, it } from 'vitest';
import type { PushMessage } from '../../contract/push';
import { fromBase64Url, toBase64Url } from '../../src/infrastructure/push/base64url';
import { encryptPayload, importVapidKeys, sendPush, vapidJwt, VAPID_JWT_TTL_SECONDS, VapidKeyError, type PushTarget } from './webPush';

const encoder = new TextEncoder();

/** RFC 8291 付録 A の例の値 */
const RFC = {
  plaintext: 'When I grow up, I want to be a watermelon',
  asPrivate: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
  asPublic: 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
  uaPublic: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
  uaPrivate: 'q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94',
  salt: 'DGv6ra1nlYgDCS1FRnbzlw',
  authSecret: 'BTBZMqHH6r4Tts7J_aSIgg',
  body:
    'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
};

/** 非圧縮の公開鍵（65 バイト）と秘密の値 d から JWK を作る */
function jwkOf(publicKey: string, d: string): JsonWebKey {
  const raw = fromBase64Url(publicKey);
  return { kty: 'EC', crv: 'P-256', x: toBase64Url(raw.slice(1, 33)), y: toBase64Url(raw.slice(33, 65)), d, ext: true };
}

async function ecdhPair(publicKey: string, d: string): Promise<CryptoKeyPair> {
  const jwk = jwkOf(publicKey, d);
  const privateKey = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const pub = await crypto.subtle.importKey('raw', fromBase64Url(publicKey), { name: 'ECDH', namedCurve: 'P-256' }, true, []);
  return { privateKey, publicKey: pub };
}

async function hkdf(salt: Uint8Array<ArrayBuffer>, ikm: Uint8Array<ArrayBuffer>, info: string | Uint8Array<ArrayBuffer>, bytes: number) {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  const infoBytes = typeof info === 'string' ? encoder.encode(info) : info;
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info: infoBytes }, key, bytes * 8));
}

/** 端末の側の復号（RFC 8291 の逆。テストだけで使う） */
async function decrypt(body: Uint8Array<ArrayBuffer>, ua: CryptoKeyPair, authSecret: Uint8Array<ArrayBuffer>): Promise<string> {
  const salt = body.slice(0, 16);
  const rs = new DataView(body.buffer, body.byteOffset + 16, 4).getUint32(0);
  expect(rs).toBe(4096);
  const idlen = body[20] as number;
  const asPublic = body.slice(21, 21 + idlen);
  const ciphertext = body.slice(21 + idlen);
  const uaPublic = new Uint8Array(await crypto.subtle.exportKey('raw', ua.publicKey));
  const asKey = await crypto.subtle.importKey('raw', asPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const secret = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: asKey }, ua.privateKey, 256));
  const info = new Uint8Array([...encoder.encode('WebPush: info\0'), ...uaPublic, ...asPublic]);
  const ikm = await hkdf(authSecret, secret, info, 32);
  const cek = await hkdf(salt, ikm, 'Content-Encoding: aes128gcm\0', 16);
  const nonce = await hkdf(salt, ikm, 'Content-Encoding: nonce\0', 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt']);
  const record = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce }, key, ciphertext));
  // 末尾の区切り 0x02 と、その前の詰め物 0x00 を外す
  let end = record.length - 1;
  expect(record[end]).toBe(2);
  while (end > 0 && record[end - 1] === 0) end--;
  return new TextDecoder().decode(record.slice(0, end));
}

async function newSubscriber() {
  const ua = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair;
  const auth = crypto.getRandomValues(new Uint8Array(new ArrayBuffer(16)));
  const p256dh = toBase64Url(await crypto.subtle.exportKey('raw', ua.publicKey));
  return { ua, auth, p256dh, authText: toBase64Url(auth) };
}

async function newVapidJwk(): Promise<string> {
  const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair;
  const { kty, crv, x, y, d } = await crypto.subtle.exportKey('jwk', pair.privateKey);
  return JSON.stringify({ kty, crv, x, y, d });
}

describe('encryptPayload（RFC 8291）', () => {
  it('RFC 8291 付録 A の例の値と同じ本文になる', async () => {
    const body = await encryptPayload(
      encoder.encode(RFC.plaintext),
      { p256dh: RFC.uaPublic, auth: RFC.authSecret },
      { localKeys: await ecdhPair(RFC.asPublic, RFC.asPrivate), salt: fromBase64Url(RFC.salt) },
    );
    expect(toBase64Url(body)).toBe(RFC.body);
  });

  it('RFC の例の本文を、端末の鍵で復号すると元の文に戻る', async () => {
    const text = await decrypt(fromBase64Url(RFC.body), await ecdhPair(RFC.uaPublic, RFC.uaPrivate), fromBase64Url(RFC.authSecret));
    expect(text).toBe(RFC.plaintext);
  });

  it('毎回ちがう鍵と salt で暗号化し、端末の鍵で元に戻せる（日本語も）', async () => {
    const s = await newSubscriber();
    const message = JSON.stringify({ title: '「保育園」準備OK', body: 'パパが準備OKにしました', path: '/', tag: 't' });
    const a = await encryptPayload(encoder.encode(message), { p256dh: s.p256dh, auth: s.authText });
    const b = await encryptPayload(encoder.encode(message), { p256dh: s.p256dh, auth: s.authText });
    expect(toBase64Url(a)).not.toBe(toBase64Url(b));
    expect(await decrypt(a, s.ua, s.auth)).toBe(message);
    expect(await decrypt(b, s.ua, s.auth)).toBe(message);
  });

  it('端末の鍵の形が違えば TypeError、大きすぎる中身は RangeError', async () => {
    const s = await newSubscriber();
    await expect(encryptPayload(encoder.encode('x'), { p256dh: s.p256dh.slice(0, 40), auth: s.authText })).rejects.toThrow(TypeError);
    await expect(encryptPayload(encoder.encode('x'), { p256dh: s.p256dh, auth: 'AAAA' })).rejects.toThrow(TypeError);
    await expect(encryptPayload(encoder.encode('x'.repeat(4096)), { p256dh: s.p256dh, auth: s.authText })).rejects.toThrow(RangeError);
  });
});

describe('importVapidKeys', () => {
  it('JWK の JSON から署名の鍵と公開鍵（0x04 || x || y の base64url）を作る', async () => {
    const text = await newVapidJwk();
    const { x, y } = JSON.parse(text) as { x: string; y: string };
    const keys = await importVapidKeys(text);
    expect(keys.publicKey).toHaveLength(87);
    expect(keys.publicKey).toBe(toBase64Url(new Uint8Array([4, ...fromBase64Url(x), ...fromBase64Url(y)])));
  });

  it('形が違えば VapidKeyError（値はエラーの文に入れない）', async () => {
    const good = JSON.parse(await newVapidJwk()) as Record<string, string>;
    for (const bad of [
      'not json',
      'null',
      JSON.stringify({ ...good, crv: 'P-384' }),
      JSON.stringify({ ...good, kty: 'RSA' }),
      JSON.stringify({ ...good, d: undefined }),
      JSON.stringify({ ...good, d: 'short' }),
      // 曲線の上に無い点
      JSON.stringify({ ...good, x: good.y, y: good.x }),
    ]) {
      const error = await importVapidKeys(bad).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(VapidKeyError);
      expect(String((error as Error).message)).not.toContain(good.d);
    }
  });
});

describe('vapidJwt（RFC 8292）', () => {
  it('送り先のオリジン・12時間後の期限・連絡先を ES256 で署名する', async () => {
    const text = await newVapidJwk();
    const keys = await importVapidKeys(text);
    const now = new Date('2026-12-12T11:30:00Z');
    const jwt = await vapidJwt('https://web.push.apple.com/QGuQyavXutnMH5c1xWJ1Ea2bYj', keys, 'https://example.github.io/app/', now);
    const [h, c, s] = jwt.split('.') as [string, string, string];
    expect(JSON.parse(new TextDecoder().decode(fromBase64Url(h)))).toEqual({ typ: 'JWT', alg: 'ES256' });
    expect(JSON.parse(new TextDecoder().decode(fromBase64Url(c)))).toEqual({
      aud: 'https://web.push.apple.com',
      exp: now.getTime() / 1000 + VAPID_JWT_TTL_SECONDS,
      sub: 'https://example.github.io/app/',
    });
    const verifyKey = await crypto.subtle.importKey('raw', fromBase64Url(keys.publicKey), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    const ok = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, verifyKey, fromBase64Url(s), encoder.encode(`${h}.${c}`));
    expect(ok).toBe(true);
  });
});

describe('sendPush', () => {
  const message: PushMessage = { title: '通知のテスト', body: 'この端末に通知が届きます。', path: '/', tag: 'test' };
  const now = new Date('2026-12-12T11:30:00Z');

  async function setUp(status: number | 'throw', body: string | null = null) {
    const s = await newSubscriber();
    const keys = await importVapidKeys(await newVapidJwk());
    const target: PushTarget = { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', p256dh: s.p256dh, auth: s.authText };
    const calls: { url: string; init: RequestInit }[] = [];
    const fetchImpl = async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      if (status === 'throw') throw new TypeError('network');
      return new Response(body, { status });
    };
    return { s, keys, target, calls, fetchImpl };
  }

  it('暗号化した中身を VAPID の印・TTL を付けて送り、201 なら sent', async () => {
    const { s, keys, target, calls, fetchImpl } = await setUp(201);
    const result = await sendPush(fetchImpl, target, message, keys, 'https://example.github.io/app/', { ttlSeconds: 600, now });
    expect(result).toEqual({ kind: 'sent' });
    expect(calls).toHaveLength(1);
    const { url, init } = calls[0] as { url: string; init: RequestInit };
    expect(url).toBe(target.endpoint);
    expect(init.method).toBe('POST');
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toMatch(new RegExp(`^vapid t=[\\w-]+\\.[\\w-]+\\.[\\w-]+, k=${keys.publicKey}$`, 'u'));
    expect(headers['Content-Encoding']).toBe('aes128gcm');
    expect(headers.TTL).toBe('600');
    // 端末の鍵で復号すると中身の JSON に戻る
    expect(JSON.parse(await decrypt(init.body as Uint8Array<ArrayBuffer>, s.ua, s.auth))).toEqual(message);
  });

  it('404・410 は gone（購読が無くなっている）、ほかの失敗・通信の失敗は failed', async () => {
    for (const [status, expected] of [
      [404, { kind: 'gone', status: 404 }],
      [410, { kind: 'gone', status: 410 }],
      [429, { kind: 'failed', status: 429 }],
      [500, { kind: 'failed', status: 500 }],
      ['throw', { kind: 'failed', status: null }],
    ] as const) {
      const { keys, target, fetchImpl } = await setUp(status);
      expect(await sendPush(fetchImpl, target, message, keys, 'https://example.github.io/app/', { ttlSeconds: 600, now })).toEqual(expected);
    }
  });

  it('断られたら、理由の印（JSON の reason が英字だけのとき）を読む。ほかの文は読まない', async () => {
    for (const [body, expected] of [
      ['{"reason":"BadJwtToken"}', { kind: 'failed', status: 403, reason: 'BadJwtToken' }],
      ['{"reason":"Bad token: secret detail"}', { kind: 'failed', status: 403 }],
      ['{"reason":"' + 'A'.repeat(31) + '"}', { kind: 'failed', status: 403 }],
      ['{"reason":1}', { kind: 'failed', status: 403 }],
      ['["BadJwtToken"]', { kind: 'failed', status: 403 }],
      ['the key in the authorization header is not valid', { kind: 'failed', status: 403 }],
      [JSON.stringify({ reason: 'BadJwtToken', padding: 'x'.repeat(2000) }), { kind: 'failed', status: 403 }],
      [null, { kind: 'failed', status: 403 }],
    ] as const) {
      const { keys, target, fetchImpl } = await setUp(403, body);
      expect(await sendPush(fetchImpl, target, message, keys, 'https://example.github.io/app/', { ttlSeconds: 600, now })).toEqual(expected);
    }
  });

  it('既知のプッシュサービスでない送り先・形の違う鍵には送らない', async () => {
    const { keys, target, calls, fetchImpl } = await setUp(201);
    for (const t of [
      { ...target, endpoint: 'https://evil.example.com/push' },
      { ...target, endpoint: 'http://fcm.googleapis.com/fcm/send/abc' },
      { ...target, p256dh: 'AAAA' },
    ]) {
      expect(await sendPush(fetchImpl, t, message, keys, 'https://example.github.io/app/', { ttlSeconds: 600, now })).toEqual({
        kind: 'failed',
        status: null,
      });
    }
    expect(calls).toHaveLength(0);
  });
});
