import type { VehicleKind } from '../../config/vehicles';
import type { PrepTimerMinutes, PrepTimerState } from '../../domain/timer/PrepTimer';

/** 「5ふん」「10ぷん」「15ふん」（子どもが読めるようにひらがな。design.md 5.19） */
export function minutesText(minutes: PrepTimerMinutes): string {
  return `${minutes}${fun(minutes)}`;
}

/** 分の読み（1〜15分。1・3・4・6・8・10 と 11・13・14 は「ぷん」） */
function fun(n: number): string {
  return [0, 1, 3, 4, 6, 8].includes(n % 10) ? 'ぷん' : 'ふん';
}

/** 着く所の呼び方（電車は駅、バスはバス停） */
export function stopName(kind: VehicleKind): string {
  return kind === 'bus' ? 'バスてい' : 'えき';
}

/** 帯の文。間に合わなくても責める文は出さない */
export function prepTimerText(state: PrepTimerState, remainingMinutes: number, kind: VehicleKind): string {
  switch (state) {
    case 'running':
      return remainingMinutes <= 1 ? 'あと すこし' : `あと ${remainingMinutes}${fun(remainingMinutes)}`;
    case 'arrived':
      return `${stopName(kind)}に ついたよ。あと すこし がんばろう`;
    case 'inTime':
      return 'まにあったね！';
    case 'done':
      return 'じゅんび できたね！';
  }
}
