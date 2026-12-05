import { useEffect, useState } from 'react';
import type { AdviceChecklistRef, AdviceProgress, AdviceResult } from '../../application/advice/AdviceService';
import type { AdviceSettings } from '../../domain/advice/AdviceSettings';
import { useServices } from '../ServiceContext';

export type AdviceState =
  /** progress: 作っている途中の段階（まだ届いていなければ null）。since: その段階になった時刻（ミリ秒） */
  | { status: 'loading'; progress: AdviceProgress | null; since: number }
  | { status: 'done'; result: AdviceResult }
  | { status: 'error'; error: unknown };

/**
 * active のあいだ（シートが開いている間）、そのリストの対象日のアドバイスを取る（無ければ作る）。
 * 作り直し（自分・相手）の通知を受けたら取り直す
 */
export function useAdvice(checklist: AdviceChecklistRef, active: boolean): AdviceState {
  const { advice } = useServices();
  const [state, setState] = useState<AdviceState>(() => ({ status: 'loading', progress: null, since: Date.now() }));
  const { id, name } = checklist;

  useEffect(() => {
    if (!active) return;
    let alive = true;
    let generation = 0;
    const load = () => {
      const current = ++generation;
      // 進み具合は読み込み中のときだけ出す（開き直して取り直すときは前の結果を出したまま）
      const onProgress = (progress: AdviceProgress) => {
        if (alive && current === generation) setState((s) => (s.status === 'loading' ? { status: 'loading', progress, since: Date.now() } : s));
      };
      advice.advice.getOrCreate({ id, name }, onProgress).then(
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
