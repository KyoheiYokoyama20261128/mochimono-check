import type { AuthGateway, AuthState } from '../application/auth/AuthGateway';
import { InvalidOtpCodeError } from '../application/auth/errors';

type Method = 'restoreSession' | 'sendCode' | 'verifyCode' | 'signOut';

/**
 * テスト用の AuthGateway。メールの代わりに sentCodes に記録し、validCode と一致すればログインする。
 * failNext で次の1回の呼び出しを失敗させられる。
 */
export class FakeAuthGateway implements AuthGateway {
  /** 正しいコード（全員共通） */
  validCode = '123456';
  /** sendCode に渡されたメールアドレス */
  readonly sentCodes: string[] = [];
  /** verifyCode に渡された { email, code } */
  readonly verifiedCodes: Array<{ email: string; code: string }> = [];
  signOutCalls = 0;

  private session: { userId: string; email: string } | null = null;
  private readonly userIds = new Map<string, string>();
  private readonly listeners = new Set<(state: AuthState) => void>();
  private readonly failures = new Map<Method, unknown>();

  /** 端末にログイン済みのセッションが保存されている状態にする（通知はしない） */
  seedSession(email: string): string {
    const userId = this.userIdOf(email);
    this.session = { userId, email };
    return userId;
  }

  /** 次の1回の呼び出しを error で失敗させる */
  failNext(method: Method, error: unknown): void {
    this.failures.set(method, error);
  }

  /** トークンの更新に失敗した（＝ログアウト扱い）ことを通知する */
  expireSession(): void {
    this.session = null;
    this.emit({ status: 'signedOut' });
  }

  /** トークンを更新した（同じユーザーで signedIn を通知し直す） */
  refreshToken(): void {
    if (this.session !== null) this.emit({ status: 'signedIn', ...this.session });
  }

  get listenerCount(): number {
    return this.listeners.size;
  }

  async restoreSession(): Promise<AuthState> {
    this.throwIfFailing('restoreSession');
    return this.currentState();
  }

  async sendCode(email: string): Promise<void> {
    this.throwIfFailing('sendCode');
    this.sentCodes.push(email);
  }

  async verifyCode(email: string, code: string): Promise<void> {
    this.throwIfFailing('verifyCode');
    this.verifiedCodes.push({ email, code });
    if (code !== this.validCode || !this.sentCodes.includes(email)) throw new InvalidOtpCodeError();
    this.session = { userId: this.userIdOf(email), email };
    this.emit(this.currentState());
  }

  async signOut(): Promise<void> {
    this.signOutCalls += 1;
    const failure = this.failures.get('signOut');
    // 通信に失敗しても端末のセッションは消す（AuthGateway の約束）
    this.session = null;
    this.emit({ status: 'signedOut' });
    if (failure !== undefined) {
      this.failures.delete('signOut');
      throw failure;
    }
  }

  onStateChange(listener: (state: AuthState) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private currentState(): AuthState {
    return this.session === null ? { status: 'signedOut' } : { status: 'signedIn', ...this.session };
  }

  private userIdOf(email: string): string {
    let id = this.userIds.get(email);
    if (id === undefined) {
      id = `user-${this.userIds.size + 1}`;
      this.userIds.set(email, id);
    }
    return id;
  }

  private throwIfFailing(method: Method): void {
    if (!this.failures.has(method)) return;
    const error = this.failures.get(method);
    this.failures.delete(method);
    throw error;
  }

  private emit(state: AuthState): void {
    for (const listener of [...this.listeners]) listener(state);
  }
}
