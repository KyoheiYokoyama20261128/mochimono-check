import type { SoundKind, SoundPlayer } from '../../application/SoundFeedback';

/*
 * Web Audio API で効果音を鳴らす（design.md 4.6）。ポンは合成、準備OKは音声ファイル（mp3）を再生する。
 * 音声ファイルはチェック画面を開いたときに先に読み込み（preload）、鳴らす時点で読み込み中なら少し待つ。
 * 失敗・間に合わないときは合成音で代用する。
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

/** decode した音声（中身は使わず、そのまま AudioBufferSourceNode に渡すだけ） */
export type AudioBufferLike = object;

export interface BufferSourceLike {
  buffer: AudioBufferLike | null;
  connect(destination: unknown): unknown;
  start(when: number): void;
}

export interface AudioContextLike {
  /** 'suspended' | 'running' | 'closed'（iOS は 'interrupted' もある） */
  readonly state: string;
  readonly currentTime: number;
  readonly destination: unknown;
  resume(): Promise<void>;
  close(): Promise<void>;
  createOscillator(): OscillatorLike;
  createGain(): GainLike;
  createBufferSource(): BufferSourceLike;
  /** 古い Safari はコールバック形式だけで、戻り値は undefined */
  decodeAudioData(
    data: ArrayBuffer,
    success?: (buffer: AudioBuffer) => void,
    error?: (error: DOMException) => void,
  ): Promise<AudioBufferLike> | undefined;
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
  /** 音声ファイルを読み込む。失敗したら拒否する */
  fetchArrayBuffer(url: string): Promise<ArrayBuffer>;
  /**
   * アプリが裏に回った（画面ロック・ほかのアプリへの切り替え）ときに呼ぶ関数を登録する。
   * 戻り値は登録の解除。ブラウザ以外の環境では何もしない
   */
  onHidden(listener: () => void): () => void;
  /** ms ミリ秒後に callback を呼ぶ。戻り値は取り消し */
  setTimer(ms: number, callback: () => void): () => void;
}

export interface WebAudioSoundPlayerOptions {
  /** 準備OKの音声ファイルの URL（composition.ts が BASE_URL から作る）。null なら合成音だけ */
  readySampleUrl?: string | null;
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
    async fetchArrayBuffer(url) {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return response.arrayBuffer();
    },
    onHidden(listener) {
      if (typeof document === 'undefined' || typeof window === 'undefined') return () => {};
      const onVisibility = () => {
        if (document.visibilityState === 'hidden') listener();
      };
      document.addEventListener('visibilitychange', onVisibility);
      window.addEventListener('pagehide', listener);
      return () => {
        document.removeEventListener('visibilitychange', onVisibility);
        window.removeEventListener('pagehide', listener);
      };
    },
    setTimer(ms, callback) {
      const id = setTimeout(callback, ms);
      return () => clearTimeout(id);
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
  /** 立ち上がってから peak のまま保つ時間（秒）。その後 duration の終わりまでに消える。省略時は保たずにすぐ消え始める */
  sustain?: number;
}

const ATTACK = 0.008;
const SILENT = 0.0001;
const START_DELAY = 0.01;

/**
 * 準備OKの音声ファイルを鳴らす音量（GainNode の値）。ファイルは実測でピーク −1.4 dBFS・RMS −17.2 dB。
 * 0.18 倍でピーク 約 −16.3 dBFS（≈0.15、ポンのピーク ≈0.16 とそろう）・RMS 約 −32 dB（合成のピロリンとほぼ同じ）。
 * ファイルを差し替えたら測り直す（design.md 4.6）
 */
export const READY_SAMPLE_GAIN = 0.18;

/**
 * 準備OKを鳴らす時点で音声ファイルがまだ読み込み中なら、この時間（ms）まで待って音声ファイルを鳴らす。
 * 間に合わなければ合成音（design.md 4.6「少し待つ」）
 */
export const READY_SAMPLE_WAIT_MS = 500;

/** ピロリンの合成音（音声ファイルが使えないときの代用）（C6・E6・G6・C7 を 70ms ずつずらして上がる） */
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
  // 汽笛（design-advice.md 5.3・Q-A47）。2つの音を同時に鳴らして和音にする。のこぎり波は音量の割に大きく聞こえるので peak は低め
  // 在来線「ファーン」: 低めの短3度（F#4・A#4 付近）
  'horn-local': [
    { type: 'sawtooth', frequency: 370, offset: 0, duration: 0.75, peak: 0.05, sustain: 0.45 },
    { type: 'sawtooth', frequency: 466, offset: 0, duration: 0.75, peak: 0.04, sustain: 0.45 },
  ],
  // 新幹線「ファァーン」: 高めで少し長い
  'horn-shinkansen': [
    { type: 'sawtooth', frequency: 554, offset: 0, duration: 0.9, peak: 0.045, sustain: 0.6 },
    { type: 'sawtooth', frequency: 698, offset: 0, duration: 0.9, peak: 0.035, sustain: 0.6 },
  ],
  // バス「プップー」: 短い「プッ」と少し長い「プー」
  'horn-bus': [
    { type: 'square', frequency: 400, offset: 0, duration: 0.12, peak: 0.04, sustain: 0.07 },
    { type: 'square', frequency: 500, offset: 0, duration: 0.12, peak: 0.03, sustain: 0.07 },
    { type: 'square', frequency: 400, offset: 0.2, duration: 0.45, peak: 0.04, sustain: 0.3 },
    { type: 'square', frequency: 500, offset: 0.2, duration: 0.45, peak: 0.03, sustain: 0.3 },
  ],
};

/** 音の長さ（秒）。最後の音が止まるまで */
export function soundDuration(kind: SoundKind): number {
  return Math.max(...SOUNDS[kind].map((t) => t.offset + t.duration)) + 0.02;
}

/**
 * 準備OKの音声ファイルの読み込みの段階。
 * fetch したバイト列（data）は decode が済むまで持っておき、AudioContext が捨てられたら次の prime で decode し直す
 */
type SampleState =
  | { state: 'idle' }
  | { state: 'fetching' }
  | { state: 'fetched'; data: ArrayBuffer }
  | { state: 'decoding'; data: ArrayBuffer }
  | { state: 'loaded'; buffer: AudioBufferLike }
  | { state: 'failed' };

/**
 * 効果音のプレーヤー。enabled() が false なら preload も prime も play も何もしない（AudioContext も作らない）。
 * Web Audio が使えない・例外が出たときも何もしない（例外を投げない）。
 *
 * iPhone では画面ロックなどで裏に回った AudioContext が、戻ってきても resume() で直らない
 * （interrupted / suspended のまま、または running なのに音が出ない）ことがある。そのため
 * - 裏に回ったら AudioContext を閉じて捨てる（次のタップの prime で作り直す）
 * - prime のときに running でなければ resume に頼らず作り直す
 * （design.md 4.6「iPhone の注意」）
 */
export class WebAudioSoundPlayer implements SoundPlayer {
  private context: AudioContextLike | null = null;
  private unavailable = false;
  /** 準備OKの音声ファイル。preload か最初の prime で読み込み始め、失敗したらその起動の間は合成音を使う */
  private sample: SampleState = { state: 'idle' };
  /** 読み込みを待っている準備OKの音（読み込みが済む・失敗する・捨てられると呼ぶ） */
  private readonly sampleWaiters = new Set<() => void>();
  private readonly readySampleUrl: string | null;
  /** 裏に回ったことの監視（最初に AudioContext を作るときに1回だけ登録する） */
  private watchingVisibility = false;

  constructor(
    private readonly preference: { isEnabled(): boolean },
    private readonly env: WebAudioEnvironment = browserAudioEnvironment(),
    options: WebAudioSoundPlayerOptions = {},
  ) {
    this.readySampleUrl = options.readySampleUrl ?? null;
  }

  preload(): void {
    try {
      if (!this.preference.isEnabled()) return;
      // AudioContext はタップの中で作るので、ここではファイルの取得だけ（decode は prime で）
      this.fetchSample();
    } catch {
      // 読み込めなくても prime でやり直す・合成音で鳴らす
    }
  }

  prime(): void {
    try {
      if (!this.preference.isEnabled()) return;
      // 止まったままの AudioContext は resume しても直らないことがあるので、タップの中で作り直す
      if (this.context !== null && this.context.state !== 'running') this.discardContext();
      const context = this.ensureContext();
      if (context === null) return;
      this.resume(context);
      this.fetchSample();
      this.decodeSample();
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
      if (kind === 'ready' && this.isSampleLoading()) {
        this.decodeSample();
        this.playReadyAfterLoading(context);
        return;
      }
      this.playNow(context, kind);
    } catch {
      // 同上
    }
  }

  /** 今すぐ鳴らす。準備OKは読み込めていれば音声ファイル、そうでなければ合成音 */
  private playNow(context: AudioContextLike, kind: SoundKind): void {
    const start = context.currentTime + START_DELAY;
    if (kind === 'ready' && this.sample.state === 'loaded') {
      this.playBuffer(context, this.sample.buffer, start);
      return;
    }
    for (const tone of SOUNDS[kind]) this.schedule(context, tone, start + tone.offset);
  }

  private isSampleLoading(): boolean {
    const { state } = this.sample;
    return state === 'fetching' || state === 'fetched' || state === 'decoding';
  }

  /**
   * 読み込みが済むまで最大 READY_SAMPLE_WAIT_MS 待ってから準備OKを鳴らす。
   * 待っている間に AudioContext が捨てられた（裏に回った）・効果音が OFF になったら鳴らさない
   */
  private playReadyAfterLoading(context: AudioContextLike): void {
    let finished = false;
    let cancelTimer: () => void = () => {};
    const finish = () => {
      if (finished) return;
      finished = true;
      cancelTimer();
      this.sampleWaiters.delete(finish);
      try {
        if (this.context !== context || context.state === 'closed') return;
        if (!this.preference.isEnabled()) return;
        this.playNow(context, 'ready');
      } catch {
        // 同上
      }
    };
    this.sampleWaiters.add(finish);
    try {
      cancelTimer = this.env.setTimer(READY_SAMPLE_WAIT_MS, finish);
    } catch {
      // 待てなければすぐ鳴らす
      finish();
    }
  }

  /** 読み込みが済んだ・失敗した・やり直しになったことを、待っている準備OKの音に知らせる */
  private notifySampleWaiters(): void {
    for (const waiter of [...this.sampleWaiters]) waiter();
  }

  private ensureContext(): AudioContextLike | null {
    if (this.context !== null && this.context.state !== 'closed') return this.context;
    if (this.unavailable) return null;
    this.watchVisibility();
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

  /** 裏に回ったら AudioContext を捨てる（登録は1回だけ） */
  private watchVisibility(): void {
    if (this.watchingVisibility) return;
    this.watchingVisibility = true;
    try {
      this.env.onHidden(() => this.discardContext());
    } catch {
      // 監視できなくても prime の作り直しで直る
    }
  }

  /** 今の AudioContext を閉じて捨てる。decode 済みの音声（AudioBuffer）は次の AudioContext でもそのまま使う */
  private discardContext(): void {
    const context = this.context;
    this.context = null;
    if (context === null || context.state === 'closed') return;
    try {
      context.close().catch(() => {});
    } catch {
      // 閉じられなくても捨てる
    }
  }

  private resume(context: AudioContextLike): void {
    if (context.state === 'running') return;
    context.resume().catch(() => {});
  }

  /** 準備OKの音声ファイルを fetch する（起動の間に1回だけ）。例外も拒否も外に出さない。AudioContext があればそのまま decode する */
  private fetchSample(): void {
    if (this.readySampleUrl === null || this.sample.state !== 'idle') return;
    this.sample = { state: 'fetching' };
    let fetched: Promise<ArrayBuffer>;
    try {
      fetched = this.env.fetchArrayBuffer(this.readySampleUrl);
    } catch {
      this.failSample();
      return;
    }
    fetched.then(
      (data) => {
        if (this.sample.state !== 'fetching') return;
        this.sample = { state: 'fetched', data };
        this.decodeSample();
      },
      () => this.failSample(),
    );
  }

  /**
   * fetch 済みのバイト列を今の AudioContext で decode する。AudioContext が無ければ次の prime まで待つ。
   * decode の途中で AudioContext が捨てられて失敗したときは、バイト列に戻して次の prime でやり直す
   */
  private decodeSample(): void {
    if (this.sample.state !== 'fetched') return;
    const context = this.context;
    if (context === null || context.state === 'closed') return;
    const { data } = this.sample;
    this.sample = { state: 'decoding', data };
    // decodeAudioData は渡した ArrayBuffer を使えなくするので、やり直せるよう写しを渡す
    this.decode(context, data.slice(0)).then(
      (buffer) => {
        this.sample = { state: 'loaded', buffer };
        this.notifySampleWaiters();
      },
      () => {
        if (this.context !== context) {
          this.sample = { state: 'fetched', data };
          this.notifySampleWaiters();
        } else {
          this.failSample();
        }
      },
    );
  }

  private failSample(): void {
    this.sample = { state: 'failed' };
    this.notifySampleWaiters();
  }

  /** decodeAudioData をコールバック形式で呼ぶ（古い Safari は Promise を返さない）。返った Promise の結果も受け取るが、最初の1回だけ使う */
  private decode(context: AudioContextLike, data: ArrayBuffer): Promise<AudioBufferLike> {
    return new Promise<AudioBufferLike>((resolve, reject) => {
      const returned = context.decodeAudioData(data, resolve, (error) => reject(error ?? new Error('decode failed')));
      if (returned !== undefined && returned !== null && typeof returned.then === 'function') returned.then(resolve, reject);
    });
  }

  private playBuffer(context: AudioContextLike, buffer: AudioBufferLike, at: number): void {
    const source = context.createBufferSource();
    const gain = context.createGain();
    source.buffer = buffer;
    gain.gain.setValueAtTime(READY_SAMPLE_GAIN, at);
    source.connect(gain);
    gain.connect(context.destination);
    source.start(at);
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
    if (tone.sustain !== undefined) gain.gain.setValueAtTime(tone.peak, at + ATTACK + tone.sustain);
    gain.gain.exponentialRampToValueAtTime(SILENT, at + tone.duration);
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start(at);
    oscillator.stop(at + tone.duration + 0.02);
  }
}
