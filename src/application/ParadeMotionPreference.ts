/**
 * 「視差効果を減らす設定でも電車を走らせる」（端末ごと・既定はオフ。design-advice.md 5.3、Q-A30）。
 * 実装は infrastructure/motion/LocalParadeMotionPreferenceStore
 */
export interface ParadeMotionPreferenceStore {
  alwaysRun(): boolean;
  setAlwaysRun(on: boolean): void;
}
