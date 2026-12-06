import { describe, expect, it } from 'vitest';
import { AdviceSettings } from '../../domain/advice/AdviceSettings';
import { loadAdviceSettings, peekAdviceSettings, type AdviceSettingsSource } from './adviceSettingsCache';

const NOW = new Date('2026-12-06T06:23:00Z');
const defaults = AdviceSettings.defaults();
const changed = defaults.withAdviceEnabled('list-1', false, null, NOW);

/** load を呼ぶたびに、あとから外から解決できる Promise を返す */
function deferredSource() {
  const pending: Array<{ resolve: (s: AdviceSettings) => void; reject: (e: unknown) => void }> = [];
  const source: AdviceSettingsSource = {
    load: () => new Promise((resolve, reject) => pending.push({ resolve, reject })),
  };
  return { source, pending };
}

describe('adviceSettingsCache', () => {
  it('まだ読んでいなければ null、読めたらその設定を覚える', async () => {
    const source: AdviceSettingsSource = { load: () => Promise.resolve(changed) };
    expect(peekAdviceSettings(source)).toBeNull();
    await expect(loadAdviceSettings(source)).resolves.toBe(changed);
    expect(peekAdviceSettings(source)).toBe(changed);
  });

  it('設定を読むもの（世帯のサービス）ごとに別々に覚える', async () => {
    const a: AdviceSettingsSource = { load: () => Promise.resolve(changed) };
    const b: AdviceSettingsSource = { load: () => Promise.resolve(defaults) };
    await loadAdviceSettings(a);
    expect(peekAdviceSettings(b)).toBeNull();
    await loadAdviceSettings(b);
    expect(peekAdviceSettings(a)).toBe(changed);
    expect(peekAdviceSettings(b)).toBe(defaults);
  });

  it('読めなかったときは前に読めた設定のまま（エラーは呼んだ側に返す）', async () => {
    const { source, pending } = deferredSource();
    const first = loadAdviceSettings(source);
    pending[0]!.resolve(changed);
    await first;
    const second = loadAdviceSettings(source);
    pending[1]!.reject(new Error('通信できません'));
    await expect(second).rejects.toThrow('通信できません');
    expect(peekAdviceSettings(source)).toBe(changed);
  });

  it('古い読み込みがあとから届いても、新しく読んだ設定を上書きしない', async () => {
    const { source, pending } = deferredSource();
    const older = loadAdviceSettings(source);
    const newer = loadAdviceSettings(source);
    pending[1]!.resolve(changed);
    await newer;
    pending[0]!.resolve(defaults);
    await expect(older).resolves.toBe(defaults);
    expect(peekAdviceSettings(source)).toBe(changed);
  });
});
