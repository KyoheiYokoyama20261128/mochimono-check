import { describe, expect, it } from 'vitest';
import {
  READY_SAMPLE_GAIN,
  READY_SAMPLE_WAIT_MS,
  SOUNDS,
  soundDuration,
  WebAudioSoundPlayer,
  type AudioBufferLike,
  type AudioContextLike,
  type AudioParamLike,
  type AudioSessionLike,
  type BufferSourceLike,
  type GainLike,
  type OscillatorLike,
  type WebAudioEnvironment,
} from './WebAudioSoundPlayer';

const ATTACK_PLUS_SUSTAIN = (tone: { sustain?: number }) => 0.008 + (tone.sustain ?? 0);

type ParamCall = [method: string, value: number, time: number];

class FakeParam implements AudioParamLike {
  readonly calls: ParamCall[] = [];
  setValueAtTime(value: number, time: number) {
    this.calls.push(['set', value, time]);
  }
  linearRampToValueAtTime(value: number, time: number) {
    this.calls.push(['linear', value, time]);
  }
  exponentialRampToValueAtTime(value: number, time: number) {
    this.calls.push(['exp', value, time]);
  }
}

class FakeGain implements GainLike {
  readonly gain = new FakeParam();
  connectedTo: unknown = null;
  connect(destination: unknown) {
    this.connectedTo = destination;
  }
}

class FakeOscillator implements OscillatorLike {
  type: OscillatorType = 'sine';
  readonly frequency = new FakeParam();
  connectedTo: unknown = null;
  startedAt: number | null = null;
  stoppedAt: number | null = null;
  connect(destination: unknown) {
    this.connectedTo = destination;
  }
  start(when: number) {
    this.startedAt = when;
  }
  stop(when: number) {
    this.stoppedAt = when;
  }
}

class FakeBufferSource implements BufferSourceLike {
  buffer: AudioBufferLike | null = null;
  connectedTo: unknown = null;
  startedAt: number | null = null;
  connect(destination: unknown) {
    this.connectedTo = destination;
  }
  start(when: number) {
    this.startedAt = when;
  }
}

const DECODED = { kind: 'decoded-buffer' };

/** decodeAudioData の振る舞い: promise（新しいブラウザ）、callback（古い Safari）、失敗、終わらない */
type DecodeMode = 'promise' | 'callback' | 'reject' | 'callback-error' | 'throw' | 'pending';

class FakeContext implements AudioContextLike {
  state = 'suspended';
  currentTime = 10;
  readonly destination = { kind: 'destination' };
  resumeCalls = 0;
  closeCalls = 0;
  rejectResume = false;
  readonly oscillators: FakeOscillator[] = [];
  readonly gains: FakeGain[] = [];
  readonly sources: FakeBufferSource[] = [];
  readonly decoded: ArrayBuffer[] = [];
  decodeMode: DecodeMode = 'promise';
  resume() {
    this.resumeCalls++;
    if (this.rejectResume) return Promise.reject(new Error('NotAllowedError'));
    this.state = 'running';
    return Promise.resolve();
  }
  close() {
    this.closeCalls++;
    this.state = 'closed';
    return Promise.resolve();
  }
  createOscillator() {
    const o = new FakeOscillator();
    this.oscillators.push(o);
    return o;
  }
  createGain() {
    const g = new FakeGain();
    this.gains.push(g);
    return g;
  }
  createBufferSource() {
    const s = new FakeBufferSource();
    this.sources.push(s);
    return s;
  }
  decodeAudioData(data: ArrayBuffer, success?: (buffer: AudioBuffer) => void, error?: (e: DOMException) => void) {
    this.decoded.push(data);
    const buffer = DECODED as unknown as AudioBuffer;
    switch (this.decodeMode) {
      case 'promise':
        return Promise.resolve(buffer);
      case 'callback':
        success?.(buffer);
        return undefined;
      case 'reject':
        // 新しいブラウザは Promise の拒否とエラーのコールバックの両方を使う
        error?.(new DOMException('bad data', 'EncodingError'));
        return Promise.reject(new DOMException('bad data', 'EncodingError'));
      case 'callback-error':
        error?.(new DOMException('bad data', 'EncodingError'));
        return undefined;
      case 'throw':
        throw new TypeError('not an ArrayBuffer');
      case 'pending':
        return new Promise<AudioBuffer>(() => {});
    }
  }
}

const SAMPLE_URL = '/mochimono-check/sounds/junbi-ok.mp3';
const SAMPLE_DATA = new ArrayBuffer(8);

/** 読み込みと decode の Promise をすべて進める */
async function flush() {
  for (let i = 0; i < 10; i++) await Promise.resolve();
}

function setup(
  options: {
    enabled?: boolean;
    context?: FakeContext | null;
    session?: AudioSessionLike;
    /** 既定は SAMPLE_URL。null なら音声ファイルを使わない */
    sampleUrl?: string | null;
    fetch?: (url: string) => Promise<ArrayBuffer>;
    /** true なら setTimer が例外を投げる */
    timerThrows?: boolean;
  } = {},
) {
  let enabled = options.enabled ?? true;
  const context = options.context === undefined ? new FakeContext() : options.context;
  let created = 0;
  const fetched: string[] = [];
  /** 作った AudioContext（1つ目は context、2つ目以降は新しい FakeContext） */
  const contexts: FakeContext[] = [];
  const hiddenListeners: (() => void)[] = [];
  const timers: { ms: number; callback: () => void; cancelled: boolean }[] = [];
  const env: WebAudioEnvironment = {
    createContext: () => {
      created++;
      if (context === null) return null;
      const next = contexts.length === 0 ? context : new FakeContext();
      contexts.push(next);
      return next;
    },
    audioSession: () => options.session,
    fetchArrayBuffer: (url) => {
      fetched.push(url);
      return options.fetch ? options.fetch(url) : Promise.resolve(SAMPLE_DATA);
    },
    onHidden: (listener) => {
      hiddenListeners.push(listener);
      return () => {};
    },
    setTimer: (ms, callback) => {
      if (options.timerThrows) throw new Error('timer');
      const timer = { ms, callback, cancelled: false };
      timers.push(timer);
      return () => {
        timer.cancelled = true;
      };
    },
  };
  const player = new WebAudioSoundPlayer({ isEnabled: () => enabled }, env, {
    readySampleUrl: options.sampleUrl === undefined ? SAMPLE_URL : options.sampleUrl,
  });
  return {
    player,
    context,
    fetched,
    contexts,
    hiddenListeners,
    /** アプリが裏に回った（画面ロックなど） */
    hide: () => hiddenListeners.forEach((l) => l()),
    /** 取り消されていないタイマー */
    pendingTimers: () => timers.filter((t) => !t.cancelled),
    /** 取り消されていないタイマーをすべて時間切れにする */
    runTimers: () => {
      for (const t of timers.filter((x) => !x.cancelled)) {
        t.cancelled = true;
        t.callback();
      }
    },
    created: () => created,
    setEnabled: (v: boolean) => {
      enabled = v;
    },
  };
}

describe('WebAudioSoundPlayer', () => {
  it('本物の AudioContext は AudioContextLike に当てはまる（型の確認）', () => {
    const fits = (c: AudioContext): AudioContextLike => c;
    expect(typeof fits).toBe('function');
  });

  it('prime で AudioContext を作って resume する（2回目以降は作り直さない）', () => {
    const { player, context, created } = setup();
    player.prime();
    expect(created()).toBe(1);
    expect(context!.resumeCalls).toBe(1);
    expect(context!.state).toBe('running');
    player.prime();
    expect(created()).toBe(1);
    expect(context!.resumeCalls).toBe(1); // 動いている間は resume しない
  });

  it.each(['interrupted', 'suspended'])('止められた（%s）AudioContext は resume に頼らず、次の prime で閉じて作り直す', (state) => {
    const { player, context, contexts, created } = setup();
    player.prime();
    context!.state = state;
    player.prime();
    expect(created()).toBe(2);
    expect(context!.closeCalls).toBe(1);
    expect(context!.resumeCalls).toBe(1);
    expect(contexts[1]!.state).toBe('running');
    player.play('check');
    expect(contexts[1]!.oscillators).toHaveLength(1);
    expect(context!.oscillators).toHaveLength(0);
  });

  it('裏に回ったら（画面ロックなど）AudioContext を閉じ、戻って最初のタップの prime で作り直す', () => {
    const { player, context, contexts, created, hide } = setup();
    player.prime();
    hide();
    expect(context!.closeCalls).toBe(1);
    expect(created()).toBe(1); // 裏にいる間は作らない
    player.prime();
    expect(created()).toBe(2);
    expect(contexts[1]!.state).toBe('running');
    player.play('check');
    expect(contexts[1]!.oscillators).toHaveLength(1);
  });

  it('running のまま戻ってきても（iPhone で音が出なくなる場合）裏に回ったら作り直す', () => {
    const { player, context, created, hide } = setup();
    player.prime();
    expect(context!.state).toBe('running');
    hide();
    player.prime();
    expect(created()).toBe(2);
  });

  it('裏に回ったことの監視は1回だけ登録する', () => {
    const { player, hiddenListeners, hide } = setup();
    player.prime();
    hide();
    player.prime();
    hide();
    player.prime();
    expect(hiddenListeners).toHaveLength(1);
  });

  it('効果音が OFF なら裏に回ったことも監視しない', () => {
    const { player, hiddenListeners } = setup({ enabled: false });
    player.prime();
    expect(hiddenListeners).toHaveLength(0);
  });

  it('close が例外を投げても捨てて作り直す', () => {
    const { player, context, created, hide } = setup();
    player.prime();
    context!.close = () => {
      throw new Error('boom');
    };
    expect(() => hide()).not.toThrow();
    player.prime();
    expect(created()).toBe(2);
  });

  it('decode 済みの準備OKの音声は作り直した AudioContext でもそのまま使う（読み込み直さない）', async () => {
    const { player, contexts, fetched, hide } = setup();
    player.prime();
    await flush();
    hide();
    player.prime();
    player.play('ready');
    expect(fetched).toHaveLength(1);
    expect(contexts[1]!.sources).toHaveLength(1);
    expect(contexts[1]!.sources[0]!.buffer).toBe(DECODED);
  });

  it('読み込み中に裏に回って AudioContext が無くなったら、次の prime で decode する（fetch し直さない）', async () => {
    let release: (data: ArrayBuffer) => void = () => {};
    const { player, context, contexts, fetched, hide } = setup({ fetch: () => new Promise<ArrayBuffer>((r) => (release = r)) });
    player.prime();
    hide();
    release(SAMPLE_DATA);
    await flush();
    expect(context!.decoded).toHaveLength(0); // 閉じた AudioContext では decode しない
    player.prime();
    await flush();
    expect(fetched).toHaveLength(1);
    expect(contexts[1]!.decoded).toHaveLength(1);
    player.play('ready');
    expect(contexts[1]!.sources).toHaveLength(1);
  });

  it('decode の途中で裏に回って decode に失敗したら、次の prime で decode し直す（fetch し直さない）', async () => {
    const context = new FakeContext();
    let rejectDecode: (e: Error) => void = () => {};
    context.decodeAudioData = (data: ArrayBuffer) => {
      context.decoded.push(data);
      return new Promise<AudioBuffer>((_, reject) => (rejectDecode = reject));
    };
    const { player, contexts, fetched, hide } = setup({ context });
    player.prime();
    await flush();
    expect(context.decoded).toHaveLength(1);
    expect(context.decoded[0]).not.toBe(SAMPLE_DATA); // decodeAudioData が使えなくしてもやり直せるよう写しを渡す
    hide();
    rejectDecode(new Error('closed'));
    await flush();
    player.prime();
    await flush();
    expect(fetched).toHaveLength(1);
    expect(contexts[1]!.decoded).toHaveLength(1);
    player.play('ready');
    expect(contexts[1]!.sources).toHaveLength(1);
    expect(contexts[1]!.oscillators).toHaveLength(0);
  });

  it('閉じられた AudioContext は作り直す', () => {
    const { player, context, created } = setup();
    player.prime();
    context!.state = 'closed';
    player.prime();
    expect(created()).toBe(2);
  });

  it('audioSession があれば AudioContext を作る前に ambient にする', () => {
    const session = { type: 'auto' };
    const { player } = setup({ session });
    player.prime();
    expect(session.type).toBe('ambient');
  });

  it('audioSession が無くても動く', () => {
    const { player, context } = setup();
    expect(() => player.prime()).not.toThrow();
    expect(context!.resumeCalls).toBe(1);
  });

  it('check はオシレーター1つ（ポン）をエンベロープ付きで予約する', () => {
    const { player, context } = setup();
    player.prime();
    player.play('check');
    expect(context!.oscillators).toHaveLength(1);
    const [osc] = context!.oscillators;
    const [gain] = context!.gains;
    const start = 10.01;
    expect(osc!.type).toBe('sine');
    expect(osc!.startedAt).toBeCloseTo(start);
    expect(osc!.connectedTo).toBe(gain);
    expect(gain!.connectedTo).toBe(context!.destination);
    // 0 から立ち上げ、ほぼ 0 まで下げてから止める（クリックを出さない）
    expect(gain!.gain.calls[0]).toEqual(['set', 0, osc!.startedAt]);
    expect(gain!.gain.calls[1]![0]).toBe('linear');
    expect(gain!.gain.calls[1]![1]).toBeLessThanOrEqual(0.2);
    const last = gain!.gain.calls.at(-1)!;
    expect(last[0]).toBe('exp');
    expect(last[1]).toBeLessThan(0.001);
    expect(osc!.stoppedAt!).toBeGreaterThan(last[2]);
    expect(osc!.frequency.calls[0]).toEqual(['set', 880, osc!.startedAt]);
  });

  it('音声ファイルがまだ読み込めていない ready は、上がっていく4つの合成音（ピロリン）を順に予約する', () => {
    const { player, context } = setup({ sampleUrl: null });
    player.prime();
    player.play('ready');
    const oscs = context!.oscillators;
    expect(oscs).toHaveLength(4);
    const freqs = oscs.map((o) => o.frequency.calls[0]![1]);
    expect(freqs).toEqual([...freqs].sort((a, b) => a - b));
    const starts = oscs.map((o) => o.startedAt!);
    expect(starts).toEqual([...starts].sort((a, b) => a - b));
    expect(starts[0]).toBeGreaterThanOrEqual(10);
  });

  it('どちらの音も 0.6 秒未満・音量は控えめ', () => {
    expect(soundDuration('check')).toBeLessThan(0.6);
    expect(soundDuration('ready')).toBeLessThan(0.6);
    for (const tone of [...SOUNDS.check, ...SOUNDS.ready]) expect(tone.peak).toBeLessThanOrEqual(0.2);
  });

  it('汽笛は3種類とも2音の和音で、在来線より新幹線が高い。バスは「プッ」「プー」の2回（Q-A47）', () => {
    const lowest = (kind: 'horn-local' | 'horn-shinkansen') => Math.min(...SOUNDS[kind].map((t) => t.frequency));
    expect(lowest('horn-shinkansen')).toBeGreaterThan(lowest('horn-local'));
    for (const kind of ['horn-local', 'horn-shinkansen'] as const) {
      expect(SOUNDS[kind]).toHaveLength(2);
      expect(new Set(SOUNDS[kind].map((t) => t.offset))).toEqual(new Set([0]));
    }
    const busOffsets = [...new Set(SOUNDS['horn-bus'].map((t) => t.offset))];
    expect(busOffsets).toHaveLength(2);
    // どれも 1 秒以内・音量は控えめ（のこぎり波・矩形波は大きく聞こえるので 0.06 まで）
    for (const kind of ['horn-local', 'horn-shinkansen', 'horn-bus'] as const) {
      expect(soundDuration(kind)).toBeLessThan(1);
      for (const tone of SOUNDS[kind]) {
        expect(tone.peak).toBeLessThanOrEqual(0.06);
        expect(ATTACK_PLUS_SUSTAIN(tone)).toBeLessThan(tone.duration);
      }
    }
  });

  it('汽笛は立ち上げたあと peak のまま保ってから消える（sustain）', () => {
    const { player, context } = setup();
    player.prime();
    player.play('horn-local');
    expect(context!.oscillators).toHaveLength(2);
    const [osc] = context!.oscillators;
    const [gain] = context!.gains;
    const tone = SOUNDS['horn-local'][0]!;
    const at = osc!.startedAt!;
    expect(osc!.type).toBe('sawtooth');
    const calls = gain!.gain.calls;
    expect(calls[0]).toEqual(['set', 0, at]);
    expect(calls[1]![0]).toBe('linear');
    expect(calls[2]![0]).toBe('set');
    expect(calls[2]![1]).toBe(tone.peak);
    expect(calls[2]![2]).toBeCloseTo(at + 0.008 + tone.sustain!);
    expect(calls[3]![0]).toBe('exp');
    expect(calls[3]![2]).toBeCloseTo(at + tone.duration);
  });

  it('効果音が OFF なら汽笛も鳴らさない', () => {
    const { player, created } = setup({ enabled: false });
    player.prime();
    player.play('horn-bus');
    expect(created()).toBe(0);
  });

  it('prime していなくても play で AudioContext を作って鳴らす（resume も試みる）', () => {
    const { player, context, created } = setup();
    player.play('check');
    expect(created()).toBe(1);
    expect(context!.resumeCalls).toBe(1);
    expect(context!.oscillators).toHaveLength(1);
  });

  it('OFF なら prime も play も何もしない（AudioContext も作らない）', () => {
    const { player, context, created, fetched, setEnabled } = setup({ enabled: false });
    player.preload();
    player.prime();
    player.play('check');
    player.play('ready');
    expect(created()).toBe(0);
    expect(fetched).toEqual([]);
    expect(context!.oscillators).toHaveLength(0);
    // ON に戻せば鳴る
    setEnabled(true);
    player.prime();
    player.play('check');
    expect(context!.oscillators).toHaveLength(1);
  });

  it('Web Audio が無い環境では何もしない（何度呼んでも作ろうとしない）', () => {
    const { player, created } = setup({ context: null });
    expect(() => {
      player.prime();
      player.play('check');
      player.play('ready');
    }).not.toThrow();
    expect(created()).toBe(1);
  });

  it('例外が出ても投げない（AudioContext の作成・resume の拒否・ノードの作成・audioSession）', async () => {
    const throwing: WebAudioEnvironment = {
      createContext: () => {
        throw new Error('NotSupportedError');
      },
      audioSession: () => {
        throw new Error('boom');
      },
      fetchArrayBuffer: () => {
        throw new Error('fetch');
      },
      onHidden: () => {
        throw new Error('listener');
      },
      setTimer: () => {
        throw new Error('timer');
      },
    };
    const player = new WebAudioSoundPlayer({ isEnabled: () => true }, throwing, { readySampleUrl: SAMPLE_URL });
    expect(() => player.preload()).not.toThrow();
    expect(() => player.prime()).not.toThrow();
    expect(() => player.play('ready')).not.toThrow();

    const context = new FakeContext();
    context.rejectResume = true;
    const p2 = new WebAudioSoundPlayer({ isEnabled: () => true }, { createContext: () => context, audioSession: () => undefined, fetchArrayBuffer: () => Promise.resolve(SAMPLE_DATA), onHidden: () => () => {}, setTimer: () => () => {} });
    expect(() => p2.prime()).not.toThrow();
    await Promise.resolve(); // resume の拒否が未処理のまま残らない
    context.createOscillator = () => {
      throw new Error('InvalidStateError');
    };
    expect(() => p2.play('check')).not.toThrow();

    const p3 = new WebAudioSoundPlayer(
      {
        isEnabled: () => {
          throw new Error('storage');
        },
      },
      { createContext: () => new FakeContext(), audioSession: () => undefined, fetchArrayBuffer: () => Promise.resolve(SAMPLE_DATA), onHidden: () => () => {}, setTimer: () => () => {} },
    );
    expect(() => p3.preload()).not.toThrow();
    expect(() => p3.prime()).not.toThrow();
    expect(() => p3.play('check')).not.toThrow();
  });
});

describe('WebAudioSoundPlayer の準備OKの音声ファイル', () => {
  function expectSynthReady(context: FakeContext) {
    expect(context.sources).toHaveLength(0);
    expect(context.oscillators).toHaveLength(4);
    expect(context.oscillators.every((o) => o.type === 'triangle')).toBe(true);
  }

  it('最初の prime で1回だけ fetch・decode する', async () => {
    const { player, context, fetched } = setup();
    expect(fetched).toEqual([]); // 作っただけでは読み込まない
    player.prime();
    expect(fetched).toEqual([SAMPLE_URL]);
    player.prime();
    await flush();
    player.prime();
    expect(fetched).toEqual([SAMPLE_URL]);
    expect(context!.decoded).toEqual([SAMPLE_DATA]);
  });

  it('preload は AudioContext を作らずに fetch だけする（何度呼んでも1回）', async () => {
    const { player, context, created, fetched } = setup();
    player.preload();
    player.preload();
    await flush();
    expect(fetched).toEqual([SAMPLE_URL]);
    expect(created()).toBe(0);
    expect(context!.decoded).toHaveLength(0);
    player.prime();
    expect(fetched).toEqual([SAMPLE_URL]); // prime で fetch し直さない
  });

  it('preload しておけば、開いて最初のタップで準備OKになっても音声ファイルが鳴る', async () => {
    const { player, context } = setup();
    player.preload();
    await flush();
    // 最初のタップ: prime で decode を始め、そのまま準備OK
    player.prime();
    player.play('ready');
    await flush();
    expect(context!.decoded).toHaveLength(1);
    expect(context!.sources).toHaveLength(1);
    expect(context!.sources[0]!.buffer).toBe(DECODED);
    expect(context!.oscillators).toHaveLength(0);
  });

  it('preload は OFF・URL が無いときは何もしない', async () => {
    const off = setup({ enabled: false });
    off.player.preload();
    const noUrl = setup({ sampleUrl: null });
    noUrl.player.preload();
    await flush();
    expect(off.fetched).toEqual([]);
    expect(noUrl.fetched).toEqual([]);
  });

  it('preload の fetch に失敗したら合成音で代用し、prime で再読み込みしない', async () => {
    const { player, context, fetched } = setup({ fetch: () => Promise.reject(new TypeError('Failed to fetch')) });
    player.preload();
    await flush();
    player.prime();
    player.play('ready');
    expect(fetched).toHaveLength(1);
    expectSynthReady(context!);
  });

  it('OFF なら読み込まない（ON にしてからの prime で読み込む）', async () => {
    const { player, fetched, setEnabled } = setup({ enabled: false });
    player.prime();
    player.play('ready');
    await flush();
    expect(fetched).toEqual([]);
    setEnabled(true);
    player.prime();
    expect(fetched).toEqual([SAMPLE_URL]);
  });

  it('prime せずに play しただけでは読み込まない', async () => {
    const { player, context, fetched } = setup();
    player.play('ready');
    await flush();
    expect(fetched).toEqual([]);
    expectSynthReady(context!);
  });

  it('URL が無ければ読み込まず合成音を使う', async () => {
    const { player, context, fetched } = setup({ sampleUrl: null });
    player.prime();
    await flush();
    player.play('ready');
    expect(fetched).toEqual([]);
    expectSynthReady(context!);
  });

  it.each<DecodeMode>(['promise', 'callback'])('読み込めたら ready はバッファを GainNode（%s）を通して鳴らす', async (mode) => {
    const context = new FakeContext();
    context.decodeMode = mode;
    const { player } = setup({ context });
    player.prime();
    await flush();
    player.play('ready');
    expect(context.oscillators).toHaveLength(0);
    expect(context.sources).toHaveLength(1);
    const [source] = context.sources;
    const [gain] = context.gains;
    expect(source!.buffer).toBe(DECODED);
    expect(source!.startedAt).toBeCloseTo(10.01);
    expect(source!.connectedTo).toBe(gain);
    expect(gain!.connectedTo).toBe(context.destination);
    expect(gain!.gain.calls).toEqual([['set', READY_SAMPLE_GAIN, source!.startedAt]]);
  });

  it('音量の定数は控えめ（ファイルのピーク −1.4 dBFS をポンのピーク 0.16 前後にそろえる）', () => {
    const peak = 10 ** (-1.4 / 20) * READY_SAMPLE_GAIN;
    expect(peak).toBeGreaterThan(0.12);
    expect(peak).toBeLessThanOrEqual(0.17);
  });

  it('decode が終わらないまま待つ時間を過ぎたら、合成音で代用する', async () => {
    const context = new FakeContext();
    context.decodeMode = 'pending';
    const { player, pendingTimers, runTimers } = setup({ context });
    player.prime();
    await flush();
    player.play('ready');
    expect(context.oscillators).toHaveLength(0); // すぐには鳴らさず待つ
    expect(pendingTimers().map((t) => t.ms)).toEqual([READY_SAMPLE_WAIT_MS]);
    runTimers();
    expectSynthReady(context);
  });

  it('fetch が終わらないまま待つ時間を過ぎたら合成音で代用し、後から読み込めても重ねて鳴らさない', async () => {
    let release: (data: ArrayBuffer) => void = () => {};
    const { player, context, runTimers } = setup({ fetch: () => new Promise<ArrayBuffer>((r) => (release = r)) });
    player.prime();
    player.play('ready');
    expect(context!.oscillators).toHaveLength(0);
    runTimers();
    expectSynthReady(context!);
    release(SAMPLE_DATA);
    await flush();
    expect(context!.sources).toHaveLength(0);
    // 次の準備OKからは音声ファイル
    player.play('ready');
    expect(context!.sources).toHaveLength(1);
  });

  it('読み込み中の ready は待って、読み込めたらすぐ音声ファイルを鳴らす（合成音は鳴らさず、タイマーは取り消す）', async () => {
    let release: (data: ArrayBuffer) => void = () => {};
    const { player, context, pendingTimers, runTimers } = setup({ fetch: () => new Promise<ArrayBuffer>((r) => (release = r)) });
    player.prime();
    context!.currentTime = 12;
    player.play('ready');
    expect(context!.sources).toHaveLength(0);
    release(SAMPLE_DATA);
    await flush();
    expect(context!.sources).toHaveLength(1);
    expect(context!.sources[0]!.buffer).toBe(DECODED);
    expect(context!.sources[0]!.startedAt).toBeCloseTo(12.01); // 読み込めた時点から鳴らす
    expect(pendingTimers()).toHaveLength(0);
    runTimers();
    expect(context!.oscillators).toHaveLength(0);
  });

  it('待っている間に読み込みに失敗したら、すぐ合成音で代用する', async () => {
    let fail: (e: Error) => void = () => {};
    const { player, context, pendingTimers } = setup({ fetch: () => new Promise<ArrayBuffer>((_, r) => (fail = r)) });
    player.prime();
    player.play('ready');
    fail(new TypeError('Failed to fetch'));
    await flush();
    expectSynthReady(context!);
    expect(pendingTimers()).toHaveLength(0);
  });

  it('待っている間に裏に回ったら鳴らさない', async () => {
    let release: (data: ArrayBuffer) => void = () => {};
    const { player, context, created, hide, runTimers } = setup({ fetch: () => new Promise<ArrayBuffer>((r) => (release = r)) });
    player.prime();
    player.play('ready');
    hide();
    runTimers();
    release(SAMPLE_DATA);
    await flush();
    expect(context!.oscillators).toHaveLength(0);
    expect(context!.sources).toHaveLength(0);
    expect(created()).toBe(1); // 裏にいる間に AudioContext を作らない
  });

  it('待っている間に効果音を OFF にしたら鳴らさない', () => {
    const { player, context, setEnabled, runTimers } = setup({ fetch: () => new Promise(() => {}) });
    player.prime();
    player.play('ready');
    setEnabled(false);
    runTimers();
    expect(context!.oscillators).toHaveLength(0);
  });

  it('タイマーが使えなければ待たずに合成音で鳴らす', () => {
    const { player, context } = setup({ fetch: () => new Promise(() => {}), timerThrows: true });
    player.prime();
    expect(() => player.play('ready')).not.toThrow();
    expectSynthReady(context!);
  });

  it('fetch に失敗したら合成音で代用し、再読み込みしない', async () => {
    const { player, context, fetched } = setup({ fetch: () => Promise.reject(new TypeError('Failed to fetch')) });
    player.prime();
    await flush();
    player.prime();
    await flush();
    player.play('ready');
    expect(fetched).toHaveLength(1);
    expect(context!.decoded).toHaveLength(0);
    expectSynthReady(context!);
  });

  it('fetch が同期的に例外を投げても投げない', () => {
    const { player, context } = setup({
      fetch: () => {
        throw new Error('sync');
      },
    });
    expect(() => player.prime()).not.toThrow();
    player.play('ready');
    expectSynthReady(context!);
  });

  it.each<DecodeMode>(['reject', 'callback-error', 'throw'])('decode に失敗（%s）したら合成音で代用する', async (mode) => {
    const context = new FakeContext();
    context.decodeMode = mode;
    const { player } = setup({ context });
    expect(() => player.prime()).not.toThrow();
    await flush();
    player.play('ready');
    expectSynthReady(context);
  });

  it('読み込めていても check はこれまでどおり合成のポン', async () => {
    const { player, context } = setup();
    player.prime();
    await flush();
    player.play('check');
    expect(context!.sources).toHaveLength(0);
    expect(context!.oscillators).toHaveLength(1);
    expect(context!.oscillators[0]!.type).toBe('sine');
    expect(context!.oscillators[0]!.frequency.calls[0]).toEqual(['set', 880, 10.01]);
  });

  it('OFF にしたら読み込み済みでも鳴らさない', async () => {
    const { player, context, setEnabled } = setup();
    player.prime();
    await flush();
    setEnabled(false);
    player.play('ready');
    expect(context!.sources).toHaveLength(0);
    expect(context!.oscillators).toHaveLength(0);
  });

  it('バッファの再生で例外が出ても投げない', async () => {
    const { player, context } = setup();
    player.prime();
    await flush();
    context!.createBufferSource = () => {
      throw new Error('InvalidStateError');
    };
    expect(() => player.play('ready')).not.toThrow();
  });
});
