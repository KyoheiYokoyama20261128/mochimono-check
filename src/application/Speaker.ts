/**
 * 読み上げ（子どもモードの持ち物の名前。design.md 5.14）。端末の音声合成を使い、外部には送らない。
 * 実装は infrastructure/sound/WebSpeechSpeaker。音声合成が無い端末では何もしない
 */
export interface Speaker {
  /** 前の読み上げを止めてから読み上げる。タップの処理の中で同期的に呼ぶ（iOS の制約） */
  speak(text: string): void;
}
