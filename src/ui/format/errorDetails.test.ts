import { describe, expect, it } from 'vitest';
import { ERROR_TEXT_MAX, errorDetailLines, errorText } from './errorDetails';

describe('errorDetailLines', () => {
  it('エラーの文・画面・版・日時（端末の時刻）を並べる', () => {
    const error = new TypeError(
      'Failed to fetch dynamically imported module: https://example.github.io/mochimono-check/assets/settingsPages-2dVctXfr.js',
    );
    expect(errorDetailLines({ error, screen: '#/settings', buildId: '41c36a1', at: new Date('2026-12-06T03:22:05Z') })).toEqual([
      {
        label: 'エラー',
        value: 'TypeError: Failed to fetch dynamically imported module: https://example.github.io/mochimono-check/assets/settingsPages-2dVctXfr.js',
      },
      { label: '画面', value: '#/settings' },
      { label: '版', value: '41c36a1' },
      { label: '日時', value: '2026/12/06 12:22:05' },
    ]);
  });

  it('画面が空（一覧）なら #/ と出す', () => {
    const lines = errorDetailLines({ error: 'x', screen: '', buildId: 'local', at: new Date('2026-01-02T00:00:00Z') });
    expect(lines[1]).toEqual({ label: '画面', value: '#/' });
    expect(lines[3]).toEqual({ label: '日時', value: '2026/01/02 09:00:00' });
  });
});

describe('errorText', () => {
  it('Error は「名前: 文」、文が無ければ名前だけ', () => {
    expect(errorText(new RangeError('範囲外'))).toBe('RangeError: 範囲外');
    expect(errorText(new Error(''))).toBe('Error');
  });

  it('独自のエラーの名前もそのまま出す', () => {
    class CorruptDataError extends Error {
      name = 'CorruptDataError';
    }
    expect(errorText(new CorruptDataError('保存データが壊れています'))).toBe('CorruptDataError: 保存データが壊れています');
  });

  it('ルーターのエラー応答は状態コードと文', () => {
    const response = { status: 405, statusText: 'Method Not Allowed', internal: true, data: null };
    expect(errorText(response)).toBe('405 Method Not Allowed');
  });

  it('文字列・オブジェクト・undefined も1行の文にする', () => {
    expect(errorText('壊れた')).toBe('壊れた');
    expect(errorText({ code: 'PGRST301', message: 'JWT expired' })).toBe('{"code":"PGRST301","message":"JWT expired"}');
    expect(errorText(undefined)).toBe('undefined');
    expect(errorText(null)).toBe('null');
  });

  it('改行や続く空白は1つの空白にし、空なら（内容なし）', () => {
    expect(errorText(new Error('1行目\n  2行目'))).toBe('Error: 1行目 2行目');
    expect(errorText('   ')).toBe('（内容なし）');
  });

  it('文字列にできないもの（循環参照）も落ちない', () => {
    const loop: Record<string, unknown> = {};
    loop.self = loop;
    expect(errorText(loop)).toBe('[object Object]');
  });

  it('長い文は上限の文字数で切って … を付ける（絵文字などを途中で割らない）', () => {
    const text = errorText('あ'.repeat(ERROR_TEXT_MAX + 50));
    expect(Array.from(text)).toHaveLength(ERROR_TEXT_MAX);
    expect(text.endsWith('…')).toBe(true);
    expect(errorText('🚃'.repeat(ERROR_TEXT_MAX))).toBe('🚃'.repeat(ERROR_TEXT_MAX));
    expect(Array.from(errorText('🚃'.repeat(ERROR_TEXT_MAX + 1)))).toHaveLength(ERROR_TEXT_MAX);
  });
});
