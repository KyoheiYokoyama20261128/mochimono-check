import type { PrepTimerStore } from '../../application/PrepTimerStore';
import { isPrepTimerMinutes, PrepTimer, type PrepTimerMinutes } from '../../domain/timer/PrepTimer';
import type { FlagStorageLike } from '../motion/LocalFlagStore';

/** したくタイマー（端末ごと。design.md 5.19） */
export const PREP_TIMER_KEY = 'mochimono-check:prep-timer';
const SCHEMA_VERSION = 1;

interface Saved {
  timer: PrepTimer | null;
  lastMinutes: PrepTimerMinutes | null;
}

const EMPTY: Saved = { timer: null, lastMinutes: null };

/** したくタイマーを localStorage に保存する。壊れていれば無しとして扱う（一時的な遊びなので、次に始めたときに書き直す） */
export class LocalPrepTimerStore implements PrepTimerStore {
  private cached: Saved | null = null;

  constructor(
    private readonly storage: FlagStorageLike | null,
    private readonly logger: Pick<Console, 'warn'> = console,
  ) {}

  current(): PrepTimer | null {
    return this.load().timer;
  }

  lastMinutes(): PrepTimerMinutes | null {
    return this.load().lastMinutes;
  }

  start(timer: PrepTimer): void {
    this.save({ timer, lastMinutes: timer.minutes });
  }

  clear(): void {
    this.save({ timer: null, lastMinutes: this.lastMinutes() });
  }

  private load(): Saved {
    this.cached ??= this.read();
    return this.cached;
  }

  private save(next: Saved): void {
    this.cached = next;
    const { timer, lastMinutes } = next;
    try {
      this.storage?.setItem(
        PREP_TIMER_KEY,
        JSON.stringify({
          schemaVersion: SCHEMA_VERSION,
          timer: timer && { checklistId: timer.checklistId, startedAt: timer.startedAt.toISOString(), minutes: timer.minutes },
          lastMinutes,
        }),
      );
    } catch (e) {
      this.logger.warn('[mochimono-check] したくタイマーを保存できませんでした', e);
    }
  }

  private read(): Saved {
    try {
      const text = this.storage?.getItem(PREP_TIMER_KEY) ?? null;
      if (text === null) return EMPTY;
      const root = JSON.parse(text) as { schemaVersion?: unknown; timer?: unknown; lastMinutes?: unknown } | null;
      if (root === null || root.schemaVersion !== SCHEMA_VERSION) return EMPTY;
      return { timer: timerFrom(root.timer), lastMinutes: isPrepTimerMinutes(root.lastMinutes) ? root.lastMinutes : null };
    } catch {
      return EMPTY;
    }
  }
}

function timerFrom(value: unknown): PrepTimer | null {
  if (typeof value !== 'object' || value === null) return null;
  const { checklistId, startedAt, minutes } = value as Record<string, unknown>;
  if (typeof checklistId !== 'string' || typeof startedAt !== 'string' || !isPrepTimerMinutes(minutes)) return null;
  const at = new Date(startedAt);
  return checklistId === '' || Number.isNaN(at.getTime()) ? null : PrepTimer.start(checklistId, minutes, at);
}
