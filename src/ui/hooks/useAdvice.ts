import { useEffect, useState } from 'react';
import type { AdviceChecklistRef, AdviceResult } from '../../application/advice/AdviceService';
import type { AdviceSettings } from '../../domain/advice/AdviceSettings';
import { useServices } from '../ServiceContext';

export type AdviceState = { status: 'loading' } | { status: 'done'; result: AdviceResult } | { status: 'error'; error: unknown };

/**
 * active のあいだ（シートが開いている間）、そのリストの対象日のアドバイスを取る（無ければ作る）。
 * 作り直し（自分・相手）の通知を受けたら取り直す
 */
export function useAdvice(checklist: AdviceChecklistRef, active: boolean): AdviceState {
  const { advice } = useServices();
  const [state, setState] = useState<AdviceState>({ status: 'loading' });
  const { id, name } = checklist;

  useEffect(() => {
    if (!active) return;
    let alive = true;
    let generation = 0;
    const load = () => {
      const current = ++generation;
      advice.advice.getOrCreate({ id, name }).then(
        (result) => {
          if (alive && current === generation) setState({ status: 'done', result });
        },
        (error: unknown) => {
          if (alive && current === generation) setState({ status: 'error', error });
        },
      );
    };
    // 開き直したときは前の結果を出したまま取り直す（保存済みならすぐ同じものが返る）
    load();
    const off = advice.advice.subscribe(load);
    return () => {
      alive = false;
      off();
    };
  }, [advice, id, name, active]);

  return state;
}

/** アドバイスの設定（相手の変更も受ける）。読み込み中・読めないときは null */
export function useAdviceSettings(): AdviceSettings | null {
  const { advice } = useServices();
  const [settings, setSettings] = useState<AdviceSettings | null>(null);

  useEffect(() => {
    let alive = true;
    const load = () => {
      advice.settings.load().then(
        (s) => {
          if (alive) setSettings(s);
        },
        () => {
          // 読めないときは前の値のまま（アドバイスはおまけの機能なので、チェック画面は止めない）
        },
      );
    };
    load();
    const off = advice.settings.subscribe(load);
    return () => {
      alive = false;
      off();
    };
  }, [advice]);

  return settings;
}
