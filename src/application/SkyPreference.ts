/**
 * 空模様の端末ごとの設定（design-advice.md 5.3a、Q-A32）。
 * - 「アドバイスの上に空模様を表示する」（既定はオン）
 * - 「視差効果を減らす設定でも空を動かす」（既定はオン）
 * 実装は infrastructure/motion/LocalSkyPreferenceStore
 */
export interface SkyPreferenceStore {
  isVisible(): boolean;
  setVisible(on: boolean): void;
  alwaysMove(): boolean;
  setAlwaysMove(on: boolean): void;
}
