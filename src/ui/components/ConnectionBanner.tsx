import type { ConnectionStatusSource } from '../../application/ConnectionStatus';
import { useConnectionStatus } from '../hooks/useConnectionStatus';
import { WifiOffIcon } from './icons';

/**
 * 共有モードのオフライン表示（design.md 9.12）。ヘッダーの直下に固定して出す（PageHeaderBannerContext）。
 * 読み上げのため role="status" の領域は常に置き、中身だけを出し入れする
 */
export function ConnectionBanner({ connection }: { connection: ConnectionStatusSource }) {
  const offline = useConnectionStatus(connection) === 'offline';
  return (
    <div className="connection-banner-region" role="status">
      {offline && (
        <p className="connection-banner">
          <WifiOffIcon className="connection-banner__icon" />
          <span>オフラインです。最後に読み込んだ内容を表示しています（変更は保存できません）</span>
        </p>
      )}
    </div>
  );
}
