import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist', 'dev-dist', 'node_modules'] },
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
      'no-restricted-globals': ['error', 'window', 'localStorage', 'document'],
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
