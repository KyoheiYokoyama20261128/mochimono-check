import type { SkyPreferenceStore } from '../../application/SkyPreference';
import { LocalFlagStore, type FlagStorageLike } from './LocalFlagStore';

/** 「視差効果を減らす設定でも空を動かす」を保存するキー（端末ごと。design-advice.md 5.3a、Q-A32） */
export const SKY_ALWAYS_MOVE_KEY = 'mochimono-check:sky-always-move';

/** 空模様の端末ごとの設定。既定はオン（LocalFlagStore）。表示するかは世帯で共有（Q-A37） */
export class LocalSkyPreferenceStore implements SkyPreferenceStore {
  private readonly flags: LocalFlagStore;

  constructor(storage: FlagStorageLike | null, logger: Pick<Console, 'warn'> = console) {
    this.flags = new LocalFlagStore(storage, logger);
  }

  alwaysMove(): boolean {
    return this.flags.get(SKY_ALWAYS_MOVE_KEY);
  }

  setAlwaysMove(on: boolean): void {
    this.flags.set(SKY_ALWAYS_MOVE_KEY, on);
  }
}
