/** スタンプが10個目・20個目…の日の一行（design.md 5.15）。お祝いしない日は null */
export function stampMilestoneMessage(milestone: number | null): string | null {
  return milestone === null ? null : `スタンプ ${milestone}こ たまったよ！`;
}
