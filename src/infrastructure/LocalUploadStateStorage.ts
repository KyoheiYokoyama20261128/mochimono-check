import type { LocalUploadState, LocalUploadStateStore } from '../application/household/LocalUploadStateStore';

/** 「この端末のリストを共有に移す」の案内の状態を保存するキー（design.md 9.9） */
export const LOCAL_UPLOAD_STATE_KEY = 'mochimono-check:local-upload';

export type UploadStateStorageLike = Pick<Storage, 'getItem' | 'setItem'>;

/** localStorage に {"status":"done","at":"<ISO>"} の形で保存する。読めなければ { status: 'none' } */
export class LocalUploadStateStorage implements LocalUploadStateStore {
  constructor(
    private readonly storage: UploadStateStorageLike,
    private readonly logger: Pick<Console, 'warn'> = console,
  ) {}

  load(): LocalUploadState {
    try {
      const raw = this.storage.getItem(LOCAL_UPLOAD_STATE_KEY);
      if (raw === null) return { status: 'none' };
      const value: unknown = JSON.parse(raw);
      if (typeof value !== 'object' || value === null) return { status: 'none' };
      const { status, at } = value as Record<string, unknown>;
      if ((status !== 'done' && status !== 'dismissed') || typeof at !== 'string') return { status: 'none' };
      const date = new Date(at);
      if (Number.isNaN(date.getTime())) return { status: 'none' };
      return { status, at: date };
    } catch {
      return { status: 'none' };
    }
  }

  save(state: LocalUploadState): void {
    // 保存できなくても（プライベートブラウズの容量制限など）操作自体は成功しているので、警告だけにする
    try {
      const value = state.status === 'none' ? { status: 'none' } : { status: state.status, at: state.at.toISOString() };
      this.storage.setItem(LOCAL_UPLOAD_STATE_KEY, JSON.stringify(value));
    } catch (e) {
      this.logger.warn('[mochimono-check] 共有に移した記録を保存できませんでした', e);
    }
  }
}
