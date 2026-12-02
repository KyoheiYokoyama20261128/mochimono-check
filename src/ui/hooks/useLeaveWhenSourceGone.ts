import { useLayoutEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import type { InfoLibrary } from '../../domain/info/InfoLibrary';
import type { NavState } from '../navigation';
import type { LoadState } from './useChecklists';

/**
 * 資料の画面（S9・S10）で、表示していた資料が相手などに削除されたら一覧（S8）へ置き換え、
 * 「この資料は削除されました」を出す（design-advice.md 5.5）。戻り値が true の間は移動中。
 * URL を直接開いて見つからないときは移動しない（画面で「見つかりません」を出す）
 */
export function useLeaveWhenSourceGone(sourceId: string | null, state: LoadState<InfoLibrary>): boolean {
  const navigate = useNavigate();
  const [seen, setSeen] = useState(false);
  const exists = sourceId !== null && state.status === 'ready' && state.data.find(sourceId) !== null;
  // 一度でも表示できたかを覚える（描画中の state 調整）
  if (exists && !seen) setSeen(true);
  const leaving = sourceId !== null && seen && state.status === 'ready' && !exists;

  useLayoutEffect(() => {
    if (leaving) void navigate('/info', { replace: true, state: { infoNotice: 'deleted' } satisfies NavState });
  }, [leaving, navigate]);

  return leaving;
}
