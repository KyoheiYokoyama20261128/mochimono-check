import { DomainError } from '../checklist/errors';

/** アドバイスの出力テンプレートの1欄（design-advice.md 1.1） */
export interface AdviceSectionSpec {
  /** 'note' など。英小文字・数字・-（1〜20文字） */
  id: string;
  /** 画面の見出し */
  label: string;
  /** Gemini への説明 */
  instruction: string;
  /** 1欄の最大文字数（10〜120） */
  maxLength: number;
}

export class InvalidTemplateError extends DomainError {}

const ID_PATTERN = /^[a-z0-9-]{1,20}$/;

/** アドバイスの出力テンプレート（欄の並び。1〜5欄、id の重複なし） */
export class AdviceTemplate {
  private constructor(readonly sections: readonly AdviceSectionSpec[]) {
    Object.freeze(this);
  }

  static of(sections: readonly AdviceSectionSpec[]): AdviceTemplate {
    if (sections.length < 1 || sections.length > 5) throw new InvalidTemplateError('テンプレートの欄は1〜5個です');
    const ids = new Set<string>();
    const copied = sections.map((s) => {
      if (!ID_PATTERN.test(s.id)) throw new InvalidTemplateError(`欄の id が不正です（${s.id}）`);
      if (ids.has(s.id)) throw new InvalidTemplateError(`欄の id が重複しています（${s.id}）`);
      ids.add(s.id);
      if (s.label.trim().length === 0 || [...s.label].length > 20) throw new InvalidTemplateError('欄の見出しが不正です');
      if (s.instruction.trim().length === 0 || [...s.instruction].length > 200) {
        throw new InvalidTemplateError('欄の説明が不正です');
      }
      if (!Number.isInteger(s.maxLength) || s.maxLength < 10 || s.maxLength > 120) {
        throw new InvalidTemplateError('欄の最大文字数は10〜120です');
      }
      return Object.freeze({ ...s });
    });
    return new AdviceTemplate(Object.freeze(copied));
  }
}
