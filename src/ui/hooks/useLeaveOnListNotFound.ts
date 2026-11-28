import { useCallback } from 'react';
import { useNavigate } from 'react-router';
import { ChecklistNotFoundError } from '../../domain/checklist/errors';

/**
 * リストの画面（S2〜S4）の操作が ChecklistNotFoundError で失敗したら一覧へ置き換える。
 * 第2段階で、パートナーが削除したリストを（Realtime の通知を取りこぼしたまま）操作したときなど（design.md 9.13）。
 * 一覧へ移動したら true（エラーは出さない）、それ以外のエラーなら false
 */
export function useLeaveOnListNotFound(): (error: unknown) => boolean {
  const navigate = useNavigate();
  return useCallback(
    (error: unknown) => {
      if (!(error instanceof ChecklistNotFoundError)) return false;
      void navigate('/', { replace: true });
      return true;
    },
    [navigate],
  );
}
