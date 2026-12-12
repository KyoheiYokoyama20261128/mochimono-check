/**
 * 効果音（design.md 4.6）。実装はブラウザ依存なので infrastructure/sound に置く
 * （WebAudioSoundPlayer / LocalSoundPreferenceStore）。
 */

/**
 * 'check' = 持ち物をチェックした「ポン」、'ready' = そのチェックで準備OKになった「ピロリン」、
 * 'horn-*' = 電車パレードの車両をタップしたときの汽笛（design-advice.md 5.3・Q-A47。在来線・新幹線・バス）
 */
export type SoundKind = 'check' | 'ready' | HornKind;

export type HornKind = 'horn-local' | 'horn-shinkansen' | 'horn-bus';

export interface SoundPlayer {
  /**
   * チェック画面を開いたときに呼ぶ。準備OKの音声ファイルを先に読み込んでおく（ユーザー操作は要らない）。
   * 効果音が OFF・使えない環境では何もしない。例外は投げない
   */
  preload(): void;
  /**
   * タップの処理の中で同期的に呼ぶ（iOS は AudioContext をユーザー操作の中でしか開始できない）。
   * 保存を待つ前に呼び、保存に成功したら play する。効果音が OFF・使えない環境では何もしない。例外は投げない
   */
  prime(): void;
  /** 効果音を鳴らす。OFF・使えない環境では何もしない。例外は投げない */
  play(kind: SoundKind): void;
}

/** 効果音の ON/OFF（端末ごと。既定は ON） */
export interface SoundPreferenceStore {
  isEnabled(): boolean;
  setEnabled(enabled: boolean): void;
}
