import { describe, expect, it } from 'vitest';
import { isNotReadyTime } from '../../domain/notification/NotificationSettings';
import { NOT_READY_TIME_OPTIONS } from './notificationTimes';

describe('NOT_READY_TIME_OPTIONS', () => {
  it('6:00〜23:30 の30分刻みで、どれも保存できる時刻', () => {
    expect(NOT_READY_TIME_OPTIONS[0]).toBe('06:00');
    expect(NOT_READY_TIME_OPTIONS.at(-1)).toBe('23:30');
    expect(NOT_READY_TIME_OPTIONS).toContain('20:30');
    expect(NOT_READY_TIME_OPTIONS.every(isNotReadyTime)).toBe(true);
  });
});
