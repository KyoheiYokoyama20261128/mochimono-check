import type { VapidKeyPair } from '../../application/push/PushService';
import { toBase64Url } from './base64url';

/**
 * 中継サーバーの通知の鍵（VAPID。P-256）の組を端末の中で作る（design.md 5.17）。どこにも送らない。
 * privateJwk は中継サーバーのシークレット VAPID_PRIVATE_KEY に登録する値（d・x・y だけの JWK）
 */
export async function generateVapidKeyPair(subtle: SubtleCrypto = globalThis.crypto.subtle): Promise<VapidKeyPair> {
  const pair = await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const jwk = await subtle.exportKey('jwk', pair.privateKey);
  const raw = await subtle.exportKey('raw', pair.publicKey);
  return {
    privateJwk: JSON.stringify({ kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y, d: jwk.d }),
    publicKey: toBase64Url(raw),
  };
}
