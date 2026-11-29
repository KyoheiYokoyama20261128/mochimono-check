import { describe, expect, it } from 'vitest';
import {
  SOUNDS,
  soundDuration,
  WebAudioSoundPlayer,
  type AudioContextLike,
  type AudioParamLike,
  type AudioSessionLike,
  type GainLike,
  type OscillatorLike,
  type WebAudioEnvironment,
} from './WebAudioSoundPlayer';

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

class FakeContext implements AudioContextLike {
  state = 'suspended';
  currentTime = 10;
  readonly destination = { kind: 'destination' };
  resumeCalls = 0;
  rejectResume = false;
  readonly oscillators: FakeOscillator[] = [];
  readonly gains: FakeGain[] = [];
  resume() {
    this.resumeCalls++;
    if (this.rejectResume) return Promise.reject(new Error('NotAllowedError'));
    this.state = 'running';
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
}

function setup(options: { enabled?: boolean; context?: FakeContext | null; session?: AudioSessionLike } = {}) {
  let enabled = options.enabled ?? true;
  const context = options.context === undefined ? new FakeContext() : options.context;
  let created = 0;
  const env: WebAudioEnvironment = {
    createContext: () => {
      created++;
      return context;
    },
    audioSession: () => options.session,
  };
  const player = new WebAudioSoundPlayer({ isEnabled: () => enabled }, env);
  return {
    player,
    context,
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

  it('止められた（suspended / interrupted）AudioContext は次の prime で再開する', () => {
    const { player, context } = setup();
    player.prime();
    context!.state = 'interrupted';
    player.prime();
    expect(context!.resumeCalls).toBe(2);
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

  it('ready は上がっていく4つの音（ピロリン）を順に予約する', () => {
    const { player, context } = setup();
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

  it('prime していなくても play で AudioContext を作って鳴らす（resume も試みる）', () => {
    const { player, context, created } = setup();
    player.play('check');
    expect(created()).toBe(1);
    expect(context!.resumeCalls).toBe(1);
    expect(context!.oscillators).toHaveLength(1);
  });

  it('OFF なら prime も play も何もしない（AudioContext も作らない）', () => {
    const { player, context, created, setEnabled } = setup({ enabled: false });
    player.prime();
    player.play('check');
    player.play('ready');
    expect(created()).toBe(0);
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
    };
    const player = new WebAudioSoundPlayer({ isEnabled: () => true }, throwing);
    expect(() => player.prime()).not.toThrow();
    expect(() => player.play('ready')).not.toThrow();

    const context = new FakeContext();
    context.rejectResume = true;
    const p2 = new WebAudioSoundPlayer({ isEnabled: () => true }, { createContext: () => context, audioSession: () => undefined });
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
      { createContext: () => new FakeContext(), audioSession: () => undefined },
    );
    expect(() => p3.prime()).not.toThrow();
    expect(() => p3.play('check')).not.toThrow();
  });
});
