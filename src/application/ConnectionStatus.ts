/** 通信できるか（共有モードのバナー表示用。実装は infrastructure/BrowserConnectionStatus） */
export type ConnectionStatus = 'online' | 'offline';

export interface ConnectionStatusSource {
  getStatus(): ConnectionStatus;
  /** 変化を通知する。戻り値は購読解除関数 */
  subscribe(listener: (status: ConnectionStatus) => void): () => void;
}
