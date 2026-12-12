/**
 * 端末ごとの画面の状態（世帯で共有しない）。実装は infrastructure/device/LocalDeviceUiStateStore
 * - スキップの案内「持ち物を長押しすると…」を出し終えたか（この端末で一度スキップしたら出さない。design.md 5.13）
 * - 子どもモードで表示しているか（KidsModeDeviceStore。使うかどうかは世帯で共有する AdviceSettings.kidsMode。design.md 5.14）
 */
export interface SkipHintStore {
  skipHintDone(): boolean;
  markSkipHintDone(): void;
}

export interface KidsModeDeviceStore {
  kidsModeActive(): boolean;
  setKidsModeActive(on: boolean): void;
}

export type DeviceUiStateStore = SkipHintStore & KidsModeDeviceStore;
