import type { ParadeMotionPreferenceStore } from '../../application/ParadeMotionPreference';
import { LocalFlagStore, type FlagStorageLike } from './LocalFlagStore';

/** 「視差効果を減らす設定でも電車を走らせる」を保存するキー（端末ごと。design-advice.md 5.3） */
export const PARADE_ALWAYS_RUN_KEY = 'mochimono-check:parade-always-run';
/** 「電車パレードを表示する」を保存するキー（端末ごと。design-advice.md 5.3、Q-A31） */
export const PARADE_VISIBLE_KEY = 'mochimono-check:parade-visible';

export type ParadeMotionStorageLike = FlagStorageLike;

/** 電車パレードの設定。どちらも既定はオン（LocalFlagStore） */
export class LocalParadeMotionPreferenceStore implements ParadeMotionPreferenceStore {
  private readonly flags: LocalFlagStore;

  constructor(storage: FlagStorageLike | null, logger: Pick<Console, 'warn'> = console) {
    this.flags = new LocalFlagStore(storage, logger);
  }

  isVisible(): boolean {
    return this.flags.get(PARADE_VISIBLE_KEY);
  }

  setVisible(on: boolean): void {
    this.flags.set(PARADE_VISIBLE_KEY, on);
  }

  alwaysRun(): boolean {
    return this.flags.get(PARADE_ALWAYS_RUN_KEY);
  }

  setAlwaysRun(on: boolean): void {
    this.flags.set(PARADE_ALWAYS_RUN_KEY, on);
  }
}
