export type BodyResult = { ok: true; value: unknown } | { ok: false; reason: 'too_large' | 'bad_request' };

/**
 * 本文を上限付きで読む。Content-Length を先に確かめ、無い・偽りの場合も読みながら上限で打ち切る。
 * JSON でなければ bad_request
 */
export async function readJsonBody(request: Request, maxBytes: number): Promise<BodyResult> {
  const type = request.headers.get('Content-Type') ?? '';
  if (!/^application\/json\s*(;|$)/i.test(type)) return { ok: false, reason: 'bad_request' };
  const declared = request.headers.get('Content-Length');
  if (declared !== null) {
    const n = Number(declared);
    if (!Number.isFinite(n) || n < 0) return { ok: false, reason: 'bad_request' };
    if (n > maxBytes) return { ok: false, reason: 'too_large' };
  }
  if (request.body === null) return { ok: false, reason: 'bad_request' };
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      return { ok: false, reason: 'too_large' };
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    bytes.set(c, offset);
    offset += c.byteLength;
  }
  try {
    return { ok: true, value: JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) };
  } catch {
    return { ok: false, reason: 'bad_request' };
  }
}
