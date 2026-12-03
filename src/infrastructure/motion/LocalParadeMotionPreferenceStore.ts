import type { ParadeMotionPreferenceStore } from '../../application/ParadeMotionPreference';

/** 「視差効果を減らす設定でも電車を走らせる」を保存するキー（端末ごと。design-advice.md 5.3） */
export const PARADE_ALWAYS_RUN_KEY = 'mochimono-check:parade-always-run';
/** 「電車パレードを表示する」を保存するキー（端末ごと。design-advice.md 5.3、Q-A31） */
export const PARADE_VISIBLE_KEY = 'mochimono-check:parade-visible';

export type ParadeMotionStorageLike = Pick<Storage, 'getItem' | 'setItem'>;

/**
 * localStorage に "true" / "false" で保存する。"false" のときだけオフ（無い・それ以外・読めないときはオン＝走らせる）。
 * 書けなかったときは警告だけにし、この起動の間は選んだ値を使う（効果音の設定と同じ作り）
 */
export class LocalParadeMotionPreferenceStore implements ParadeMotionPreferenceStore {
  private readonly cached = new Map<string, boolean>();

  constructor(
    private readonly storage: ParadeMotionStorageLike | null,
    private readonly logger: Pick<Console, 'warn'> = console,
  ) {}

  isVisible(): boolean {
    return this.get(PARADE_VISIBLE_KEY);
  }

  setVisible(on: boolean): void {
    this.set(PARADE_VISIBLE_KEY, on);
  }

  alwaysRun(): boolean {
    return this.get(PARADE_ALWAYS_RUN_KEY);
  }

  setAlwaysRun(on: boolean): void {
    this.set(PARADE_ALWAYS_RUN_KEY, on);
  }

  private get(key: string): boolean {
    let value = this.cached.get(key);
    if (value === undefined) {
      value = this.read(key);
      this.cached.set(key, value);
    }
    return value;
  }

  private set(key: string, on: boolean): void {
    this.cached.set(key, on);
    try {
      this.storage?.setItem(key, on ? 'true' : 'false');
    } catch (e) {
      this.logger.warn('[mochimono-check] 電車パレードの設定を保存できませんでした', e);
    }
  }

  private read(key: string): boolean {
    try {
      return this.storage?.getItem(key) !== 'false';
    } catch {
      return true;
    }
  }
}
