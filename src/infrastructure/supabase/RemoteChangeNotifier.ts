import type { ResumeEventSource } from '../BrowserLifecycle';

export interface RemoteChannelHandlers {
  /** 相手（または自分）の変更が届いた。中身は使わない */
  onChange(): void;
  onStatus(status: 'subscribed' | 'disconnected'): void;
}

export interface RemoteChangeNotifierOptions {
  lifecycle?: ResumeEventSource;
  /** 通知をためる時間。既定 100ms */
  coalesceMs?: number;
  /** 最後のリスナーが外れてからチャンネルを閉じるまで。既定 5000ms */
  closeDelayMs?: number;
}

/**
 * Realtime のチャンネルと「変わった」の通知（追加機能の Supabase リポジトリ共通。design-advice.md 2.6 Realtime）。
 * 通知の中身は使わず、リスナーには「取り直して」とだけ伝える。つながり直したとき・前面に戻ったときも伝える。
 * 自分の保存の通知は notifyLocal() で即座に出す
 */
export class RemoteChangeNotifier {
  private readonly listeners = new Set<() => void>();
  private close: (() => void) | null = null;
  private closeLifecycle: (() => void) | null = null;
  private closeTimer: ReturnType<typeof setTimeout> | null = null;
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private disconnected = false;
  private readonly coalesceMs: number;
  private readonly closeDelayMs: number;

  constructor(
    private readonly open: (handlers: RemoteChannelHandlers) => () => void,
    private readonly options: RemoteChangeNotifierOptions = {},
  ) {
    this.coalesceMs = options.coalesceMs ?? 100;
    this.closeDelayMs = options.closeDelayMs ?? 5000;
  }

  subscribe(listener: () => void): () => void {
    if (this.closeTimer !== null) {
      clearTimeout(this.closeTimer);
      this.closeTimer = null;
    }
    if (this.listeners.size === 0) this.start();
    this.listeners.add(listener);
    return () => {
      if (!this.listeners.delete(listener) || this.listeners.size > 0) return;
      if (this.closeDelayMs <= 0) this.stop();
      else this.closeTimer = setTimeout(() => this.stop(), this.closeDelayMs);
    };
  }

  /** 自分の保存を伝える */
  notifyLocal(): void {
    this.emit();
  }

  private start(): void {
    if (this.close !== null) return;
    this.disconnected = false;
    this.close = this.open({
      onChange: () => this.queue(),
      onStatus: (status) => {
        if (status === 'disconnected') this.disconnected = true;
        else if (this.disconnected) {
          // 切れている間の通知は失われているので取り直してもらう
          this.disconnected = false;
          this.queue();
        }
      },
    });
    this.closeLifecycle = this.options.lifecycle?.onResume(() => this.queue()) ?? null;
  }

  private stop(): void {
    this.closeTimer = null;
    this.close?.();
    this.close = null;
    this.closeLifecycle?.();
    this.closeLifecycle = null;
    if (this.flushTimer !== null) clearTimeout(this.flushTimer);
    this.flushTimer = null;
  }

  private queue(): void {
    this.flushTimer ??= setTimeout(() => {
      this.flushTimer = null;
      this.emit();
    }, this.coalesceMs);
  }

  private emit(): void {
    for (const l of [...this.listeners]) l();
  }
}
