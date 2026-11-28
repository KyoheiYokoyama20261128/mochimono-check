import { CheckCircleIcon } from './icons';

/** 全部チェックしたときに画面上部に大きく出す「準備OK」 */
export function ReadyBanner() {
  return (
    <div className="ready-banner" role="status">
      <CheckCircleIcon className="ready-banner__icon" width={40} height={40} />
      <span className="ready-banner__text">準備OK</span>
    </div>
  );
}
