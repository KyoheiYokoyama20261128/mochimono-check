/**
 * 空模様の端末ごとの設定「視差効果を減らす設定でも空を動かす」（既定はオン。design-advice.md 5.3a、Q-A32）。
 * 表示するかどうかは世帯で共有するアドバイスの設定（AdviceSettings.showSky。Q-A37）。
 * 実装は infrastructure/motion/LocalSkyPreferenceStore
 */
export interface SkyPreferenceStore {
  alwaysMove(): boolean;
  setAlwaysMove(on: boolean): void;
}
