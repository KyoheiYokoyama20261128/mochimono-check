import { isPushEndpoint, type PushMessage } from '../../contract/push';
import { fromBase64Url, toBase64Url } from '../../src/infrastructure/push/base64url';
import type { FetchLike } from './gemini';

/**
 * Web Push（design.md 5.17）。WebCrypto だけで作る（外部のライブラリは使わない）。
 * - 中身の暗号化: RFC 8291（Content-Encoding: aes128gcm、RFC 8188）
 * - 送る元の証明: RFC 8292（VAPID。ES256 の JWT）
 * 秘密鍵・中身はログに出さない
 */

/** 送る元の鍵（VAPID）。privateKey は署名だけに使う */
export interface VapidKeys {
  privateKey: CryptoKey;
  /** 公開鍵（P-256 の非圧縮 65 バイト、base64url） */
  publicKey: string;
}

/** 端末の購読（push_subscriptions の行） */
export interface PushTarget {
  endpoint: string;
  /** 端末の公開鍵（P-256 の非圧縮 65 バイト、base64url） */
  p256dh: string;
  /** 端末の認証の値（16 バイト、base64url） */
  auth: string;
}

/**
 * 送った結果。gone は購読が無くなっている（404・410。記録を消す）。
 * failed の reason は、プッシュサービスが断った理由の印（Apple の BadJwtToken など。英字だけ）
 */
export type PushResult =
  | { kind: 'sent' }
  | { kind: 'gone'; status: number }
  | { kind: 'failed'; status: number | null; reason?: string };

/** 鍵の文字列（JWK の JSON）が正しくない */
export class VapidKeyError extends Error {
  constructor() {
    super('VAPID_PRIVATE_KEY の形が正しくありません');
    this.name = 'VapidKeyError';
  }
}

const KEY_PART = /^[A-Za-z0-9_-]{43}$/u;
/** 1レコードの大きさ（RFC 8188 の rs）。中身は小さいので1レコードに収める */
const RECORD_SIZE = 4096;
/** JWT の有効期限（RFC 8292 は 24 時間以内） */
export const VAPID_JWT_TTL_SECONDS = 12 * 60 * 60;
/** プッシュサービスへの送信の待ち時間 */
export const PUSH_SEND_TIMEOUT_MS = 8_000;
/** 断った理由を読む本文の大きさの上限（Apple は {"reason":"BadJwtToken"} のような小さな JSON） */
const REJECTION_BODY_MAX_BYTES = 1024;
/** 断った理由の印の形（英字だけ。決まった印だけを残し、ほかの文は読まない） */
const REJECTION_REASON = /^[A-Za-z]{1,30}$/u;

const encoder = new TextEncoder();

function concat(...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(new ArrayBuffer(parts.reduce((n, p) => n + p.byteLength, 0)));
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.byteLength;
  }
  return out;
}

/** 鍵の組（JWK の JSON。端末の［通知の鍵を作る］が作る）を読む。形が違えば VapidKeyError */
export async function importVapidKeys(jwkText: string): Promise<VapidKeys> {
  let jwk: unknown;
  try {
    jwk = JSON.parse(jwkText);
  } catch {
    throw new VapidKeyError();
  }
  if (typeof jwk !== 'object' || jwk === null) throw new VapidKeyError();
  const { kty, crv, x, y, d } = jwk as Record<string, unknown>;
  if (kty !== 'EC' || crv !== 'P-256') throw new VapidKeyError();
  if (typeof x !== 'string' || typeof y !== 'string' || typeof d !== 'string') throw new VapidKeyError();
  if (!KEY_PART.test(x) || !KEY_PART.test(y) || !KEY_PART.test(d)) throw new VapidKeyError();
  let privateKey: CryptoKey;
  try {
    privateKey = await crypto.subtle.importKey('jwk', { kty, crv, x, y, d }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  } catch {
    throw new VapidKeyError();
  }
  return { privateKey, publicKey: toBase64Url(concat(new Uint8Array([4]), fromBase64Url(x), fromBase64Url(y))) };
}

/** VAPID の JWT（ES256）。aud は送り先のオリジン、sub は送る元の連絡先（https の URL か mailto:） */
export async function vapidJwt(endpoint: string, keys: VapidKeys, subject: string, now: Date): Promise<string> {
  const header = toBase64Url(encoder.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claims = {
    aud: new URL(endpoint).origin,
    exp: Math.floor(now.getTime() / 1000) + VAPID_JWT_TTL_SECONDS,
    sub: subject,
  };
  const body = toBase64Url(encoder.encode(JSON.stringify(claims)));
  const input = `${header}.${body}`;
  // WebCrypto の ECDSA の署名は r||s の 64 バイト（JWS の ES256 と同じ形）
  const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, keys.privateKey, encoder.encode(input));
  return `${input}.${toBase64Url(signature)}`;
}

async function hkdf(salt: Uint8Array<ArrayBuffer>, ikm: Uint8Array<ArrayBuffer>, info: Uint8Array<ArrayBuffer>, bytes: number): Promise<Uint8Array<ArrayBuffer>> {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, bytes * 8));
}

/** テストで決まった値を使うための差し替え（RFC 8291 の例の値の確かめ） */
export interface EncryptOptions {
  /** 送る側の使い捨ての鍵（ECDH P-256） */
  localKeys?: CryptoKeyPair;
  /** 16 バイト */
  salt?: Uint8Array<ArrayBuffer>;
}

/**
 * 中身を端末の鍵で暗号化する（RFC 8291 3章・4章）。戻り値は本文（ヘッダー salt・rs・keyid と暗号文）。
 * 端末の鍵の形が違えば TypeError
 */
export async function encryptPayload(
  plaintext: Uint8Array<ArrayBuffer>,
  target: Pick<PushTarget, 'p256dh' | 'auth'>,
  options: EncryptOptions = {},
): Promise<Uint8Array<ArrayBuffer>> {
  const uaPublic = fromBase64Url(target.p256dh);
  const authSecret = fromBase64Url(target.auth);
  if (uaPublic.byteLength !== 65 || uaPublic[0] !== 4) throw new TypeError('p256dh の形が正しくありません');
  if (authSecret.byteLength !== 16) throw new TypeError('auth の形が正しくありません');
  const uaKey = await crypto.subtle.importKey('raw', uaPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const local =
    options.localKeys ?? ((await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair);
  const asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', local.publicKey));
  const ecdhSecret = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, local.privateKey, 256));
  // IKM = HKDF(auth_secret, ecdh_secret, "WebPush: info" || 0x00 || ua_public || as_public, 32)
  const keyInfo = concat(encoder.encode('WebPush: info\0'), uaPublic, asPublic);
  const ikm = await hkdf(authSecret, ecdhSecret, keyInfo, 32);
  const salt = options.salt ?? crypto.getRandomValues(new Uint8Array(new ArrayBuffer(16)));
  if (salt.byteLength !== 16) throw new TypeError('salt は 16 バイトです');
  const cek = await hkdf(salt, ikm, encoder.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, encoder.encode('Content-Encoding: nonce\0'), 12);
  // 最後のレコードの区切り 0x02（詰め物なし）
  const record = concat(plaintext, new Uint8Array([2]));
  if (record.byteLength + 16 > RECORD_SIZE) throw new RangeError('通知の中身が大きすぎます');
  const aesKey = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aesKey, record));
  // ヘッダー: salt(16) || rs(4, big endian) || idlen(1) || keyid（送る側の公開鍵 65 バイト）
  const rs = new Uint8Array(4);
  new DataView(rs.buffer).setUint32(0, RECORD_SIZE);
  return concat(salt, rs, new Uint8Array([asPublic.byteLength]), asPublic, ciphertext);
}

export interface SendOptions {
  /** 端末に届けられないとき、プッシュサービスが持っておく秒数 */
  ttlSeconds: number;
  now: Date;
}

/**
 * 1台に送る。送り先が既知のプッシュサービスでなければ送らない（failed）。
 * 404・410 は gone（購読が無くなっている）。通信の失敗・時間切れは failed（status null）
 */
export async function sendPush(
  fetchImpl: FetchLike,
  target: PushTarget,
  message: PushMessage,
  keys: VapidKeys,
  subject: string,
  options: SendOptions,
): Promise<PushResult> {
  if (!isPushEndpoint(target.endpoint)) return { kind: 'failed', status: null };
  let body: Uint8Array<ArrayBuffer>;
  try {
    body = await encryptPayload(encoder.encode(JSON.stringify(message)), target);
  } catch {
    return { kind: 'failed', status: null };
  }
  const jwt = await vapidJwt(target.endpoint, keys, subject, options.now);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PUSH_SEND_TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetchImpl(target.endpoint, {
      method: 'POST',
      headers: {
        Authorization: `vapid t=${jwt}, k=${keys.publicKey}`,
        'Content-Encoding': 'aes128gcm',
        'Content-Type': 'application/octet-stream',
        TTL: String(options.ttlSeconds),
        Urgency: 'high',
      },
      body,
      signal: controller.signal,
    });
  } catch {
    return { kind: 'failed', status: null };
  } finally {
    clearTimeout(timer);
  }
  if (res.ok || res.status === 404 || res.status === 410) {
    // 本文は読まずに捨てる
    await res.body?.cancel().catch(() => undefined);
    return res.ok ? { kind: 'sent' } : { kind: 'gone', status: res.status };
  }
  // 断られたときだけ、理由の印（英字だけ）を読む。ほかの文は読まない・残さない
  const reason = await rejectionReason(res);
  return reason === null ? { kind: 'failed', status: res.status } : { kind: 'failed', status: res.status, reason };
}

/** プッシュサービスが断った理由の印（JSON の reason が英字だけのとき）。読めない・形が違えば null */
export async function rejectionReason(res: Response): Promise<string | null> {
  const text = await readCapped(res, REJECTION_BODY_MAX_BYTES);
  if (text === null) return null;
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return null;
  }
  const reason = typeof body === 'object' && body !== null && !Array.isArray(body) ? (body as { reason?: unknown }).reason : undefined;
  return typeof reason === 'string' && REJECTION_REASON.test(reason) ? reason : null;
}

/** 本文を上限まで読む。上限を超える・読めなければ null（残りは捨てる） */
async function readCapped(res: Response, maxBytes: number): Promise<string | null> {
  if (res.body === null) return null;
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return null;
      }
      chunks.push(value);
    }
  } catch {
    return null;
  }
  return new TextDecoder().decode(concat(...chunks));
}
