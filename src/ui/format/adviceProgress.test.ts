import { describe, expect, it } from 'vitest';
import { adviceProgressRatio, adviceStepLabel, adviceWaitText } from './adviceProgress';

describe('adviceProgressRatio', () => {
  it('段階ごとに伸びる', () => {
    const ai = true;
    const r = (phase: 'collecting' | 'weather' | 'writing' | 'saving', ms = 0) => adviceProgressRatio({ phase, ai }, ms, 8);
    expect(r('collecting')).toBeLessThan(r('weather'));
    expect(r('weather')).toBeLessThan(r('writing'));
    expect(r('writing', 60_000)).toBeLessThan(r('saving'));
  });

  it('AI の作成中は時間とともに伸び、9割を超えない', () => {
    const at = (ms: number) => adviceProgressRatio({ phase: 'writing', ai: true }, ms, 8);
    expect(at(0)).toBeCloseTo(0.25);
    expect(at(4000)).toBeGreaterThan(at(0));
    expect(at(8000)).toBeGreaterThan(at(4000));
    expect(at(8000)).toBeGreaterThan(0.7);
    expect(at(600_000)).toBeLessThanOrEqual(0.9);
  });

  it('ルールで作るときは時間に関係なく一定', () => {
    expect(adviceProgressRatio({ phase: 'writing', ai: false }, 0, 8)).toBe(adviceProgressRatio({ phase: 'writing', ai: false }, 9000, 8));
  });
});

describe('adviceWaitText', () => {
  it('ふだんの時間までは目安、過ぎたら最大の時間と切り替えを伝える', () => {
    expect(adviceWaitText(3_400, 8, 25)).toBe('ふだん8秒ほどで出てきます（3秒経過）');
    expect(adviceWaitText(12_000, 8, 25)).toBe('時間がかかっています（12秒経過）。最大25秒ほどで、間に合わなければ天気からのアドバイスに切り替えます');
  });
});

it('adviceStepLabel', () => {
  expect(adviceStepLabel('writing', true)).toBe('AI がアドバイスを作成');
  expect(adviceStepLabel('writing', false)).toBe('アドバイスを作成');
});
