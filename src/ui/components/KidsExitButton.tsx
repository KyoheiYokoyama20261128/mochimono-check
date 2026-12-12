import { useEffect, useRef, useState } from 'react';

/** 子どもモードから大人の表示に戻るまで押し続ける時間（design.md 5.14） */
export const KIDS_EXIT_HOLD_MS = 2000;

/**
 * 子どもモードの右上の［おとな］ボタン（design.md 5.14）。2 秒押し続けると onExit。押している間は縁が満ちていく。
 * 途中で離したら戻らない（子どもが触っても戻らないように）。キーボードでは Enter / スペースを押し続ける
 */
export function KidsExitButton({ onExit }: { onExit: () => void }) {
  const [holding, setHolding] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const stop = () => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
    setHolding(false);
  };
  const start = () => {
    if (timer.current !== null) return;
    setHolding(true);
    timer.current = setTimeout(() => {
      timer.current = null;
      setHolding(false);
      onExit();
    }, KIDS_EXIT_HOLD_MS);
  };
  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
    },
    [],
  );

  return (
    <button
      type="button"
      className={`kids-exit${holding ? ' kids-exit--holding' : ''}`}
      aria-label="おとなの表示に戻る（2秒長押し）"
      onPointerDown={(e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        start();
      }}
      onPointerUp={stop}
      onPointerCancel={stop}
      onPointerLeave={stop}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) {
          e.preventDefault();
          start();
        }
      }}
      onKeyUp={(e) => {
        if (e.key === 'Enter' || e.key === ' ') stop();
      }}
      onBlur={stop}
    >
      <svg className="kids-exit__ring" viewBox="0 0 44 44" aria-hidden="true">
        <circle className="kids-exit__track" cx="22" cy="22" r="20" />
        <circle className="kids-exit__fill" cx="22" cy="22" r="20" />
      </svg>
      <span className="kids-exit__label">おとな</span>
    </button>
  );
}
