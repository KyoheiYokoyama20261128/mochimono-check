import { useEffect, useState } from 'react';
import type { Checklist, ChecklistId } from '../../domain/checklist/Checklist';
import { useServices } from '../ServiceContext';
import type { LoadState } from './useChecklists';

/**
 * 1リストを読み込み、そのリストの変更（または全置き換え）の通知を受けたら読み直す。
 * data が null のときはリストが存在しない（削除された・URL が違う）。
 */
export function useChecklist(id: ChecklistId): LoadState<Checklist | null> {
  const { checklistService } = useServices();
  const [state, setState] = useState<{ id: ChecklistId; value: LoadState<Checklist | null> }>({
    id,
    value: { status: 'loading' },
  });

  useEffect(() => {
    let active = true;
    let generation = 0;
    const load = () => {
      const current = ++generation;
      checklistService.get(id).then(
        (data) => {
          if (active && current === generation) setState({ id, value: { status: 'ready', data } });
        },
        (error: unknown) => {
          if (active && current === generation) setState({ id, value: { status: 'error', error } });
        },
      );
    };
    load();
    const unsubscribe = checklistService.subscribe((event) => {
      if (event.type === 'replacedAll' || event.id === id) load();
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [checklistService, id]);

  // id が変わった直後は前のリストを見せない
  return state.id === id ? state.value : { status: 'loading' };
}
