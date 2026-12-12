import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
    // Cloudflare Workers は UTC で動く。日本時間は jst.ts で +9時間して計算する（端末ローカルの時刻に頼らない）
    env: { TZ: 'UTC' },
  },
});
