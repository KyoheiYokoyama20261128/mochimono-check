import { useLayoutEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import type { Checklist, ChecklistId } from '../../domain/checklist/Checklist';
import type { NavState } from '../navigation';
import type { LoadState } from './useChecklists';

/**
 * リストの画面（S2〜S4）で、表示中のリストがなくなったら一覧へ置き換える。戻り値が true の間は移動中。
 * - 表示していたリストが削除された（この画面の削除操作・別タブ・第2段階ではパートナーの操作）
 * - アプリ内で進んで来た履歴（「戻る」で戻った、削除後の画面など）のリストがもうない
 * URL を直接開いて見つからないときだけは「このリストは見つかりません」を見せる。
 */
export function useLeaveWhenListGone(id: ChecklistId, state: LoadState<Checklist | null>): boolean {
  const navigate = useNavigate();
  const navState = useLocation().state as NavState | null;
  const [loadedId, setLoadedId] = useState<ChecklistId | null>(null);

  // 一度でも表示できたリストを覚える（描画中の state 調整。https://react.dev/reference/react/useState#storing-information-from-previous-renders）
  if (state.status === 'ready' && state.data !== null && loadedId !== state.data.id) setLoadedId(state.data.id);

  const gone = state.status === 'ready' && state.data === null;
  const cameFromApp = navState?.canGoBack === true || navState?.replaceWithParent === true;
  const leaving = gone && (loadedId === id || cameFromApp);

  // 「見つかりません」を一瞬でも見せないよう、描画の前に移動する
  useLayoutEffect(() => {
    if (leaving) void navigate('/', { replace: true });
  }, [leaving, navigate]);

  return leaving;
}
