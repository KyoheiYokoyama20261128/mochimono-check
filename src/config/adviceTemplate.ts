import type { AdviceSectionSpec } from '../domain/advice/AdviceTemplate';

/**
 * アドバイスの出力テンプレート（design-advice.md 1.1、Q-A25）。
 * 欄を足す・言い方を変えるときはここだけを直す。画面からは編集しない。
 */
export const ADVICE_TEMPLATE: readonly AdviceSectionSpec[] = [
  {
    id: 'note',
    label: 'ひとこと',
    instruction:
      '対象日の天気予報（気温・雨・風）と対象日の情報（行事・持ち物・提出物・給食など）の両方から、服装・雨具・持ち物などで特に気をつけることを、保護者へのひとことにまとめる。大事なものから1〜2文',
    maxLength: 100,
  },
];
