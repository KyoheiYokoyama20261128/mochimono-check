import type { SoundPreferenceStore } from '../../application/SoundFeedback';

/** 効果音の ON/OFF を保存するキー（端末ごと。design.md 4.6） */
export const SOUND_ENABLED_KEY = 'mochimono-check:sound-enabled';

export type SoundPreferenceStorageLike = Pick<Storage, 'getItem' | 'setItem'>;

/**
 * localStorage に "true" / "false" で保存する。無い・それ以外の値・読めない（例外）ときは ON。
 * 書けなかったときは警告だけにし、この起動の間は選んだ値を使う
 */
export class LocalSoundPreferenceStore implements SoundPreferenceStore {
  private cached: boolean | undefined;

  constructor(
    private readonly storage: SoundPreferenceStorageLike | null,
    private readonly logger: Pick<Console, 'warn'> = console,
  ) {}

  isEnabled(): boolean {
    if (this.cached === undefined) this.cached = this.read();
    return this.cached;
  }

  setEnabled(enabled: boolean): void {
    this.cached = enabled;
    try {
      this.storage?.setItem(SOUND_ENABLED_KEY, enabled ? 'true' : 'false');
    } catch (e) {
      this.logger.warn('[mochimono-check] 効果音の設定を保存できませんでした', e);
    }
  }

  private read(): boolean {
    try {
      return this.storage?.getItem(SOUND_ENABLED_KEY) !== 'false';
    } catch {
      return true;
    }
  }
}
