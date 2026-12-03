import type { ParadeMotionPreferenceStore } from '../../application/ParadeMotionPreference';

/** 「視差効果を減らす設定でも電車を走らせる」を保存するキー（端末ごと。design-advice.md 5.3） */
export const PARADE_ALWAYS_RUN_KEY = 'mochimono-check:parade-always-run';

export type ParadeMotionStorageLike = Pick<Storage, 'getItem' | 'setItem'>;

/**
 * localStorage に "true" / "false" で保存する。"false" のときだけオフ（無い・それ以外・読めないときはオン＝走らせる）。
 * 書けなかったときは警告だけにし、この起動の間は選んだ値を使う（効果音の設定と同じ作り）
 */
export class LocalParadeMotionPreferenceStore implements ParadeMotionPreferenceStore {
  private cached: boolean | undefined;

  constructor(
    private readonly storage: ParadeMotionStorageLike | null,
    private readonly logger: Pick<Console, 'warn'> = console,
  ) {}

  alwaysRun(): boolean {
    if (this.cached === undefined) this.cached = this.read();
    return this.cached;
  }

  setAlwaysRun(on: boolean): void {
    this.cached = on;
    try {
      this.storage?.setItem(PARADE_ALWAYS_RUN_KEY, on ? 'true' : 'false');
    } catch (e) {
      this.logger.warn('[mochimono-check] 電車パレードの設定を保存できませんでした', e);
    }
  }

  private read(): boolean {
    try {
      return this.storage?.getItem(PARADE_ALWAYS_RUN_KEY) !== 'false';
    } catch {
      return true;
    }
  }
}
