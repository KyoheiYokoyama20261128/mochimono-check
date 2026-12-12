import { describe, expect, it } from 'vitest';
import { kidsSpeechText } from './kidsSpeech';

describe('kidsSpeechText（design.md 5.14）', () => {
  it('数量が1なら名前だけ', () => {
    expect(kidsSpeechText('れんらくちょう', 1)).toBe('れんらくちょう');
  });

  it('数量が2〜9なら「3つ」', () => {
    expect(kidsSpeechText('きがえ', 3)).toBe('きがえ、3つ');
    expect(kidsSpeechText('タオル', 2)).toBe('タオル、2つ');
    expect(kidsSpeechText('タオル', 9)).toBe('タオル、9つ');
  });

  it('数量が10以上なら「12こ」', () => {
    expect(kidsSpeechText('オムツ', 10)).toBe('オムツ、10こ');
    expect(kidsSpeechText('オムツ', 12)).toBe('オムツ、12こ');
  });
});
