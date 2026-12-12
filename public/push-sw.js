/*
 * 通知（プッシュ通知。docs/design.md 5.17）。vite-plugin-pwa が作る Service Worker（sw.js）が importScripts で読み込む。
 * 中身の形は contract/push.ts の PushMessage（{ title, body, path, tag }）。ここは素の JavaScript（ビルドしない）。
 */
const PUSH_NAVIGATE_MESSAGE = 'mochimono:navigate';
// 開く場所は一覧かリストのチェック画面だけ（contract/push.ts の isPushPath と同じ）
const PUSH_PATH = /^\/(lists\/[0-9A-Za-z-]{1,64})?$/;

function pushMessageOf(event) {
  try {
    const m = event.data ? event.data.json() : null;
    if (
      m &&
      typeof m.title === 'string' &&
      m.title.length > 0 &&
      typeof m.body === 'string' &&
      typeof m.path === 'string' &&
      PUSH_PATH.test(m.path) &&
      typeof m.tag === 'string'
    ) {
      return m;
    }
  } catch (e) {
    // 読めない中身は決まった文で出す（iPhone は届いた通知を必ず出さないと、通知を止められることがある）
  }
  return { title: '持ち物チェック', body: '', path: '/', tag: '' };
}

self.addEventListener('push', (event) => {
  const m = pushMessageOf(event);
  const options = { body: m.body, icon: 'icons/icon-192.png', lang: 'ja', data: { path: m.path } };
  if (m.tag) {
    // 同じ種類・リストの通知は1つにまとめ、新しいものでも知らせる
    options.tag = m.tag;
    options.renotify = true;
  }
  event.waitUntil(self.registration.showNotification(m.title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data;
  const path = data && typeof data.path === 'string' && PUSH_PATH.test(data.path) ? data.path : '/';
  const scope = self.registration.scope;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const opened = windows.find((c) => c.url.startsWith(scope));
      if (opened) {
        // 開いているアプリを前に出し、その画面へ移る（src/infrastructure/push/pushNavigation.ts が受け取る）
        await opened.focus();
        opened.postMessage({ type: PUSH_NAVIGATE_MESSAGE, path });
        return;
      }
      await self.clients.openWindow(new URL(`./#${path}`, scope).href);
    })(),
  );
});
