import { ValidationError } from '../checklist/errors';

/** 1語の最大文字数 */
export const AUDIENCE_KEYWORD_MAX_LENGTH = 20;
/** 語の最大数 */
export const AUDIENCE_KEYWORDS_MAX = 20;

/**
 * 表記ゆれを吸収した比較用の文字列。
 * NFKC（全角英数→半角・半角カナ→全角）、カタカナ→ひらがな、空白の除去、英字の小文字化。
 */
export function normalizeAudienceText(text: string): string {
  const nfkc = text.normalize('NFKC');
  let out = '';
  for (const ch of nfkc) {
    const code = ch.codePointAt(0) ?? 0;
    // カタカナ（ァ〜ヶ）→ ひらがな
    out += code >= 0x30a1 && code <= 0x30f6 ? String.fromCodePoint(code - 0x60) : ch;
  }
  return out.replace(/\s+/gu, '').toLowerCase();
}

/** 1つの入力に複数の語を書いたときの区切り（読点・カンマ・中黒・スラッシュ） */
const WORD_SEPARATORS = /[、,，・/／]/u;

/** 語の末尾の「組」「ぐみ」を外す（「さくら組」→「さくら」） */
function stripClassSuffix(normalized: string): string {
  const stripped = normalized.replace(/(組|ぐみ)$/u, '');
  return stripped.length > 0 ? stripped : normalized;
}

/**
 * 「自分向けとみなす語」の一覧（値オブジェクト。design-advice.md 1.1、Q-A11）。
 * 例: ["さくら", "幼児", "3歳児", "各クラス", "全体"]
 */
export class AudienceKeywords {
  private readonly normalized: readonly string[];

  private constructor(readonly words: readonly string[]) {
    this.normalized = words.map((w) => stripClassSuffix(normalizeAudienceText(w)));
    Object.freeze(this);
  }

  static empty(): AudienceKeywords {
    return new AudienceKeywords([]);
  }

  /**
   * 区切り（「、」「,」「・」「/」）で分け、前後空白の除去・空の除去・重複の除去をして作る。長すぎ・多すぎは ValidationError。
   * 「さくら、幼児」は「さくら」「幼児」の2語になる（保存済みの1語もここで分かれる）
   */
  static of(words: readonly string[]): AudienceKeywords {
    const result: string[] = [];
    const seen = new Set<string>();
    for (const raw of words) {
      if (typeof raw !== 'string') throw new ValidationError('語が不正です', 'audienceKeywords');
      for (const part of raw.split(WORD_SEPARATORS)) {
        const w = part.trim();
        if (w.length === 0) continue;
        if ([...w].length > AUDIENCE_KEYWORD_MAX_LENGTH) {
          throw new ValidationError(`語は${AUDIENCE_KEYWORD_MAX_LENGTH}文字以内にしてください`, 'audienceKeywords');
        }
        const key = stripClassSuffix(normalizeAudienceText(w));
        if (seen.has(key)) continue;
        seen.add(key);
        result.push(w);
      }
    }
    if (result.length > AUDIENCE_KEYWORDS_MAX) {
      throw new ValidationError(`語は${AUDIENCE_KEYWORDS_MAX}個までにしてください`, 'audienceKeywords');
    }
    return new AudienceKeywords(Object.freeze(result));
  }

  /** 同じ語とみなすための照合キー（「さくら組」と「サクラ」は同じキー） */
  static keyOf(word: string): string {
    return stripClassSuffix(normalizeAudienceText(word.trim()));
  }

  /** 登録した語のうち、keyOf が同じ語（無ければ null） */
  find(word: string): string | null {
    const key = AudienceKeywords.keyOf(word);
    const i = this.normalized.indexOf(key);
    return i < 0 ? null : (this.words[i] ?? null);
  }

  /** 条件に合う語だけの新しいインスタンス */
  only(keep: (word: string) => boolean): AudienceKeywords {
    return AudienceKeywords.of(this.words.filter(keep));
  }

  get isEmpty(): boolean {
    return this.words.length === 0;
  }

  /**
   * 項目の対象に対して表示するか。
   * 対象が空（記載なし）なら true。語が未登録なら true（絞り込まない）。
   * それ以外は、どれかの対象に、どれかの語が含まれれば true。
   */
  isTargetOf(targets: readonly string[]): boolean {
    if (targets.length === 0 || this.normalized.length === 0) return true;
    const normalizedTargets = targets.map(normalizeAudienceText);
    return normalizedTargets.some((t) => this.normalized.some((k) => t.includes(k)));
  }

  /** 語を足した新しいインスタンス */
  with(word: string): AudienceKeywords {
    return AudienceKeywords.of([...this.words, word]);
  }

  /** 語を除いた新しいインスタンス */
  without(word: string): AudienceKeywords {
    return AudienceKeywords.of(this.words.filter((w) => w !== word));
  }
}
