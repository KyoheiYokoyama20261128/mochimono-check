import { useCallback, useEffect, useState } from 'react';
import type { AdviceChecklistRef, AdviceProgress, AdviceResult } from '../../application/advice/AdviceService';
import type { AdviceSettingsService } from '../../application/advice/AdviceSettingsService';
import type { AdviceSettings } from '../../domain/advice/AdviceSettings';
import { useServices } from '../ServiceContext';
import { LastLoaded } from './lastLoaded';

/** 最後に読めたアドバイスの設定（設定のサービスごと。design-advice.md 5.2） */
const lastSettings = new LastLoaded<AdviceSettingsService, AdviceSettings>();

export type AdviceState =
  /** progress: 作っている途中の段階（まだ届いていなければ null）。since: その段階になった時刻（ミリ秒） */
  | { status: 'loading'; progress: AdviceProgress | null; since: number }
  | { status: 'done'; result: AdviceResult }
  | { status: 'error'; error: unknown };

/**
 * active のあいだ（シートが開いている間）、そのリストの対象日のアドバイスを取る（無ければ作る）。
 * 作り直し（自分・相手）の通知を受けたら取り直す。
 * retry は「もう一度」ボタン用（天気を取得できなかった・読み込めなかったとき）。作成中の表示に戻して取り直す
 * （開き直したときと同じ getOrCreate。design-advice.md 5.2）
 */
export function useAdvice(checklist: AdviceChecklistRef, active: boolean): { state: AdviceState; retry: () => void } {
  const { advice } = useServices();
  const [state, setState] = useState<AdviceState>(() => ({ status: 'loading', progress: null, since: Date.now() }));
  // 「もう一度」を押した回数。変わると取り直す
  const [attempt, setAttempt] = useState(0);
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
  }, [advice, id, name, active, attempt]);

  const retry = useCallback(() => {
    setState({ status: 'loading', progress: null, since: Date.now() });
    setAttempt((n) => n + 1);
  }, []);

  return { state, retry };
}

/**
 * アドバイスの設定（相手の変更も受ける）。まだ一度も読めていないとき（読み込み中・読めない）は null。
 * 前に読めた設定があれば、開いた直後からそれを返し、読み直したら差し替える（design-advice.md 5.2）
 */
export function useAdviceSettings(): AdviceSettings | null {
  const { advice } = useServices();
  const [settings, setSettings] = useState<AdviceSettings | null>(() => lastSettings.peek(advice.settings));

  useEffect(() => {
    let alive = true;
    const load = () => {
      lastSettings.load(advice.settings, () => advice.settings.load()).then(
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

/**
 * アドバイスの設定を先に読んでおく（一覧で呼ぶ）。チェック画面を開いた直後から設定がそろい、
 * 「アドバイス」ボタンが遅れて出ないようにする（design-advice.md 5.2）。読めなくても何もしない
 */
export function usePrefetchAdviceSettings(): void {
  const { advice } = useServices();
  useEffect(() => {
    lastSettings.load(advice.settings, () => advice.settings.load()).catch(() => {});
  }, [advice]);
}
