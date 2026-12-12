import type { DeviceUiStateStore } from '../../application/DeviceUiState';
import { LocalFlagStore, type FlagStorageLike } from '../motion/LocalFlagStore';

/** スキップの案内を出し終えたか（端末ごと。design.md 5.13） */
export const SKIP_HINT_DONE_KEY = 'mochimono-check:skip-hint-done';
/** 子どもモードで表示しているか（端末ごと。design.md 5.14） */
export const KIDS_MODE_ACTIVE_KEY = 'mochimono-check:kids-mode-active';

/** 端末ごとの画面の状態。どちらも既定はオフ（"true" のときだけオン） */
export class LocalDeviceUiStateStore implements DeviceUiStateStore {
  private readonly flags: LocalFlagStore;

  constructor(storage: FlagStorageLike | null, logger: Pick<Console, 'warn'> = console) {
    this.flags = new LocalFlagStore(storage, logger, false);
  }

  skipHintDone(): boolean {
    return this.flags.get(SKIP_HINT_DONE_KEY);
  }

  markSkipHintDone(): void {
    if (!this.skipHintDone()) this.flags.set(SKIP_HINT_DONE_KEY, true);
  }

  kidsModeActive(): boolean {
    return this.flags.get(KIDS_MODE_ACTIVE_KEY);
  }

  setKidsModeActive(on: boolean): void {
    this.flags.set(KIDS_MODE_ACTIVE_KEY, on);
  }
}
