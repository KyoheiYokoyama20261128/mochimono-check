/**
 * 新しい版の公開で、開いたままの古い版の画面が読み込もうとした分割ファイルが無くなっていたときに、
 * アプリを一度だけ読み込み直す（design.md 4.5）。
 *
 * 公開すると新しい Service Worker がすぐに有効になり、古い版の分割ファイル（設定・登録情報の画面、pdf.js など）を
 * キャッシュから消す。GitHub Pages にも最新の版のファイルしか無いので、古い版の画面のまま設定などを開くと
 * 読み込みに失敗する。読み込み直せば新しい版の画面とファイルがそろう。
 */

/** 最後に読み込み直した時刻（ミリ秒）を入れる sessionStorage のキー */
export const STALE_RELOAD_KEY = 'mochimono-check:stale-reload-at';

/** この時間内に読み込み直したばかりなら、もう読み込み直さない（ファイルが本当に無いときに繰り返さないため） */
export const STALE_RELOAD_GUARD_MS = 10_000;

type ReloadStorage = Pick<Storage, 'getItem' | 'setItem'>;

/**
 * 読み込み直してよいかを決め、よいなら時刻を記録する。直前（`STALE_RELOAD_GUARD_MS` 以内）に読み込み直していたら false。
 * 記録できない（ストレージが使えない）ときも、繰り返しを防げないので false
 */
export function claimStaleReload(storage: ReloadStorage | undefined, now: Date): boolean {
  if (storage === undefined) return false;
  try {
    const last = Number(storage.getItem(STALE_RELOAD_KEY));
    const elapsed = now.getTime() - last;
    if (last > 0 && elapsed >= 0 && elapsed < STALE_RELOAD_GUARD_MS) return false;
    storage.setItem(STALE_RELOAD_KEY, String(now.getTime()));
    return true;
  } catch {
    return false;
  }
}

/** `installStaleVersionReload` が使う window の部分（テストで差し替える） */
export interface StaleVersionWindow {
  addEventListener(type: string, listener: () => void): void;
  readonly sessionStorage: ReloadStorage | undefined;
  readonly location: { reload(): void };
  setTimeout(handler: () => void, timeout?: number): unknown;
}

let reloadingOf: () => boolean = () => false;

/** 読み込み直そうとしているところか。エラーの画面は、そのあいだ何も出さない（一瞬だけエラーを見せないため） */
export function isReloadingForNewVersion(): boolean {
  return reloadingOf();
}

/**
 * 分割ファイルの読み込みに失敗したら（Vite が出す `vite:preloadError`）読み込み直す。起動の最初に1回だけ呼ぶ。
 * エラーそのものは止めない。画面の切り替えでの失敗は、エラーの画面に切り替わって URL が開こうとした画面のものに
 * なってから読み込み直すので、読み込み直したあとはその画面が開く
 */
export function installStaleVersionReload(win: StaleVersionWindow, now: () => Date = () => new Date()): void {
  let reloading = false;
  reloadingOf = () => reloading;
  win.addEventListener('vite:preloadError', () => {
    if (reloading) return;
    let storage: ReloadStorage | undefined;
    try {
      storage = win.sessionStorage;
    } catch {
      storage = undefined;
    }
    if (!claimStaleReload(storage, now())) return;
    reloading = true;
    win.setTimeout(() => win.location.reload(), 0);
  });
}
