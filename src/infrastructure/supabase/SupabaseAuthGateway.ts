import type { AuthChangeEvent, Session, SupabaseClient } from '@supabase/supabase-js';
import type { AuthGateway, AuthState } from '../../application/auth/AuthGateway';
import { OfflineError } from '../../application/errors';
import { toAuthAppError } from './errors';

export type SupabaseAuthClient = Pick<
  SupabaseClient['auth'],
  'getSession' | 'signInWithOtp' | 'verifyOtp' | 'signOut' | 'onAuthStateChange'
>;

function stateOf(session: Session | null): AuthState {
  if (session === null) return { status: 'signedOut' };
  return { status: 'signedIn', userId: session.user.id, email: session.user.email ?? '' };
}

/**
 * Supabase Auth のメール OTP（design.md 9.9）。
 * onAuthStateChange の SIGNED_IN / TOKEN_REFRESHED / USER_UPDATED → signedIn、SIGNED_OUT → signedOut。
 * INITIAL_SESSION は restoreSession と同じ内容なので通知しない（通信できずトークンを更新できなかったときにも
 * session = null で届き、ログアウトと見分けられないため。restoreSession はそれを OfflineError にする）。
 */
export class SupabaseAuthGateway implements AuthGateway {
  private readonly restoreTimeoutMs: number;

  constructor(
    private readonly auth: SupabaseAuthClient,
    options: {
      /**
       * restoreSession の待ち時間の上限。期限切れのトークンを更新できない（サーバーに届かない）とき、
       * supabase-js は約30秒再試行するので、それより早く OfflineError にして E1 を出す。既定 8000ms
       */
      restoreTimeoutMs?: number;
    } = {},
  ) {
    this.restoreTimeoutMs = options.restoreTimeoutMs ?? 8000;
  }

  async restoreSession(): Promise<AuthState> {
    let result: Awaited<ReturnType<SupabaseAuthClient['getSession']>>;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new OfflineError('read', { cause: new Error('restoreSession timed out') })),
          this.restoreTimeoutMs,
        );
      });
      // 時間切れの後で更新できたら、onAuthStateChange の TOKEN_REFRESHED（signedIn）で状態が進む
      result = await Promise.race([this.auth.getSession(), timeout]);
    } catch (e) {
      throw toAuthAppError(e, 'restoreSession');
    } finally {
      clearTimeout(timer);
    }
    const { data, error } = result;
    if (error !== null) {
      const appError = toAuthAppError(error, 'restoreSession');
      // 通信できずに更新できなかった（セッションは端末に残っている）。ログアウト扱いにせず、再試行できるようにする
      if (appError instanceof OfflineError) throw appError;
      // 更新を拒否された（期限切れ・取り消し）などはログアウト扱い
      return { status: 'signedOut' };
    }
    return stateOf(data.session);
  }

  async sendCode(email: string): Promise<void> {
    let error: unknown;
    try {
      ({ error } = await this.auth.signInWithOtp({ email, options: { shouldCreateUser: true } }));
    } catch (e) {
      error = e;
    }
    if (error !== null && error !== undefined) throw toAuthAppError(error, 'sendCode');
  }

  async verifyCode(email: string, code: string): Promise<void> {
    let error: unknown;
    try {
      ({ error } = await this.auth.verifyOtp({ email, token: code, type: 'email' }));
    } catch (e) {
      error = e;
    }
    if (error !== null && error !== undefined) throw toAuthAppError(error, 'verifyCode');
  }

  /** この端末だけログアウトする。supabase-js は通信の前に端末のセッションを消すので、通信の失敗は無視する */
  async signOut(): Promise<void> {
    try {
      await this.auth.signOut({ scope: 'local' });
    } catch {
      // 端末のセッションは消えている
    }
  }

  onStateChange(listener: (state: AuthState) => void): () => void {
    const { data } = this.auth.onAuthStateChange((event: AuthChangeEvent, session: Session | null) => {
      switch (event) {
        case 'SIGNED_IN':
        case 'TOKEN_REFRESHED':
        case 'USER_UPDATED':
          if (session !== null) listener(stateOf(session));
          break;
        case 'SIGNED_OUT':
          listener({ status: 'signedOut' });
          break;
        default:
          // INITIAL_SESSION・PASSWORD_RECOVERY・MFA_CHALLENGE_VERIFIED は使わない
          break;
      }
    });
    return () => data.subscription.unsubscribe();
  }
}
