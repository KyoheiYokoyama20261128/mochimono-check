/**
 * 電車パレードの端末ごとの設定（design-advice.md 5.3）。
 * - 「電車パレードを表示する」（既定はオン。Q-A31）
 * - 「視差効果を減らす設定でも電車を走らせる」（既定はオン。Q-A30）
 * 実装は infrastructure/motion/LocalParadeMotionPreferenceStore
 */
export interface ParadeMotionPreferenceStore {
  isVisible(): boolean;
  setVisible(on: boolean): void;
  alwaysRun(): boolean;
  setAlwaysRun(on: boolean): void;
}
