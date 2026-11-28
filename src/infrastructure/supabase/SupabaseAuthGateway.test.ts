import { describe, expect, it, vi } from 'vitest';
import type { AuthState } from '../../application/auth/AuthGateway';
import { InvalidOtpCodeError, OtpRateLimitError, UnregisteredEmailError } from '../../application/auth/errors';
import { AuthService } from '../../application/auth/AuthService';
import { OfflineError } from '../../application/errors';
import { SupabaseAuthGateway, type SupabaseAuthClient } from './SupabaseAuthGateway';

type Callback = (event: string, session: unknown) => void;

const session = (id: string, email: string) => ({ user: { id, email }, access_token: 't' });
const authError = (name: string, status: number, code?: string) =>
  Object.assign(new Error(name), { name, status, code });

/** supabase.auth の形をまねた偽物 */
class FakeSupabaseAuth {
  session: unknown = null;
  getSessionError: unknown = null;
  nextError: unknown = null;
  readonly calls: Array<{ method: string; args: unknown }> = [];
  readonly callbacks = new Set<Callback>();

  async getSession() {
    return { data: { session: this.getSessionError === null ? this.session : null }, error: this.getSessionError };
  }
  async signInWithOtp(args: unknown) {
    this.calls.push({ method: 'signInWithOtp', args });
    return { data: {}, error: this.takeError() };
  }
  async verifyOtp(args: unknown) {
    this.calls.push({ method: 'verifyOtp', args });
    const error = this.takeError();
    if (error === null) this.fire('SIGNED_IN', session('u1', 'a@example.com'));
    return { data: {}, error };
  }
  async signOut(args: unknown) {
    this.calls.push({ method: 'signOut', args });
    this.fire('SIGNED_OUT', null);
    return { error: this.takeError() };
  }
  onAuthStateChange(cb: Callback) {
    this.callbacks.add(cb);
    return { data: { subscription: { unsubscribe: () => this.callbacks.delete(cb) } } };
  }
  fire(event: string, s: unknown) {
    for (const cb of [...this.callbacks]) cb(event, s);
  }
  private takeError() {
    const e = this.nextError;
    this.nextError = null;
    return e;
  }
}

function setup() {
  const fake = new FakeSupabaseAuth();
  const gateway = new SupabaseAuthGateway(fake as unknown as SupabaseAuthClient);
  return { fake, gateway };
}

describe('SupabaseAuthGateway', () => {
  it('restoreSession: セッションがあれば signedIn、なければ signedOut', async () => {
    const { fake, gateway } = setup();
    expect(await gateway.restoreSession()).toEqual({ status: 'signedOut' });
    fake.session = session('u1', 'a@example.com');
    expect(await gateway.restoreSession()).toEqual({ status: 'signedIn', userId: 'u1', email: 'a@example.com' });
  });

  it('restoreSession: 通信できずに更新できなければ OfflineError（ログアウト扱いにしない）', async () => {
    const { fake, gateway } = setup();
    fake.getSessionError = authError('AuthRetryableFetchError', 0);
    await expect(gateway.restoreSession()).rejects.toBeInstanceOf(OfflineError);
  });

  it('restoreSession: サーバーに届かず更新が終わらなければ、待ち時間の上限で OfflineError', async () => {
    vi.useFakeTimers();
    try {
      const fake = new FakeSupabaseAuth();
      fake.getSession = () => new Promise(() => {});
      const gateway = new SupabaseAuthGateway(fake as unknown as SupabaseAuthClient, { restoreTimeoutMs: 8000 });
      const result = gateway.restoreSession().catch((e: unknown) => e);
      await vi.advanceTimersByTimeAsync(8000);
      const error = await result;
      expect(error).toBeInstanceOf(OfflineError);
      expect((error as OfflineError).operation).toBe('read');
    } finally {
      vi.useRealTimers();
    }
  });

  it('restoreSession: 更新を拒否されたら signedOut', async () => {
    const { fake, gateway } = setup();
    fake.getSessionError = authError('AuthApiError', 400, 'refresh_token_not_found');
    expect(await gateway.restoreSession()).toEqual({ status: 'signedOut' });
  });

  it('sendCode: ユーザーを作る設定で送る。429 は OtpRateLimitError、通信できなければ OfflineError', async () => {
    const { fake, gateway } = setup();
    await gateway.sendCode('a@example.com');
    expect(fake.calls[0]).toEqual({
      method: 'signInWithOtp',
      args: { email: 'a@example.com', options: { shouldCreateUser: true } },
    });
    fake.nextError = authError('AuthApiError', 429, 'over_email_send_rate_limit');
    await expect(gateway.sendCode('a@example.com')).rejects.toBeInstanceOf(OtpRateLimitError);
    fake.nextError = authError('AuthRetryableFetchError', 0);
    await expect(gateway.sendCode('a@example.com')).rejects.toBeInstanceOf(OfflineError);
  });

  it('sendCode: 新規登録を止めていて未登録のアドレスなら UnregisteredEmailError（文言は「登録されていません」）', async () => {
    const { fake, gateway } = setup();
    fake.nextError = authError('AuthApiError', 422, 'signup_disabled');
    const error = await gateway.sendCode('stranger@example.com').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(UnregisteredEmailError);
    expect((error as Error).message).toMatch(/^このメールアドレスは登録されていません。/);
    fake.nextError = authError('AuthApiError', 422, 'otp_disabled');
    await expect(gateway.sendCode('stranger@example.com')).rejects.toBeInstanceOf(UnregisteredEmailError);
  });

  it('verifyCode: type email で確かめる。otp_expired は InvalidOtpCodeError', async () => {
    const { fake, gateway } = setup();
    await gateway.verifyCode('a@example.com', '123456');
    expect(fake.calls[0]).toEqual({
      method: 'verifyOtp',
      args: { email: 'a@example.com', token: '123456', type: 'email' },
    });
    fake.nextError = authError('AuthApiError', 403, 'otp_expired');
    await expect(gateway.verifyCode('a@example.com', '000000')).rejects.toBeInstanceOf(InvalidOtpCodeError);
  });

  it('signOut: この端末だけ（scope: local）。通信に失敗しても投げない', async () => {
    const { fake, gateway } = setup();
    fake.nextError = authError('AuthRetryableFetchError', 0);
    await expect(gateway.signOut()).resolves.toBeUndefined();
    expect(fake.calls[0]).toEqual({ method: 'signOut', args: { scope: 'local' } });
  });

  it('onStateChange: SIGNED_IN / TOKEN_REFRESHED / USER_UPDATED → signedIn、SIGNED_OUT → signedOut、INITIAL_SESSION は通知しない', () => {
    const { fake, gateway } = setup();
    const seen: AuthState[] = [];
    const off = gateway.onStateChange((s) => seen.push(s));
    fake.fire('INITIAL_SESSION', null);
    fake.fire('SIGNED_IN', session('u1', 'a@example.com'));
    fake.fire('TOKEN_REFRESHED', session('u1', 'a@example.com'));
    fake.fire('USER_UPDATED', session('u1', 'b@example.com'));
    fake.fire('PASSWORD_RECOVERY', session('u1', 'b@example.com'));
    fake.fire('SIGNED_OUT', null);
    expect(seen.map((s) => (s.status === 'signedIn' ? s.email : s.status))).toEqual([
      'a@example.com',
      'a@example.com',
      'b@example.com',
      'signedOut',
    ]);
    off();
    expect(fake.callbacks.size).toBe(0);
  });

  it('AuthService と組み合わせてログイン〜ログアウトできる', async () => {
    const { gateway } = setup();
    const auth = new AuthService(gateway);
    await auth.start();
    expect(auth.getState().status).toBe('signedOut');
    const email = await auth.sendCode(' A@Example.com ');
    await auth.verifyCode(email, '123 456');
    expect(auth.getState()).toEqual({ status: 'signedIn', userId: 'u1', email: 'a@example.com' });
    await auth.signOut();
    expect(auth.getState().status).toBe('signedOut');
  });
});
