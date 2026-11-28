/** 「この端末のリストを共有に移す」の案内の状態（design.md 9.11） */
export type LocalUploadState = { status: 'none' } | { status: 'done' | 'dismissed'; at: Date };

/** 実装は infrastructure/LocalUploadStateStorage（localStorage）。読めなければ { status: 'none' } を返す */
export interface LocalUploadStateStore {
  load(): LocalUploadState;
  save(state: LocalUploadState): void;
}
