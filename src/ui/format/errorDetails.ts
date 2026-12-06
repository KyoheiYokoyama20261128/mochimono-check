import { isRouteErrorResponse } from 'react-router';

/** エラーの文の長さの上限（スクリーンショット1枚に収めるため） */
export const ERROR_TEXT_MAX = 300;

/** エラーの画面の「詳しい内容」の1行 */
export interface ErrorDetailLine {
  label: string;
  value: string;
}

/**
 * 想定外のエラーの画面に、たたんで出す「詳しい内容」（design.md 4.4）。スクリーンショットで原因が分かるよう、
 * エラーの文・開いていた画面・アプリの版・起きた日時（端末の時刻）を並べる。どこにも送らない
 */
export function errorDetailLines(input: { error: unknown; screen: string; buildId: string; at: Date }): ErrorDetailLine[] {
  return [
    { label: 'エラー', value: errorText(input.error) },
    { label: '画面', value: input.screen === '' ? '#/' : input.screen },
    { label: '版', value: input.buildId },
    { label: '日時', value: dateTimeText(input.at) },
  ];
}

/** エラーを1行の文にする（長ければ `ERROR_TEXT_MAX` 文字で切る） */
export function errorText(error: unknown): string {
  return truncate(rawErrorText(error).replace(/\s+/g, ' ').trim() || '（内容なし）');
}

function rawErrorText(error: unknown): string {
  if (isRouteErrorResponse(error)) return `${error.status} ${error.statusText}`;
  if (error instanceof Error) return error.message === '' ? error.name : `${error.name}: ${error.message}`;
  if (typeof error === 'string') return error;
  if (error === undefined) return 'undefined';
  try {
    return JSON.stringify(error) ?? String(error);
  } catch {
    return String(error);
  }
}

function truncate(text: string): string {
  const chars = Array.from(text);
  return chars.length <= ERROR_TEXT_MAX ? text : `${chars.slice(0, ERROR_TEXT_MAX - 1).join('')}…`;
}

const pad = (n: number) => String(n).padStart(2, '0');

function dateTimeText(at: Date): string {
  return `${at.getFullYear()}/${pad(at.getMonth() + 1)}/${pad(at.getDate())} ${pad(at.getHours())}:${pad(at.getMinutes())}:${pad(at.getSeconds())}`;
}
