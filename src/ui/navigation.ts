import { useNavigate, useLocation } from 'react-router';
import type { BackupSummary } from '../application/backup/BackupContents';

/** 画面遷移のときに付ける state */
export interface NavState {
  /** アプリ内のリンクで進んで来た。「戻る」で履歴を1つ戻ってよい */
  canGoBack?: boolean;
  /**
   * 親画面以外から来た（例: リスト作成 → 持ち物編集）。「戻る」で親画面に置き換える。
   * 置き換えた親画面の下には元の画面があるので、親画面からは履歴を戻れる。
   */
  replaceWithParent?: boolean;
  /** バックアップから復元したもの（一覧画面で知らせる。design.md 5.21） */
  restored?: BackupSummary;
  /** 複製元のリスト名（複製してできたリストのチェック画面で知らせる。design.md 5.5） */
  duplicatedFrom?: string;
  /** 登録情報の知らせ（S8 で出す）。deleted: 開いていた資料が削除された */
  infoNotice?: 'deleted';
}
export const FORWARD: NavState = { canGoBack: true };

/**
 * 左上の「戻る」など。アプリ内で進んで来たなら履歴を戻り（iOS の端スワイプと同じ動き）、
 * URL を直接開いたときなど戻り先がなければ親の画面に置き換える。
 */
export function useGoBack(parent: string): () => void {
  const navigate = useNavigate();
  const location = useLocation();
  const state = location.state as NavState | null;
  return () => {
    if (state?.replaceWithParent) void navigate(parent, { replace: true, state: FORWARD });
    else if (state?.canGoBack) void navigate(-1);
    else void navigate(parent, { replace: true });
  };
}
