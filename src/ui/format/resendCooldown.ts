/** コードを送ってから「コードを再送する」を押せるまでの秒数（design.md 9.12 A2） */
export const RESEND_COOLDOWN_SECONDS = 60;

/** 再送できるまでの残り秒数（切り上げ）。0 なら再送できる。時刻はミリ秒（Date.getTime()） */
export function resendRemainingSeconds(sentAtMs: number, nowMs: number): number {
  const remainingMs = sentAtMs + RESEND_COOLDOWN_SECONDS * 1000 - nowMs;
  return remainingMs <= 0 ? 0 : Math.ceil(remainingMs / 1000);
}
