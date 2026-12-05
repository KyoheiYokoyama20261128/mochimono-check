/** テスト用: supabase-js の rpc / channel / removeChannel の最小限の偽物（通信しない） */
export type FakeResponse = { data: unknown; error: unknown; status?: number };
type StatusCallback = (status: string) => void;
type ChangeCallback = (payload: { eventType: string; new: unknown; old: unknown }) => void;

export class FakeChannel {
  readonly bindings: Array<{ filter: Record<string, unknown>; callback: ChangeCallback }> = [];
  statusCallback: StatusCallback | null = null;
  constructor(readonly topic: string) {}
  on(_type: string, filter: Record<string, unknown>, callback: ChangeCallback) {
    // 本物（realtime-js）と同じく、購読を始めたチャンネルには足せない
    if (this.statusCallback !== null) throw new Error(`cannot add callbacks for ${this.topic} after subscribe()`);
    this.bindings.push({ filter, callback });
    return this;
  }
  subscribe(callback: StatusCallback) {
    this.statusCallback = callback;
    return this;
  }
}

/** supabase-js の rpc / channel / removeChannel の形をまねた偽物（テストでは as unknown as で渡す） */
export class FakeSupabaseClient {
  readonly calls: Array<{ fn: string; args: unknown }> = [];
  readonly responses = new Map<string, FakeResponse[]>();
  readonly channels: FakeChannel[] = [];
  readonly removed: FakeChannel[] = [];

  respond(fn: string, ...responses: FakeResponse[]) {
    this.responses.set(fn, [...(this.responses.get(fn) ?? []), ...responses]);
  }
  rpc(fn: string, args: unknown) {
    this.calls.push({ fn, args });
    const next = this.responses.get(fn)?.shift();
    return Promise.resolve(next ?? { data: null, error: null, status: 204 });
  }
  /** 本物（realtime-js）と同じく、外していない同じ topic のチャンネルがあれば、それを返す */
  channel(topic: string) {
    const existing = this.channels.find((x) => x.topic === topic && !this.removed.includes(x));
    if (existing !== undefined) return existing;
    const c = new FakeChannel(topic);
    this.channels.push(c);
    return c;
  }
  removeChannel(c: FakeChannel) {
    this.removed.push(c);
    return Promise.resolve('ok');
  }
}

