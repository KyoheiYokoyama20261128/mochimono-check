import { useLayoutEffect, useRef } from 'react';
import type { ConnectionStatusSource } from '../../application/ConnectionStatus';
import { useConnectionStatus } from '../hooks/useConnectionStatus';
import { WifiOffIcon } from './icons';

/** オフライン表示の高さ（px）を入れる CSS 変数。固定した「準備OK」バナーをその下にずらす（advice.css） */
const HEIGHT_VARIABLE = '--connection-banner-height';

/**
 * 共有モードのオフライン表示（design.md 9.12）。ヘッダーの直下に固定して出す（PageHeaderBannerContext）。
 * 読み上げのため role="status" の領域は常に置き、中身だけを出し入れする。
 * 高さ（オンラインのあいだは 0。文が折り返すと高くなる）を CSS 変数に入れ、同じく固定して出す「準備OK」バナーが
 * オフライン表示の下に隠れないようにする
 */
export function ConnectionBanner({ connection }: { connection: ConnectionStatusSource }) {
  const offline = useConnectionStatus(connection) === 'offline';
  const regionRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const region = regionRef.current;
    if (region === null) return;
    const root = document.documentElement;
    const update = () => root.style.setProperty(HEIGHT_VARIABLE, `${region.offsetHeight}px`);
    update();
    if (typeof ResizeObserver === 'undefined') return () => root.style.removeProperty(HEIGHT_VARIABLE);
    const observer = new ResizeObserver(update);
    observer.observe(region);
    return () => {
      observer.disconnect();
      root.style.removeProperty(HEIGHT_VARIABLE);
    };
  }, []);

  return (
    <div ref={regionRef} className="connection-banner-region" role="status">
      {offline && (
        <p className="connection-banner">
          <WifiOffIcon className="connection-banner__icon" />
          <span>オフラインです。最後に読み込んだ内容を表示しています（変更は保存できません）</span>
        </p>
      )}
    </div>
  );
}
