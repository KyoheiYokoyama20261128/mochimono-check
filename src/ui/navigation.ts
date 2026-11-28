import { useNavigate, useLocation } from 'react-router';

/** 画面内のリンクで進んだときに付ける state。「戻る」で履歴を1つ戻ってよい印 */
export interface NavState {
  canGoBack?: boolean;
}
export const FORWARD: NavState = { canGoBack: true };

/**
 * 左上の「戻る」。アプリ内で進んで来たなら履歴を戻り（iOS の端スワイプと同じ動き）、
 * URL を直接開いたときなど戻り先がなければ親の画面に置き換える。
 */
export function useGoBack(parent: string): () => void {
  const navigate = useNavigate();
  const location = useLocation();
  const canGoBack = (location.state as NavState | null)?.canGoBack === true;
  return () => {
    if (canGoBack) void navigate(-1);
    else void navigate(parent, { replace: true });
  };
}
