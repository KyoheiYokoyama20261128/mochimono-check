import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist', 'dev-dist', 'node_modules', 'test-results', 'playwright-report', '.claude', 'worker/node_modules', 'worker/.wrangler'] },
  {
    files: ['**/*.{ts,tsx}'],
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    languageOptions: { ecmaVersion: 2022, globals: globals.browser },
    plugins: { 'react-hooks': reactHooks },
    rules: { ...reactHooks.configs.recommended.rules },
  },
  {
    // ドメイン層は他レイヤー・React に依存しない
    files: ['src/domain/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['**/application/**', '**/infrastructure/**', '**/ui/**'], message: 'domain から他レイヤーを import しない' },
            { group: ['react', 'react-dom', 'react-router'], message: 'domain は React に依存しない' },
          ],
        },
      ],
      'no-restricted-globals': ['error', 'window', 'localStorage', 'document', 'navigator', 'crypto'],
      // 現在時刻は now 引数で受け取る（design.md 2.1）。引数付きの new Date(x) は使ってよい
      'no-restricted-syntax': [
        'error',
        {
          selector: "NewExpression[callee.name='Date'][arguments.length=0]",
          message: 'domain では new Date() で現在時刻を取らない。now: Date を引数で受け取る',
        },
        {
          selector: "CallExpression[callee.object.name='Date'][callee.property.name='now']",
          message: 'domain では Date.now() を使わない。now: Date を引数で受け取る',
        },
      ],
    },
  },
  {
    // アプリケーション層は UI・インフラに依存しない
    files: ['src/application/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: [{ group: ['**/ui/**', '**/infrastructure/**'], message: 'application から ui / infrastructure を import しない（テストを除く）' }] },
      ],
    },
  },
  {
    files: ['src/application/**/*.test.ts'],
    rules: { 'no-restricted-imports': 'off' },
  },
);
