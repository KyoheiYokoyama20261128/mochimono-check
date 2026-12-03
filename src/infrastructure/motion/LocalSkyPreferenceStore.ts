import type { SkyPreferenceStore } from '../../application/SkyPreference';
import { LocalFlagStore, type FlagStorageLike } from './LocalFlagStore';

/** 「アドバイスの上に空模様を表示する」を保存するキー（端末ごと。design-advice.md 5.3a、Q-A32） */
export const SKY_VISIBLE_KEY = 'mochimono-check:sky-visible';
/** 「視差効果を減らす設定でも空を動かす」を保存するキー（端末ごと） */
export const SKY_ALWAYS_MOVE_KEY = 'mochimono-check:sky-always-move';

/** 空模様の設定。どちらも既定はオン（LocalFlagStore） */
export class LocalSkyPreferenceStore implements SkyPreferenceStore {
  private readonly flags: LocalFlagStore;

  constructor(storage: FlagStorageLike | null, logger: Pick<Console, 'warn'> = console) {
    this.flags = new LocalFlagStore(storage, logger);
  }

  isVisible(): boolean {
    return this.flags.get(SKY_VISIBLE_KEY);
  }

  setVisible(on: boolean): void {
    this.flags.set(SKY_VISIBLE_KEY, on);
  }

  alwaysMove(): boolean {
    return this.flags.get(SKY_ALWAYS_MOVE_KEY);
  }

  setAlwaysMove(on: boolean): void {
    this.flags.set(SKY_ALWAYS_MOVE_KEY, on);
  }
}
