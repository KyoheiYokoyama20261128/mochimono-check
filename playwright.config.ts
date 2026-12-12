import { defineConfig } from '@playwright/test';

/**
 * 画面を通しで確かめるテスト（design.md 7.1）。`npm run e2e` で、開発サーバーを2つ（ローカルモードと、
 * Supabase の代わりに偽物を使う共有モード `VITE_FAKE_SHARED=1`）立ち上げて Chromium で動かす。
 * Open-Meteo・holidays-jp・中継サーバー・Supabase には接続しない（e2e/support.ts で通信を差し替える）
 */
const LOCAL_PORT = 5174;
const SHARED_PORT = 5175;
const BASE = '/mochimono-check/';

// iPhone の画面の大きさ（ブラウザは CI に入れやすい Chromium）
const phone = {
  browserName: 'chromium' as const,
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
  locale: 'ja-JP',
  timezoneId: 'Asia/Tokyo',
};

// 2つ同時に立ち上げるので、Vite の「同じプロジェクトの開発サーバーは1つ」の確認を外す（--bypass-lock）
// Supabase の変数があると共有モードの本物につながるので、開発サーバーには渡さない
const env = { VITE_SUPABASE_URL: '', VITE_SUPABASE_ANON_KEY: '', VITE_ADVICE_RELAY_URL: '' };

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['github']] : 'list',
  use: { ...phone, trace: 'off', screenshot: 'only-on-failure' },
  projects: [
    { name: 'local', testMatch: 'local/**/*.spec.ts', use: { baseURL: `http://localhost:${LOCAL_PORT}${BASE}` } },
    { name: 'shared', testMatch: 'shared/**/*.spec.ts', use: { baseURL: `http://localhost:${SHARED_PORT}${BASE}` } },
  ],
  webServer: [
    {
      command: `npx vite --port ${LOCAL_PORT} --strictPort --bypass-lock`,
      url: `http://localhost:${LOCAL_PORT}${BASE}`,
      env,
      reuseExistingServer: !process.env.CI,
    },
    {
      command: `npx vite --port ${SHARED_PORT} --strictPort --bypass-lock`,
      url: `http://localhost:${SHARED_PORT}${BASE}`,
      env: { ...env, VITE_FAKE_SHARED: '1' },
      reuseExistingServer: !process.env.CI,
    },
  ],
});
