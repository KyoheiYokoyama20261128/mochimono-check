/** 前面復帰・オンライン復帰の通知（インフラ層の中だけで使う。design.md 9.5・9.9） */
export interface ResumeEventSource {
  /** 戻り値は購読解除関数 */
  onResume(listener: () => void): () => void;
}

/** 使うブラウザの部分（テストでは偽物を渡す） */
export interface LifecycleTargets {
  window: Pick<Window, 'addEventListener' | 'removeEventListener'>;
  document: Pick<Document, 'addEventListener' | 'removeEventListener' | 'visibilityState'>;
  /** 現在時刻（ミリ秒）。既定は Date.now */
  now?: () => number;
}

/** 前面に戻った・通信が戻ったことを、この時間内の重複は1回にまとめて通知する */
export const RESUME_DEDUP_MS = 2000;

/**
 * iPhone のホーム画面アプリは裏に回ると WebSocket が止まり、その間の Realtime の通知が失われる。
 * 前面復帰（visibilitychange で visible・pageshow）とオンライン復帰（online）を知らせ、取り直しのきっかけにする。
 * 2秒以内の重複（pageshow と visibilitychange が続けて来るなど）は1回にする。
 */
export class BrowserLifecycle implements ResumeEventSource {
  private readonly listeners = new Set<() => void>();
  private readonly now: () => number;
  private lastNotifiedAt = Number.NEGATIVE_INFINITY;

  constructor(private readonly targets: LifecycleTargets = { window, document }) {
    this.now = targets.now ?? (() => Date.now());
  }

  onResume(listener: () => void): () => void {
    if (this.listeners.size === 0) this.attach();
    this.listeners.add(listener);
    return () => {
      if (!this.listeners.delete(listener)) return;
      if (this.listeners.size === 0) this.detach();
    };
  }

  private attach(): void {
    this.targets.document.addEventListener('visibilitychange', this.onVisibilityChange);
    this.targets.window.addEventListener('pageshow', this.notify);
    this.targets.window.addEventListener('online', this.notify);
  }

  private detach(): void {
    this.targets.document.removeEventListener('visibilitychange', this.onVisibilityChange);
    this.targets.window.removeEventListener('pageshow', this.notify);
    this.targets.window.removeEventListener('online', this.notify);
  }

  private readonly onVisibilityChange = (): void => {
    if (this.targets.document.visibilityState === 'visible') this.notify();
  };

  private readonly notify = (): void => {
    const now = this.now();
    if (now - this.lastNotifiedAt < RESUME_DEDUP_MS) return;
    this.lastNotifiedAt = now;
    for (const listener of [...this.listeners]) listener();
  };
}
