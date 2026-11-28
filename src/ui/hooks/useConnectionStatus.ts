import { useSyncExternalStore } from 'react';
import type { ConnectionStatus, ConnectionStatusSource } from '../../application/ConnectionStatus';

/** 通信できるか（共有モードのオフライン表示）。変わると再描画する */
export function useConnectionStatus(connection: ConnectionStatusSource): ConnectionStatus {
  return useSyncExternalStore(
    (onChange) => connection.subscribe(onChange),
    () => connection.getStatus(),
  );
}
