/** 「この端末のリストを共有に移す」の案内の状態（design.md 9.11） */
export type LocalUploadState = { status: 'none' } | { status: 'done' | 'dismissed'; at: Date };

/**
 * 実装は infrastructure/LocalUploadStateStorage（localStorage）。読めなければ { status: 'none' } を返す。
 * 記録はアカウント（Supabase Auth のユーザー ID）ごと。同じ端末で別のアカウントが世帯を作ったときにも案内を出すため
 */
export interface LocalUploadStateStore {
  load(userId: string): LocalUploadState;
  save(userId: string, state: LocalUploadState): void;
}
