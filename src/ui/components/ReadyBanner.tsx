import type { ReactNode } from 'react';
import { CheckCircleIcon } from './icons';

/**
 * 全部チェックしたときに画面上部に大きく出す「準備OK」。
 * 読み上げ（VoiceOver）で知らせるため、role="status" の領域は常に置いておき、中身だけを出し入れする
 * （領域ごと追加すると、追加と同時の内容は読み上げられないことがある）。
 */
export function ReadyBanner({ ready, action }: { ready: boolean; action?: ReactNode }) {
  return (
    <div className="ready-banner-wrap">
      <div className="ready-banner-region" role="status">
        {ready && (
          <div className="ready-banner">
            <CheckCircleIcon className="ready-banner__icon" width={40} height={40} />
            <span className="ready-banner__text">準備OK</span>
          </div>
        )}
      </div>
      {/* 読み上げの領域の外に置く（ボタンの名前まで「準備OK」と一緒に読み上げないように） */}
      {ready && action}
    </div>
  );
}
