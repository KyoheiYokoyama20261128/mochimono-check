/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

const BASE = '/mochimono-check/';
const THEME_COLOR = '#2f7d5b';

export default defineConfig({
  base: BASE,
  plugins: [
    react(),
    VitePWA({
      // 新しい版を公開したら、次に開いたときに自動で切り替える（保存データは localStorage なので影響しない）
      registerType: 'autoUpdate',
      injectRegister: 'auto',
      includeAssets: ['icons/favicon-48.png', 'icons/apple-touch-icon-180.png'],
      manifest: {
        name: '持ち物チェック',
        short_name: '持ち物',
        description: '保育園などの持ち物チェックリスト',
        lang: 'ja',
        start_url: BASE,
        scope: BASE,
        display: 'standalone',
        orientation: 'portrait',
        theme_color: THEME_COLOR,
        background_color: '#f4f6f4',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // オフラインでも起動できるよう、ビルド成果物をすべてキャッシュする
        globPatterns: ['**/*.{js,css,html,svg,png,webmanifest}'],
        navigateFallback: `${BASE}index.html`,
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  test: {
    env: { TZ: 'Asia/Tokyo' },
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
  },
});
