import { useId } from 'react';
import { ClockAlertIcon, ResetIcon } from './icons';

/**
 * 前回（前の対象日）の準備のまま準備OKのときに、「準備OK」のバナーの代わりに同じ場所に出す（design.md 5.16・Q27）。
 * detail は「12/11(金) の分のチェックが残っています」。onReset が無い（子どもモード）ときは、ボタンの代わりに
 * おとなの表示でリセットする案内を出す。チェックは外さない（押してもリセットの確認ダイアログを開くだけ）
 */
export function EarlierRoundNotice({ detail, onReset }: { detail: string; onReset?: (() => void) | undefined }) {
  const titleId = useId();
  return (
    <section className="earlier-round" aria-labelledby={titleId}>
      <p className="earlier-round__title" id={titleId}>
        <ClockAlertIcon className="earlier-round__icon" />
        前回の準備のままです
      </p>
      <p className="earlier-round__detail">{detail}</p>
      {onReset === undefined ? (
        <p className="earlier-round__detail">リセットは［おとな］に戻ってからできます</p>
      ) : (
        <button type="button" className="button button--secondary earlier-round__action" onClick={onReset}>
          <ResetIcon />
          リセットして準備を始める
        </button>
      )}
    </section>
  );
}
