import { useEffect, useState } from 'react';
import type { AdviceProgress } from '../../application/advice/AdviceService';
import { ADVICE_AI_TIMEOUT_SECONDS, ADVICE_AI_TYPICAL_SECONDS } from '../../config/adviceDefaults';
import { ADVICE_PROGRESS_STEPS, adviceProgressRatio, adviceStepLabel, adviceWaitText } from '../format/adviceProgress';

/**
 * アドバイスを作っている間の進み具合（design-advice.md 5.2）。段階の一覧と目安のバー、
 * AI の作成中は経過秒とふだん・最大の時間を出す
 */
export function AdviceProgressView({ progress, since }: { progress: AdviceProgress | null; since: number }) {
  const phase = progress?.phase ?? null;
  const ai = progress?.ai ?? false;
  const [now, setNow] = useState(() => Date.now());
  const waiting = phase === 'writing' && ai;
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [waiting]);

  // 段階が変わった時刻（since）から数える。段階が変わった直後は now が古いので 0 として扱う
  const elapsed = Math.max(0, now - since);
  const ratio = progress === null ? 0.02 : adviceProgressRatio(progress, elapsed, ADVICE_AI_TYPICAL_SECONDS);
  const current = phase === null ? -1 : ADVICE_PROGRESS_STEPS.indexOf(phase);
  const percent = Math.round(ratio * 100);

  return (
    <div className="advice__placeholder advice-progress" aria-busy="true">
      <p className="advice-progress__title">アドバイスを作っています…</p>
      <div
        className="advice-progress__bar"
        role="progressbar"
        aria-label="アドバイスの作成"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
      >
        <div className="advice-progress__fill" style={{ width: `${percent}%` }} />
      </div>
      {waiting && <p className="advice-progress__note">{adviceWaitText(elapsed, ADVICE_AI_TYPICAL_SECONDS, ADVICE_AI_TIMEOUT_SECONDS)}</p>}
      <ol className="advice-progress__steps">
        {ADVICE_PROGRESS_STEPS.map((step, i) => {
          const status = i < current ? 'done' : i === current ? 'current' : 'todo';
          return (
            <li key={step} className={`advice-progress__step advice-progress__step--${status}`}>
              <span className="advice-progress__mark" aria-hidden="true">
                {status === 'done' ? '✓' : status === 'current' ? '●' : '○'}
              </span>
              {adviceStepLabel(step, ai)}
              {status === 'done' && <span className="visually-hidden">（済み）</span>}
              {status === 'current' && <span className="visually-hidden">（作業中）</span>}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
