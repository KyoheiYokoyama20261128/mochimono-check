/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// PWA（vite-plugin-pwa）はステップ12で追加する
export default defineConfig({
  base: '/mochimono-check/',
  plugins: [react()],
  test: {
    env: { TZ: 'Asia/Tokyo' },
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
  },
});
