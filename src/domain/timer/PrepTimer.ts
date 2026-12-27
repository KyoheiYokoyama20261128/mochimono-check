import type { ChecklistId } from '../checklist/Checklist';
import { ValidationError } from '../checklist/errors';

/** したくタイマーで選べる時間（分。design.md 5.19・Q36） */
export const PREP_TIMER_MINUTES = [5, 10, 15] as const;
export type PrepTimerMinutes = (typeof PREP_TIMER_MINUTES)[number];

/** 駅に着いてから自動で消えるまで（ミリ秒） */
export const PREP_TIMER_KEEP_MS = 60 * 60 * 1000;

const MS_PER_MINUTE = 60 * 1000;

/**
 * したくタイマーの状態。
 * running = 走っている / arrived = 着いたが準備OKでない / inTime = 着くまでに準備OK / done = 着いたあとで準備OK
 */
export type PrepTimerState = 'running' | 'arrived' | 'inTime' | 'done';

export function isPrepTimerMinutes(value: unknown): value is PrepTimerMinutes {
  return (PREP_TIMER_MINUTES as readonly unknown[]).includes(value);
}

/** 動いている（または着いた）したくタイマー（値オブジェクト。design.md 5.19）。端末ごと */
export class PrepTimer {
  private constructor(
    readonly checklistId: ChecklistId,
    readonly startedAt: Date,
    readonly minutes: PrepTimerMinutes,
  ) {
    Object.freeze(this);
  }

  static start(checklistId: ChecklistId, minutes: PrepTimerMinutes, now: Date): PrepTimer {
    if (checklistId.length === 0) throw new ValidationError('リストの指定が不正です', 'checklistId');
    if (!isPrepTimerMinutes(minutes)) throw new ValidationError('タイマーの時間が不正です', 'minutes');
    if (Number.isNaN(now.getTime())) throw new ValidationError('タイマーを始めた時刻が不正です', 'startedAt');
    return new PrepTimer(checklistId, new Date(now.getTime()), minutes);
  }

  /** 駅に着く時刻 */
  get endsAt(): Date {
    return new Date(this.startedAt.getTime() + this.minutes * MS_PER_MINUTE);
  }

  /** どこまで進んだか（0 = 始めたところ、1 = 駅に着いた） */
  progress(now: Date): number {
    const elapsed = now.getTime() - this.startedAt.getTime();
    return Math.min(1, Math.max(0, elapsed / (this.minutes * MS_PER_MINUTE)));
  }

  /** 残りの分（切り上げ。着いていれば 0） */
  remainingMinutes(now: Date): number {
    return Math.max(0, Math.ceil((this.endsAt.getTime() - now.getTime()) / MS_PER_MINUTE));
  }

  /** いまの状態。readyAt は対象日に準備OKになった時刻（Checklist.readyAt。準備OKでなければ null） */
  state(now: Date, readyAt: Date | null): PrepTimerState {
    const end = this.endsAt.getTime();
    if (readyAt !== null) return readyAt.getTime() <= end ? 'inTime' : 'done';
    return now.getTime() < end ? 'running' : 'arrived';
  }

  /** もう出さないか（着いて1時間たった、または端末の時計が始めた時刻より前に戻された） */
  isExpired(now: Date): boolean {
    return now.getTime() < this.startedAt.getTime() || now.getTime() >= this.endsAt.getTime() + PREP_TIMER_KEEP_MS;
  }
}
