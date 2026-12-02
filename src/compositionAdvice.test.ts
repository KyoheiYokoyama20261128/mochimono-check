import { describe, expect, it } from 'vitest';
import { isRelayUrl, relayFromUrl } from './compositionAdvice';

describe('relayFromUrl', () => {
  it('未設定・空なら null', () => {
    expect(relayFromUrl(undefined)).toBeNull();
    expect(relayFromUrl('  ')).toBeNull();
  });

  it('https（開発時の localhost は http も）だけ使う', () => {
    expect(isRelayUrl('https://mochimono-relay.example.workers.dev')).toBe(true);
    expect(isRelayUrl('http://localhost:8787')).toBe(true);
    expect(isRelayUrl('http://relay.example')).toBe(false);
    expect(isRelayUrl('relay.example')).toBe(false);
    expect(relayFromUrl('https://relay.example')).not.toBeNull();
  });
});
