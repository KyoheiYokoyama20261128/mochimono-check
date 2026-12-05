import { useEffect, useRef, type ReactNode } from 'react';
import { useFitToVisualViewport } from '../hooks/useFitToVisualViewport';

interface Props {
  open: boolean;
  onClose: () => void;
  /** 'dialog' は画面中央、'sheet' は画面下からのシート */
  variant: 'dialog' | 'sheet';
  labelledBy: string;
  /** 確認ダイアログなど、背景タップで閉じたくないとき false */
  closeOnBackdrop?: boolean;
  children: ReactNode;
}

/**
 * <dialog> の showModal() を使うモーダル。フォーカスの閉じ込め・Esc で閉じる・背景の操作無効化はブラウザに任せる。
 * 中身は開いている間だけ描画するので、開くたびに入力状態が初期化される。
 */
export function Modal({ open, onClose, variant, labelledBy, closeOnBackdrop = true, children }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  // シートはキーボードに隠れないよう、見えている範囲の下端に置く
  useFitToVisualViewport(ref, open && variant === 'sheet');

  useEffect(() => {
    const dialog = ref.current;
    if (dialog === null) return;
    if (open && !dialog.open) {
      dialog.showModal();
      // 最初に入力してほしい欄（data-autofocus）にフォーカス
      dialog.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    }
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className={`modal modal--${variant}`}
      aria-labelledby={labelledBy}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (closeOnBackdrop && e.target === ref.current) onClose();
      }}
    >
      {open && <div className="modal__body">{children}</div>}
    </dialog>
  );
}
