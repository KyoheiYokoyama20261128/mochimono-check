import type { SoundPreferenceStore } from '../../application/SoundFeedback';
import type { Speaker } from '../../application/Speaker';

/** 使う音声合成の部分（テストでは偽物） */
export interface SpeechEnvironment {
  speechSynthesis?: Pick<SpeechSynthesis, 'speak' | 'cancel' | 'getVoices'> | undefined;
  SpeechSynthesisUtterance?: (new (text: string) => SpeechSynthesisUtterance) | undefined;
}

/** ブラウザの音声合成。無い環境（テスト・古い端末）では空 */
export function browserSpeechEnvironment(): SpeechEnvironment {
  if (typeof window === 'undefined') return {};
  return { speechSynthesis: window.speechSynthesis, SpeechSynthesisUtterance: window.SpeechSynthesisUtterance };
}

/**
 * 端末の音声合成（Web Speech API）で日本語で読み上げる（design.md 5.14）。外部には送らない。
 * 効果音をオフにしている端末・音声合成の無い端末では何もしない。失敗は警告だけ（チェックは止めない）
 */
export class WebSpeechSpeaker implements Speaker {
  constructor(
    private readonly preference: SoundPreferenceStore,
    private readonly env: SpeechEnvironment,
    private readonly logger: Pick<Console, 'warn'> = console,
  ) {}

  speak(text: string): void {
    if (!this.preference.isEnabled()) return;
    const synth = this.env.speechSynthesis;
    const Utterance = this.env.SpeechSynthesisUtterance;
    if (synth === undefined || Utterance === undefined) return;
    try {
      // 続けてタップしたら前の読み上げは止める
      synth.cancel();
      const utterance = new Utterance(text);
      utterance.lang = 'ja-JP';
      utterance.rate = 0.9;
      const voice = synth.getVoices().find((v) => v.lang === 'ja-JP' || v.lang.startsWith('ja'));
      if (voice !== undefined) utterance.voice = voice;
      synth.speak(utterance);
    } catch (e) {
      this.logger.warn('[mochimono-check] 読み上げできませんでした', e);
    }
  }
}
