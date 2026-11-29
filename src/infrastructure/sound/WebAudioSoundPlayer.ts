import type { SoundKind, SoundPlayer } from '../../application/SoundFeedback';

/*
 * Web Audio API で効果音を合成して鳴らす（design.md 4.6）。音声ファイルは使わない。
 * テストで偽物を渡せるよう、使う部分だけの型を定義する（本物の AudioContext はそのまま当てはまる）
 */

export interface AudioParamLike {
  setValueAtTime(value: number, time: number): unknown;
  linearRampToValueAtTime(value: number, time: number): unknown;
  exponentialRampToValueAtTime(value: number, time: number): unknown;
}

export interface OscillatorLike {
  type: OscillatorType;
  readonly frequency: AudioParamLike;
  connect(destination: unknown): unknown;
  start(when: number): void;
  stop(when: number): void;
}

export interface GainLike {
  readonly gain: AudioParamLike;
  connect(destination: unknown): unknown;
}

export interface AudioContextLike {
  /** 'suspended' | 'running' | 'closed'（iOS は 'interrupted' もある） */
  readonly state: string;
  readonly currentTime: number;
  readonly destination: unknown;
  resume(): Promise<void>;
  createOscillator(): OscillatorLike;
  createGain(): GainLike;
}

/** Safari 16.4 以降の navigator.audioSession */
export interface AudioSessionLike {
  type: string;
}

export interface WebAudioEnvironment {
  /** AudioContext を作る。使えない環境では null（例外を投げてもよい） */
  createContext(): AudioContextLike | null;
  /** navigator.audioSession。無い環境では undefined */
  audioSession(): AudioSessionLike | undefined;
}

type AudioContextConstructor = new () => AudioContextLike;

/** ブラウザの実装（AudioContext / webkitAudioContext と navigator.audioSession） */
export function browserAudioEnvironment(): WebAudioEnvironment {
  return {
    createContext() {
      const scope = globalThis as { AudioContext?: AudioContextConstructor; webkitAudioContext?: AudioContextConstructor };
      const Ctor = scope.AudioContext ?? scope.webkitAudioContext;
      return Ctor === undefined ? null : new Ctor();
    },
    audioSession() {
      if (typeof navigator === 'undefined') return undefined;
      return (navigator as Navigator & { audioSession?: AudioSessionLike }).audioSession;
    },
  };
}

/** 1つの音（オシレーター1つ）。時間は秒 */
interface Tone {
  type: OscillatorType;
  /** 周波数（Hz）。glideTo があれば短く滑らせる */
  frequency: number;
  glideTo?: number;
  offset: number;
  duration: number;
  peak: number;
}

const ATTACK = 0.008;
const SILENT = 0.0001;
const START_DELAY = 0.01;

/** ピロリンの音（C6・E6・G6・C7 を 70ms ずつずらして上がる） */
const READY_NOTES = [1046.5, 1318.5, 1568, 2093];

export const SOUNDS: Readonly<Record<SoundKind, readonly Tone[]>> = {
  // ポン: 柔らかい正弦波が少し下がる
  check: [{ type: 'sine', frequency: 880, glideTo: 660, offset: 0, duration: 0.2, peak: 0.16 }],
  ready: READY_NOTES.map((frequency, i) => ({
    type: 'triangle' as const,
    frequency,
    offset: i * 0.07,
    duration: i === READY_NOTES.length - 1 ? 0.3 : 0.22,
    peak: 0.12,
  })),
};

/** 音の長さ（秒）。最後の音が止まるまで */
export function soundDuration(kind: SoundKind): number {
  return Math.max(...SOUNDS[kind].map((t) => t.offset + t.duration)) + 0.02;
}

/**
 * 効果音のプレーヤー。enabled() が false なら prime も play も何もしない（AudioContext も作らない）。
 * Web Audio が使えない・例外が出たときも何もしない（例外を投げない）
 */
export class WebAudioSoundPlayer implements SoundPlayer {
  private context: AudioContextLike | null = null;
  private unavailable = false;

  constructor(
    private readonly preference: { isEnabled(): boolean },
    private readonly env: WebAudioEnvironment = browserAudioEnvironment(),
  ) {}

  prime(): void {
    try {
      if (!this.preference.isEnabled()) return;
      const context = this.ensureContext();
      if (context !== null) this.resume(context);
    } catch {
      // 鳴らせなくてもチェック自体には影響させない
    }
  }

  play(kind: SoundKind): void {
    try {
      if (!this.preference.isEnabled()) return;
      const context = this.ensureContext();
      if (context === null) return;
      if (context.state !== 'running') this.resume(context);
      const start = context.currentTime + START_DELAY;
      for (const tone of SOUNDS[kind]) this.schedule(context, tone, start + tone.offset);
    } catch {
      // 同上
    }
  }

  private ensureContext(): AudioContextLike | null {
    if (this.context !== null && this.context.state !== 'closed') return this.context;
    if (this.unavailable) return null;
    // ほかのアプリの音を止めず、消音スイッチに従う（Safari 16.4+）。AudioContext を作る前に設定する
    try {
      const session = this.env.audioSession();
      if (session !== undefined && session !== null) session.type = 'ambient';
    } catch {
      // 対応していなければそのまま
    }
    const context = this.env.createContext();
    if (context === null) {
      this.unavailable = true;
      return null;
    }
    this.context = context;
    return context;
  }

  private resume(context: AudioContextLike): void {
    if (context.state === 'running') return;
    context.resume().catch(() => {});
  }

  private schedule(context: AudioContextLike, tone: Tone, at: number): void {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = tone.type;
    oscillator.frequency.setValueAtTime(tone.frequency, at);
    if (tone.glideTo !== undefined) oscillator.frequency.exponentialRampToValueAtTime(tone.glideTo, at + tone.duration * 0.6);
    // 0 から立ち上げ、ほぼ 0 まで下げてから止める（クリック音を出さない）
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(tone.peak, at + ATTACK);
    gain.gain.exponentialRampToValueAtTime(SILENT, at + tone.duration);
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start(at);
    oscillator.stop(at + tone.duration + 0.02);
  }
}
