import type { ParadeMotionPreferenceStore } from '../../application/ParadeMotionPreference';
import { LocalFlagStore, type FlagStorageLike } from './LocalFlagStore';

/** 「視差効果を減らす設定でも電車を走らせる」を保存するキー（端末ごと。design-advice.md 5.3） */
export const PARADE_ALWAYS_RUN_KEY = 'mochimono-check:parade-always-run';

export type ParadeMotionStorageLike = FlagStorageLike;

/** 電車パレードの端末ごとの設定。既定はオン（LocalFlagStore）。表示するかは世帯で共有（Q-A37） */
export class LocalParadeMotionPreferenceStore implements ParadeMotionPreferenceStore {
  private readonly flags: LocalFlagStore;

  constructor(storage: FlagStorageLike | null, logger: Pick<Console, 'warn'> = console) {
    this.flags = new LocalFlagStore(storage, logger);
  }

  alwaysRun(): boolean {
    return this.flags.get(PARADE_ALWAYS_RUN_KEY);
  }

  setAlwaysRun(on: boolean): void {
    this.flags.set(PARADE_ALWAYS_RUN_KEY, on);
  }
}
