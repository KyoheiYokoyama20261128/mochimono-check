import type { LocalUploadState, LocalUploadStateStore } from '../application/household/LocalUploadStateStore';

/**
 * 「この端末のリストを共有に移す」の案内の状態を保存するキーの接頭辞（design.md 9.9）。
 * 実際のキーは `mochimono-check:local-upload:<ユーザー ID>`（アカウントごと）。接頭辞だけのキーは
 * 以前の版（端末で1つ）のもので、読まない
 */
export const LOCAL_UPLOAD_STATE_KEY = 'mochimono-check:local-upload';

export function localUploadStateKey(userId: string): string {
  return `${LOCAL_UPLOAD_STATE_KEY}:${userId}`;
}

export type UploadStateStorageLike = Pick<Storage, 'getItem' | 'setItem'>;

/** localStorage にアカウントごとに {"status":"done","at":"<ISO>"} の形で保存する。読めなければ { status: 'none' } */
export class LocalUploadStateStorage implements LocalUploadStateStore {
  constructor(
    private readonly storage: UploadStateStorageLike,
    private readonly logger: Pick<Console, 'warn'> = console,
  ) {}

  load(userId: string): LocalUploadState {
    try {
      const raw = this.storage.getItem(localUploadStateKey(userId));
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

  save(userId: string, state: LocalUploadState): void {
    // 保存できなくても（プライベートブラウズの容量制限など）操作自体は成功しているので、警告だけにする
    try {
      const value = state.status === 'none' ? { status: 'none' } : { status: state.status, at: state.at.toISOString() };
      this.storage.setItem(localUploadStateKey(userId), JSON.stringify(value));
    } catch (e) {
      this.logger.warn('[mochimono-check] 共有に移した記録を保存できませんでした', e);
    }
  }
}
