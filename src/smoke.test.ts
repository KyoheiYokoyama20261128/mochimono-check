import { describe, expect, it } from 'vitest';

describe('test environment', () => {
  it('runs in Asia/Tokyo', () => {
    expect(new Date('2026-01-01T00:00:00Z').getHours()).toBe(9);
  });
});
