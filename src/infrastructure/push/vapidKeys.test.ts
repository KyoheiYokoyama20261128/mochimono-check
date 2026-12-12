import { describe, expect, it } from 'vitest';
import { fromBase64Url } from './base64url';
import { generateVapidKeyPair } from './vapidKeys';

describe('generateVapidKeyPair（design.md 5.17）', () => {
  it('P-256 の鍵の組を作り、公開鍵（65 バイト）は秘密鍵の x・y と同じ', async () => {
    const pair = await generateVapidKeyPair();
    const jwk = JSON.parse(pair.privateJwk) as Record<string, string>;
    expect(Object.keys(jwk).sort()).toEqual(['crv', 'd', 'kty', 'x', 'y']);
    expect(jwk.kty).toBe('EC');
    expect(jwk.crv).toBe('P-256');
    const raw = fromBase64Url(pair.publicKey);
    expect(raw.length).toBe(65);
    expect(raw[0]).toBe(4);
    expect(raw.slice(1, 33)).toEqual(fromBase64Url(jwk.x!));
    expect(raw.slice(33)).toEqual(fromBase64Url(jwk.y!));
    // 作った秘密鍵で署名し、公開鍵で確かめられる
    const subtle = globalThis.crypto.subtle;
    const priv = await subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
    const pub = await subtle.importKey('raw', raw, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    const data = new TextEncoder().encode('test');
    const sig = await subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, priv, data);
    expect(await subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pub, sig, data)).toBe(true);
  });

  it('作るたびに違う鍵', async () => {
    const [a, b] = await Promise.all([generateVapidKeyPair(), generateVapidKeyPair()]);
    expect(a.publicKey).not.toBe(b.publicKey);
  });
});
