import { isPushPath, PUSH_NAVIGATE_MESSAGE } from '../../../contract/push';

/** Service Worker の message を受け取る部分（テストでは偽物） */
export interface MessageSourceLike {
  addEventListener(type: 'message', listener: (event: { data: unknown }) => void): void;
  removeEventListener(type: 'message', listener: (event: { data: unknown }) => void): void;
}

function serviceWorkerContainer(): MessageSourceLike | null {
  return typeof navigator !== 'undefined' && 'serviceWorker' in navigator ? (navigator.serviceWorker as unknown as MessageSourceLike) : null;
}

/**
 * 通知を押したとき、開いていたアプリへ Service Worker（public/push-sw.js）が送る「この場所を開く」を受け取る（design.md 5.17）。
 * 場所は一覧かリストのチェック画面だけ（それ以外は無視する）。やめる関数を返す
 */
export function listenForPushNavigation(onPath: (path: string) => void, source: MessageSourceLike | null = serviceWorkerContainer()): () => void {
  if (source === null) return () => {};
  const listener = (event: { data: unknown }) => {
    const data = event.data as { type?: unknown; path?: unknown } | null;
    if (typeof data !== 'object' || data === null || data.type !== PUSH_NAVIGATE_MESSAGE || !isPushPath(data.path)) return;
    onPath(data.path);
  };
  source.addEventListener('message', listener);
  return () => source.removeEventListener('message', listener);
}
