import { useSyncExternalStore } from 'react';
import type { SharedSessionController, SharedSessionState } from '../../application/SharedSessionController';

/** 共有モードの「今どの画面を出すか」（design.md 9.8）。状態が変わると再描画する */
export function useSharedSessionState(session: SharedSessionController): SharedSessionState {
  return useSyncExternalStore(
    (onChange) => session.subscribe(onChange),
    () => session.getState(),
  );
}
