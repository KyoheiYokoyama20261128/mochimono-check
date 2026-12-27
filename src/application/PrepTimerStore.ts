import type { PrepTimer, PrepTimerMinutes } from '../domain/timer/PrepTimer';

/**
 * したくタイマー（design.md 5.19）。端末ごと（世帯で共有しない）。
 * 画面を閉じても・再読み込みしても続くよう、動いているタイマーを保存する。例外は投げない（書けなければこの起動の間だけ覚える）
 */
export interface PrepTimerStore {
  /** 動いているタイマー（無ければ null） */
  current(): PrepTimer | null;
  /** 始める。選んだ時間を「前に選んだ時間」として覚える */
  start(timer: PrepTimer): void;
  /** 消す（前に選んだ時間は残す） */
  clear(): void;
  /** 前に選んだ時間（まだ無ければ null） */
  lastMinutes(): PrepTimerMinutes | null;
}
