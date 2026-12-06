import { useEffect, useState } from 'react';
import type { InfoLibrary } from '../../domain/info/InfoLibrary';
import { useServices } from '../ServiceContext';
import { LastLoaded } from './lastLoaded';
import type { LoadState } from './useChecklists';

/** 最後に読めた登録情報（サービスごと）。S8・S10 を開き直したときに、読み直すまで前の一覧を出す（design-advice.md 5.5） */
const lastLibrary = new LastLoaded<object, InfoLibrary>();

/**
 * 登録情報の全資料。相手の登録・削除（Realtime）や別タブの変更の通知を受けたら読み直す。
 * 保存した側が自分で再取得する必要はない。前に読めた一覧があれば、開いた直後からそれを出す
 */
export function useInfoLibrary(): LoadState<InfoLibrary> {
  const { advice } = useServices();
  const [state, setState] = useState<LoadState<InfoLibrary>>(() => {
    const last = lastLibrary.peek(advice.library);
    return last === null ? { status: 'loading' } : { status: 'ready', data: last };
  });

  useEffect(() => {
    let alive = true;
    let generation = 0;
    const load = () => {
      const current = ++generation;
      lastLibrary.load(advice.library, () => advice.library.load()).then(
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
