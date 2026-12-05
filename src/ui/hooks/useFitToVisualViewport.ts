import { useEffect, type RefObject } from 'react';

/**
 * 要素（下から出るシートの <dialog>）を、いま見えている範囲（visualViewport）にぴったり重ねる。
 *
 * iPhone の Safari ではキーボードが出てもレイアウト上の画面（position: fixed の基準）は縮まず、
 * 見えている範囲だけが縮んで上下にずれる。そのため画面下に固定したシートはキーボードの裏に隠れ、
 * Safari が入力欄まで見える範囲をずらしてくれたときだけ入力しやすい、という状態になっていた。
 * 見えている範囲の位置と高さを CSS 変数（--vv-top / --vv-height）で渡し、シートを常にその下端に置く。
 */
export function useFitToVisualViewport(ref: RefObject<HTMLElement | null>, active: boolean): void {
  useEffect(() => {
    const el = ref.current;
    const vv = typeof window === 'undefined' ? undefined : window.visualViewport;
    if (!active || el === null || vv == null) return;

    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        el.style.setProperty('--vv-top', `${vv.offsetTop}px`);
        el.style.setProperty('--vv-height', `${vv.height}px`);
        // シートが低くなったら、入力中の欄がシートの中で見えるようにスクロールする
        const focused = document.activeElement;
        if (focused instanceof HTMLElement && el.contains(focused) && focused !== el) {
          focused.scrollIntoView({ block: 'nearest' });
        }
      });
    };

    update();
    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
    return () => {
      cancelAnimationFrame(frame);
      vv.removeEventListener('resize', update);
      vv.removeEventListener('scroll', update);
      el.style.removeProperty('--vv-top');
      el.style.removeProperty('--vv-height');
    };
  }, [ref, active]);
}
