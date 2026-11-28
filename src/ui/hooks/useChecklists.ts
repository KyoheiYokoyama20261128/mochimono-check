import { useEffect, useState } from 'react';
import type { Checklist } from '../../domain/checklist/Checklist';
import { useServices } from '../ServiceContext';

export type LoadState<T> =
  | { status: 'loading' }
  | { status: 'ready'; data: T }
  | { status: 'error'; error: unknown };

/**
 * 全リストを読み込み、リポジトリの変更通知を受けるたびに読み直す。
 * 保存した側が自分で再取得する必要はない（通知で更新される）。
 */
export function useChecklists(): LoadState<Checklist[]> {
  const { checklistService } = useServices();
  const [state, setState] = useState<LoadState<Checklist[]>>({ status: 'loading' });

  useEffect(() => {
    let active = true;
    let generation = 0;
    const load = () => {
      const current = ++generation;
      checklistService.listAll().then(
        (data) => {
          if (active && current === generation) setState({ status: 'ready', data });
        },
        (error: unknown) => {
          if (active && current === generation) setState({ status: 'error', error });
        },
      );
    };
    load();
    const unsubscribe = checklistService.subscribe(() => load());
    return () => {
      active = false;
      unsubscribe();
    };
  }, [checklistService]);

  return state;
}
