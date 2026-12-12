import { describe, expect, it } from 'vitest';
import { fromBase64Url, toBase64Url } from './base64url';

describe('base64url', () => {
  it('往復で同じバイト列になり、= と + / を使わない', () => {
    const bytes = new Uint8Array([0, 1, 2, 250, 251, 252, 253, 254, 255]);
    const text = toBase64Url(bytes);
    expect(text).toBe('AAEC-vv8_f7_');
    expect(fromBase64Url(text)).toEqual(bytes);
    expect(toBase64Url(new Uint8Array([1]).buffer)).toBe('AQ');
    expect(fromBase64Url('AQ==')).toEqual(new Uint8Array([1]));
    expect(toBase64Url(new Uint8Array())).toBe('');
  });

  it('形が違えば TypeError', () => {
    expect(() => fromBase64Url('a+b')).toThrow(TypeError);
    expect(() => fromBase64Url('abcde')).toThrow(TypeError);
  });
});
