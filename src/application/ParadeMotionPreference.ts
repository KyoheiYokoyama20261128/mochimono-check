/**
 * 電車パレードの端末ごとの設定「視差効果を減らす設定でも電車を走らせる」（既定はオン。design-advice.md 5.3、Q-A30）。
 * 表示するかどうかは世帯で共有するアドバイスの設定（AdviceSettings.showParade。Q-A37）。
 * 実装は infrastructure/motion/LocalParadeMotionPreferenceStore
 */
export interface ParadeMotionPreferenceStore {
  alwaysRun(): boolean;
  setAlwaysRun(on: boolean): void;
}
