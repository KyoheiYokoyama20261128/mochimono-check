/** 現在時刻の抽象。本番は SystemClock、テストでは固定値を返す実装を渡す。 */
export interface Clock {
  now(): Date;
}
