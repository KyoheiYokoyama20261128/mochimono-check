import { describe, expect, it, vi } from 'vitest';
import { WebSpeechSpeaker, type SpeechEnvironment } from './WebSpeechSpeaker';

class FakeUtterance {
  lang = '';
  rate = 1;
  voice: unknown = null;
  constructor(readonly text: string) {}
}

function setUp(enabled = true, voices: { lang: string; name: string }[] = [{ lang: 'en-US', name: 'en' }, { lang: 'ja-JP', name: 'ja' }]) {
  const spoken: FakeUtterance[] = [];
  const synth = {
    speak: vi.fn((u: SpeechSynthesisUtterance) => {
      spoken.push(u as unknown as FakeUtterance);
    }),
    cancel: vi.fn(),
    getVoices: () => voices as unknown as SpeechSynthesisVoice[],
  };
  const env: SpeechEnvironment = {
    speechSynthesis: synth,
    SpeechSynthesisUtterance: FakeUtterance as unknown as new (text: string) => SpeechSynthesisUtterance,
  };
  const speaker = new WebSpeechSpeaker({ isEnabled: () => enabled, setEnabled: () => undefined }, env);
  return { speaker, synth, spoken };
}

describe('WebSpeechSpeaker（design.md 5.14）', () => {
  it('前の読み上げを止めてから、日本語の声で読み上げる', () => {
    const { speaker, synth, spoken } = setUp();
    speaker.speak('きがえ、3つ');
    expect(synth.cancel).toHaveBeenCalledOnce();
    expect(spoken).toHaveLength(1);
    expect(spoken[0]!.text).toBe('きがえ、3つ');
    expect(spoken[0]!.lang).toBe('ja-JP');
    expect(spoken[0]!.voice).toEqual({ lang: 'ja-JP', name: 'ja' });
  });

  it('日本語の声が無くても言語を ja-JP にして読み上げる', () => {
    const { speaker, spoken } = setUp(true, []);
    speaker.speak('タオル');
    expect(spoken[0]!.lang).toBe('ja-JP');
    expect(spoken[0]!.voice).toBeNull();
  });

  it('効果音をオフにしている端末では読み上げない', () => {
    const { speaker, synth } = setUp(false);
    speaker.speak('タオル');
    expect(synth.speak).not.toHaveBeenCalled();
  });

  it('音声合成の無い端末では何もしない', () => {
    expect(() => new WebSpeechSpeaker({ isEnabled: () => true, setEnabled: () => undefined }, {}).speak('タオル')).not.toThrow();
  });

  it('失敗しても例外にしない（警告だけ）', () => {
    const warn = vi.fn();
    const env: SpeechEnvironment = {
      speechSynthesis: {
        speak: () => {
          throw new Error('not allowed');
        },
        cancel: () => undefined,
        getVoices: () => [],
      },
      SpeechSynthesisUtterance: FakeUtterance as unknown as new (text: string) => SpeechSynthesisUtterance,
    };
    new WebSpeechSpeaker({ isEnabled: () => true, setEnabled: () => undefined }, env, { warn }).speak('タオル');
    expect(warn).toHaveBeenCalledOnce();
  });
});
