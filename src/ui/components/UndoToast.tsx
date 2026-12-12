/**
 * 画面の下の固定バーのすぐ上に重ねて出す短い知らせと取り消しボタン（リセットの「元に戻す」。design.md 5.12）。
 * 重ねて出すので、持ち物の行は動かない。消す時間・条件は呼び出す画面が決める
 */
export function UndoToast({
  message,
  actionLabel,
  onAction,
  busy = false,
}: {
  message: string;
  actionLabel: string;
  onAction: () => void;
  /** 取り消しの保存中（ボタンを押せなくする） */
  busy?: boolean;
}) {
  return (
    <div className="undo-toast" role="status">
      <span className="undo-toast__message">{message}</span>
      <button type="button" className="undo-toast__action" onClick={onAction} disabled={busy}>
        {actionLabel}
      </button>
    </div>
  );
}
