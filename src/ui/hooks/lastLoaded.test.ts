import { describe, expect, it } from 'vitest';
import { LastLoaded } from './lastLoaded';

/** 読むたびに、あとから外から解決できる Promise を返す */
function deferred() {
  const pending: Array<{ resolve: (v: string) => void; reject: (e: unknown) => void }> = [];
  const read = () => new Promise<string>((resolve, reject) => pending.push({ resolve, reject }));
  return { read, pending };
}

describe('LastLoaded', () => {
  it('まだ読んでいなければ null、読めたらその値を覚える', async () => {
    const cache = new LastLoaded<object, string>();
    const service = {};
    expect(cache.peek(service)).toBeNull();
    await expect(cache.load(service, () => Promise.resolve('設定A'))).resolves.toBe('設定A');
    expect(cache.peek(service)).toBe('設定A');
  });

  it('読むもの（世帯のサービス）ごとに別々に覚える', async () => {
    const cache = new LastLoaded<object, string>();
    const a = {};
    const b = {};
    await cache.load(a, () => Promise.resolve('世帯A'));
    expect(cache.peek(b)).toBeNull();
    await cache.load(b, () => Promise.resolve('世帯B'));
    expect(cache.peek(a)).toBe('世帯A');
    expect(cache.peek(b)).toBe('世帯B');
  });

  it('読んだときと条件（variant）が違えば null', async () => {
    const cache = new LastLoaded<object, string>();
    const service = {};
    await cache.load(service, () => Promise.resolve('保育園の分'), '["保育園"]');
    expect(cache.peek(service, '["保育園"]')).toBe('保育園の分');
    expect(cache.peek(service, '["保育園","習い事"]')).toBeNull();
    expect(cache.peek(service)).toBeNull();
  });

  it('読めなかったときは前に読めた値のまま（エラーは呼んだ側に返す）', async () => {
    const cache = new LastLoaded<object, string>();
    const service = {};
    const { read, pending } = deferred();
    const first = cache.load(service, read);
    pending[0]!.resolve('前の値');
    await first;
    const second = cache.load(service, read);
    pending[1]!.reject(new Error('通信できません'));
    await expect(second).rejects.toThrow('通信できません');
    expect(cache.peek(service)).toBe('前の値');
  });

  it('古い読み込みがあとから届いても、新しく読んだ値を上書きしない', async () => {
    const cache = new LastLoaded<object, string>();
    const service = {};
    const { read, pending } = deferred();
    const older = cache.load(service, read);
    const newer = cache.load(service, read);
    pending[1]!.resolve('新しい値');
    await newer;
    pending[0]!.resolve('古い値');
    await expect(older).resolves.toBe('古い値');
    expect(cache.peek(service)).toBe('新しい値');
  });
});
