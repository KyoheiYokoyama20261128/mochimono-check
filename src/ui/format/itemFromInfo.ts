import { NAME_MAX_LENGTH } from '../../domain/checklist/validation';

/**
 * 登録した情報（明日の情報の1項目）から作る持ち物の名前の下書き（design.md 5.10）。
 * 改行・続く空白（全角も）を1つの空白にまとめ、先頭の30文字（コードポイント単位）にする。
 * 利用者が追加シートで直してから保存する（直接は保存しない）
 */
export function itemNameFromInfo(content: string): string {
  const flat = content.replace(/\s+/gu, ' ').trim();
  return [...flat].slice(0, NAME_MAX_LENGTH).join('').trim();
}

