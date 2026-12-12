/// <reference types="vitest/config" />
import { execSync } from 'node:child_process';
import { createReadStream, existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, normalize, sep } from 'node:path';
import { defineConfig, loadEnv, type Plugin, type UserConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

const BASE = '/mochimono-check/';
const THEME_COLOR = '#2f7d5b';

/** 共有モードの環境変数が片方だけなら本番ビルドを止める（気づかずにローカルモードで公開しないように。design.md 9.15） */
function checkSupabaseEnv(mode: string): void {
  const env = { ...loadEnv(mode, process.cwd(), 'VITE_SUPABASE_'), ...process.env };
  const url = env.VITE_SUPABASE_URL?.trim() ?? '';
  const key = env.VITE_SUPABASE_ANON_KEY?.trim() ?? '';
  if ((url === '') !== (key === '')) {
    throw new Error('VITE_SUPABASE_URL と VITE_SUPABASE_ANON_KEY は両方設定してください（どちらも未設定ならローカルモード）');
  }
}

/**
 * pdf.js が読み込む補助ファイル（日本語の文字の対応表 cmaps・標準フォント・画像の復号 wasm・色の ICC）を
 * `pdfjs/` に置く。資料の読み取り（S9）でだけ使うので、オフライン用のキャッシュには入れない（design-advice.md 1.3）
 */
const PDFJS_DIR = join(process.cwd(), 'node_modules', 'pdfjs-dist');
const PDFJS_ASSETS: Record<string, (name: string) => boolean> = {
  cmaps: (n) => n.endsWith('.bcmap'),
  standard_fonts: (n) => /\.(pfb|ttf)$/.test(n),
  wasm: (n) => /^(jbig2|openjpeg)(\.wasm|_nowasm_fallback\.js)$/.test(n) || n === 'qcms_bg.wasm',
  iccs: (n) => n.endsWith('.icc'),
};

function pdfjsAssets(): Plugin {
  const files = () =>
    Object.entries(PDFJS_ASSETS).flatMap(([dir, keep]) =>
      existsSync(join(PDFJS_DIR, dir)) ? readdirSync(join(PDFJS_DIR, dir)).filter(keep).map((name) => `${dir}/${name}`) : [],
    );
  return {
    name: 'mochimono-pdfjs-assets',
    configureServer(server) {
      const prefix = `${BASE}pdfjs/`;
      server.middlewares.use((req, res, next) => {
        const url = req.url?.split('?')[0] ?? '';
        if (!url.startsWith(prefix)) return next();
        const rel = normalize(decodeURIComponent(url.slice(prefix.length)));
        const [dir, name] = rel.split(sep);
        const keep = dir === undefined ? undefined : PDFJS_ASSETS[dir];
        if (keep === undefined || name === undefined || rel.split(sep).length !== 2 || !keep(name)) return next();
        const path = join(PDFJS_DIR, dir as string, name);
        if (!existsSync(path) || !statSync(path).isFile()) return next();
        res.setHeader('Content-Type', name.endsWith('.wasm') ? 'application/wasm' : name.endsWith('.js') ? 'text/javascript' : 'application/octet-stream');
        createReadStream(path).pipe(res);
      });
    },
    generateBundle() {
      for (const file of files()) {
        this.emitFile({ type: 'asset', fileName: `pdfjs/${file}`, source: readFileSync(join(PDFJS_DIR, file)) });
      }
    },
  };
}

/** エラーの画面の「詳しい内容」に出すアプリの版（コミットの短い ID。design.md 4.4）。GitHub Actions では GITHUB_SHA */
function buildId(): string {
  const sha = process.env.GITHUB_SHA?.trim();
  if (sha) return sha.slice(0, 7);
  try {
    return execSync('git rev-parse --short=7 HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() || 'local';
  } catch {
    return 'local';
  }
}

const config = {
  base: BASE,
  define: { __APP_BUILD_ID__: JSON.stringify(buildId()) },
  plugins: [
    react(),
    pdfjsAssets(),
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
        // オフラインでも起動できるよう、ビルド成果物をすべてキャッシュする（mp3 は準備OKの効果音。design.md 4.6）
        globPatterns: ['**/*.{js,css,html,svg,png,webmanifest,mp3}'],
        // pdf.js（資料の読み取りでだけ使う。大きい）はキャッシュしない。読み取りはオンラインが前提
        globIgnores: ['pdfjs/**', 'assets/pdf.worker*', 'assets/pdf-*'],
        navigateFallback: `${BASE}index.html`,
        cleanupOutdatedCaches: true,
        // 通知の受け取りと、押したときの画面の移動（public/push-sw.js。design.md 5.17）
        importScripts: ['push-sw.js'],
      },
    }),
  ],
  test: {
    env: { TZ: 'Asia/Tokyo' },
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx', 'contract/**/*.test.ts'],
  },
} satisfies UserConfig;

export default defineConfig(({ command, mode }) => {
  if (command === 'build') checkSupabaseEnv(mode);
  return config;
});
