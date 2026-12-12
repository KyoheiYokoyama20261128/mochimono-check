import { useCallback, useEffect, useRef, type KeyboardEvent, type MouseEvent, type PointerEvent, type TouchEvent } from 'react';

/** 長押しとみなす時間（design.md 5.13） */
export const LONG_PRESS_MS = 500;
/** これ以上指が動いたら長押しをやめる（スクロールとみなす） */
const MOVE_TOLERANCE_PX = 10;

/**
 * 行の長押し（design.md 5.13）。onLongPress が undefined なら何もしない（子どもモードなど）。
 * 長押しが成立したあとのクリック（指を離したとき）は consumeClick() で捨てる（チェックしない）。
 * キーボードではコンテキストメニューキー・Shift+F10 で同じ操作をする
 */
export function useLongPress(onLongPress: (() => void) | undefined, ms: number = LONG_PRESS_MS) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const start = useRef<{ x: number; y: number; pointerId: number } | null>(null);
  const fired = useRef(false);

  const cancel = useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
    start.current = null;
  }, []);

  useEffect(() => cancel, [cancel]);

  const handlers = {
    onPointerDown: (e: PointerEvent) => {
      fired.current = false;
      if (onLongPress === undefined || (e.pointerType === 'mouse' && e.button !== 0)) return;
      cancel();
      start.current = { x: e.clientX, y: e.clientY, pointerId: e.pointerId };
      timer.current = setTimeout(() => {
        timer.current = null;
        fired.current = true;
        onLongPress();
      }, ms);
    },
    onPointerMove: (e: PointerEvent) => {
      const s = start.current;
      if (s !== null && s.pointerId === e.pointerId && Math.hypot(e.clientX - s.x, e.clientY - s.y) > MOVE_TOLERANCE_PX) cancel();
    },
    onPointerUp: cancel,
    // 指で長押ししたあと離したときのクリックを出さない。出すと、開いたばかりのシートの背景に当たってシートが閉じる
    onTouchEnd: (e: TouchEvent) => {
      if (fired.current && e.cancelable) e.preventDefault();
    },
    onPointerCancel: cancel,
    // 押している指が離れたときだけやめる（Android の Chrome は長押しの途中で別のポインター（マウス）の leave を出す）
    onPointerLeave: (e: PointerEvent) => {
      if (start.current?.pointerId === e.pointerId) cancel();
    },
    // iPhone の長押しのメニュー・PC の右クリックのメニューを出さない
    onContextMenu: (e: MouseEvent) => {
      if (onLongPress !== undefined) e.preventDefault();
    },
    onKeyDown: (e: KeyboardEvent) => {
      if (onLongPress === undefined) return;
      // 長押しのあとにシートを開いて指を離すと、クリックが行に届かないことがある（印が残ったまま次のキー操作を捨てない）
      fired.current = false;
      if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
        e.preventDefault();
        onLongPress();
      }
    },
  };

  /** 長押しのあとのクリックなら true を返し、印を消す（呼び出し側はそのクリックを無視する） */
  const consumeClick = useCallback((): boolean => {
    if (!fired.current) return false;
    fired.current = false;
    return true;
  }, []);

  return { handlers, consumeClick };
}
