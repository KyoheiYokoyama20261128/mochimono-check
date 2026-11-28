import type { ConnectionStatus, ConnectionStatusSource } from '../application/ConnectionStatus';

/** 使うブラウザの部分（テストでは偽物を渡す） */
export interface ConnectionTargets {
  navigator: Pick<Navigator, 'onLine'>;
  window: Pick<Window, 'addEventListener' | 'removeEventListener'>;
}

/** navigator.onLine と online / offline イベントで通信できるかを知らせる（design.md 9.9） */
export class BrowserConnectionStatus implements ConnectionStatusSource {
  private readonly listeners = new Set<(status: ConnectionStatus) => void>();
  private status: ConnectionStatus;

  constructor(private readonly targets: ConnectionTargets = { navigator, window }) {
    this.status = this.read();
  }

  getStatus(): ConnectionStatus {
    // 購読していない間の変化も反映する
    if (this.listeners.size === 0) this.status = this.read();
    return this.status;
  }

  subscribe(listener: (status: ConnectionStatus) => void): () => void {
    if (this.listeners.size === 0) {
      this.status = this.read();
      this.targets.window.addEventListener('online', this.onChange);
      this.targets.window.addEventListener('offline', this.onChange);
    }
    this.listeners.add(listener);
    return () => {
      if (!this.listeners.delete(listener)) return;
      if (this.listeners.size === 0) {
        this.targets.window.removeEventListener('online', this.onChange);
        this.targets.window.removeEventListener('offline', this.onChange);
      }
    };
  }

  private read(): ConnectionStatus {
    return this.targets.navigator.onLine === false ? 'offline' : 'online';
  }

  private readonly onChange = (): void => {
    const next = this.read();
    if (next === this.status) return;
    this.status = next;
    for (const listener of [...this.listeners]) listener(next);
  };
}
