import type { AdviceProgress } from '../../application/advice/AdviceService';

/** 進み具合の段階（画面に並べる順） */
export const ADVICE_PROGRESS_STEPS = ['collecting', 'weather', 'writing', 'saving'] as const;

/** 段階の名前 */
export function adviceStepLabel(step: (typeof ADVICE_PROGRESS_STEPS)[number], ai: boolean): string {
  switch (step) {
    case 'collecting':
      return '登録情報を確認';
    case 'weather':
      return '天気予報を取得';
    case 'writing':
      return ai ? 'AI がアドバイスを作成' : 'アドバイスを作成';
    case 'saving':
      return '保存';
  }
}

/**
 * バーの長さ（0〜1）。AI の待ち時間は実際には分からないので、ふだんの時間を目安に、
 * 時間がたつほどゆっくり伸ばして 9割で止める（終わったら結果に切り替わる）
 */
export function adviceProgressRatio(progress: AdviceProgress, elapsedMs: number, typicalSeconds: number): number {
  switch (progress.phase) {
    case 'collecting':
      return 0.05;
    case 'weather':
      return 0.15;
    case 'writing': {
      if (!progress.ai) return 0.85;
      const t = Math.max(0, elapsedMs) / 1000 / typicalSeconds;
      return 0.25 + 0.65 * (1 - Math.exp(-t * 1.5));
    }
    case 'saving':
      return 0.95;
  }
}

/** AI が作っている間の説明（経過秒と、ふだん・最大の時間） */
export function adviceWaitText(elapsedMs: number, typicalSeconds: number, maxSeconds: number): string {
  const sec = Math.floor(Math.max(0, elapsedMs) / 1000);
  if (sec < typicalSeconds) return `ふだん${typicalSeconds}秒ほどで出てきます（${sec}秒経過）`;
  return `時間がかかっています（${sec}秒経過）。最大${maxSeconds}秒ほどで、間に合わなければ天気からのアドバイスに切り替えます`;
}
