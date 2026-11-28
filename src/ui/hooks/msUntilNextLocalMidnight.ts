/** `now` から次の端末ローカルの0時までのミリ秒（0時ちょうどなら翌日の0時まで） */
export function msUntilNextLocalMidnight(now: Date): number {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 0);
  return next.getTime() - now.getTime();
}
