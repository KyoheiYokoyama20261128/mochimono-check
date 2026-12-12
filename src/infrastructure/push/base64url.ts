/**
 * base64url（RFC 4648 5章。= なし）。Web Push の鍵・購読の値の受け渡しに使う（design.md 5.17）。
 * ブラウザ・Cloudflare Workers・Node の btoa / atob だけを使う（中継サーバーからも import する）
 */
export function toBase64Url(data: ArrayBuffer | Uint8Array): string {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/gu, '-').replace(/\//gu, '_').replace(/=+$/u, '');
}

/** base64url（= があってもなくてもよい）をバイト列に。形が違えば TypeError */
export function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  if (!/^[A-Za-z0-9_-]*={0,2}$/u.test(text)) throw new TypeError('base64url の形ではありません');
  const base64 = text.replace(/-/gu, '+').replace(/_/gu, '/').replace(/=+$/u, '');
  if (base64.length % 4 === 1) throw new TypeError('base64url の長さが不正です');
  const binary = atob(base64 + '='.repeat((4 - (base64.length % 4)) % 4));
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
