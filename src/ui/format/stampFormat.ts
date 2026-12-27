import type { CollectedVehicle, Medal } from '../../domain/stamps/VehicleCollection';

/** スタンプが10個目・20個目…の日の一行（design.md 5.15）。お祝いしない日は null */
export function stampMilestoneMessage(milestone: number | null): string | null {
  return milestone === null ? null : `スタンプ ${milestone}こ たまったよ！`;
}

/** 電車図鑑のメダルの名前（design.md 5.20） */
export const MEDAL_NAMES: Record<Medal, string> = { bronze: 'どう', silver: 'ぎん', gold: 'きん' };

/** 図鑑で選んだ車両の一行（「3かい もらったよ。あと 2かいで きん」） */
export function collectedText({ count, next }: Pick<CollectedVehicle, 'count' | 'next'>): string {
  const got = `${count}かい もらったよ`;
  return next === null ? `${got}。きんに なったよ！` : `${got}。あと ${next.remaining}かいで ${MEDAL_NAMES[next.medal]}`;
}
