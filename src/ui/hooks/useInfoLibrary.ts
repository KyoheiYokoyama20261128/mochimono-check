import { useEffect, useState } from 'react';
import type { InfoLibrary } from '../../domain/info/InfoLibrary';
import { useServices } from '../ServiceContext';
import type { LoadState } from './useChecklists';

/**
 * 登録情報の全資料。相手の登録・削除（Realtime）や別タブの変更の通知を受けたら読み直す。
 * 保存した側が自分で再取得する必要はない
 */
export function useInfoLibrary(): LoadState<InfoLibrary> {
  const { advice } = useServices();
  const [state, setState] = useState<LoadState<InfoLibrary>>({ status: 'loading' });

  useEffect(() => {
    let alive = true;
    let generation = 0;
    const load = () => {
      const current = ++generation;
      advice.library.load().then(
        (data) => {
          if (alive && current === generation) setState({ status: 'ready', data });
        },
        (error: unknown) => {
          if (alive && current === generation) setState({ status: 'error', error });
        },
      );
    };
    load();
    const off = advice.library.subscribe(load);
    return () => {
      alive = false;
      off();
    };
  }, [advice]);

  return state;
}
