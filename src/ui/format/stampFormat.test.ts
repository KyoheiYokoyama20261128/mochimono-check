import { describe, expect, it } from 'vitest';
import { stampMilestoneMessage } from './stampFormat';

describe('stampMilestoneMessage（design.md 5.15）', () => {
  it('お祝いの日は「スタンプ 10こ たまったよ！」、ほかは null', () => {
    expect(stampMilestoneMessage(10)).toBe('スタンプ 10こ たまったよ！');
    expect(stampMilestoneMessage(20)).toBe('スタンプ 20こ たまったよ！');
    expect(stampMilestoneMessage(null)).toBeNull();
  });
});
