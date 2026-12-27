import { describe, expect, it } from 'vitest';
import { collectedText, stampMilestoneMessage } from './stampFormat';

describe('stampMilestoneMessage（design.md 5.15）', () => {
  it('お祝いの日は「スタンプ 10こ たまったよ！」、ほかは null', () => {
    expect(stampMilestoneMessage(10)).toBe('スタンプ 10こ たまったよ！');
    expect(stampMilestoneMessage(20)).toBe('スタンプ 20こ たまったよ！');
    expect(stampMilestoneMessage(null)).toBeNull();
  });
});

describe('collectedText（design.md 5.20）', () => {
  it('もらった回数と、次のメダルまであと何回か。金なら「きんに なったよ」', () => {
    expect(collectedText({ count: 1, next: { medal: 'silver', remaining: 2 } })).toBe('1かい もらったよ。あと 2かいで ぎん');
    expect(collectedText({ count: 5, next: null })).toBe('5かい もらったよ。きんに なったよ！');
  });
});
