import type { LocalUploadState, LocalUploadStateStore } from '../application/household/LocalUploadStateStore';
import type { Clock } from '../domain/shared/Clock';
import type { IdGenerator } from '../domain/shared/IdGenerator';

/** テスト用: 手動で進められる時計 */
export class FixedClock implements Clock {
  constructor(private current: Date) {}
  now(): Date {
    return new Date(this.current.getTime());
  }
  set(date: Date): void {
    this.current = date;
  }
  advanceMinutes(minutes: number): void {
    this.current = new Date(this.current.getTime() + minutes * 60_000);
  }
}

/** テスト用: "prefix-1", "prefix-2", ... を返す */
export class SequentialIdGenerator implements IdGenerator {
  private n = 0;
  constructor(private readonly prefix = 'id') {}
  generate(): string {
    this.n += 1;
    return `${this.prefix}-${this.n}`;
  }
}

/** テスト用: メモリに持つ LocalUploadStateStore */
/** アカウントごとの記録。コンストラクタの state は初期状態として userId（既定 'user-1'）に入る */
export class InMemoryLocalUploadStateStore implements LocalUploadStateStore {
  readonly saved: { userId: string; state: LocalUploadState }[] = [];
  private readonly states = new Map<string, LocalUploadState>();
  constructor(state: LocalUploadState = { status: 'none' }, userId = 'user-1') {
    this.states.set(userId, state);
  }
  load(userId: string): LocalUploadState {
    return this.states.get(userId) ?? { status: 'none' };
  }
  save(userId: string, state: LocalUploadState): void {
    this.states.set(userId, state);
    this.saved.push({ userId, state });
  }
}
