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
export class InMemoryLocalUploadStateStore implements LocalUploadStateStore {
  readonly saved: LocalUploadState[] = [];
  constructor(private state: LocalUploadState = { status: 'none' }) {}
  load(): LocalUploadState {
    return this.state;
  }
  save(state: LocalUploadState): void {
    this.state = state;
    this.saved.push(state);
  }
}
