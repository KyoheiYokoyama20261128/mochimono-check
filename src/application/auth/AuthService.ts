import { parseEmailAddress } from '../../domain/account/EmailAddress';
import { parseOtpCode } from '../../domain/account/OtpCode';
import type { AuthGateway, AuthState } from './AuthGateway';

function sameState(a: AuthState, b: AuthState): boolean {
  if (a.status !== b.status) return false;
  if (a.status === 'signedIn' && b.status === 'signedIn') return a.userId === b.userId && a.email === b.email;
  return true;
}

/**
 * ログインのユースケース（design.md 9.8）。入力の正規化（ドメインの parse 関数）とログイン状態の保持・通知だけを行う。
 * 入力が不正なら ValidationError（通信しない）。通信・認証のエラーはゲートウェイのものをそのまま投げる。
 */
export class AuthService {
  private state: AuthState = { status: 'unknown' };
  private readonly listeners = new Set<(state: AuthState) => void>();
  private unsubscribeGateway: (() => void) | null = null;
  /** ゲートウェイから通知を受けた回数（restoreSession の結果より新しい通知を優先するため） */
  private gatewayEvents = 0;

  constructor(private readonly gateway: AuthGateway) {}

  getState(): AuthState {
    return this.state;
  }

  /** 状態の変化を通知する。戻り値は購読解除関数 */
  subscribe(listener: (state: AuthState) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** 起動時に1回呼ぶ（失敗したあとの再試行で呼び直してもよい）。保存済みのセッションを読む */
  async start(): Promise<void> {
    this.unsubscribeGateway ??= this.gateway.onStateChange((s) => {
      this.gatewayEvents += 1;
      this.setState(s);
    });
    const eventsBefore = this.gatewayEvents;
    const restored = await this.gateway.restoreSession();
    // 読み込み中にログイン・ログアウトの通知が来ていたら、そちらが新しい
    if (this.gatewayEvents === eventsBefore) this.setState(restored);
  }

  /** parseEmailAddress で正規化してから送る。正規化したアドレスを返す（コード入力画面に表示） */
  async sendCode(email: string): Promise<string> {
    const normalized = parseEmailAddress(email);
    await this.gateway.sendCode(normalized);
    return normalized;
  }

  /** parseEmailAddress・parseOtpCode で正規化してから確かめる。成功すると状態が signedIn になる */
  async verifyCode(email: string, code: string): Promise<void> {
    const normalizedEmail = parseEmailAddress(email);
    const normalizedCode = parseOtpCode(code);
    await this.gateway.verifyCode(normalizedEmail, normalizedCode);
    // 通常は onStateChange で signedIn になっている。来ていなければ読み直す
    if (this.state.status !== 'signedIn') this.setState(await this.gateway.restoreSession());
  }

  /** この端末だけログアウトする。ゲートウェイが失敗しても状態は signedOut にする */
  async signOut(): Promise<void> {
    try {
      await this.gateway.signOut();
    } finally {
      this.setState({ status: 'signedOut' });
    }
  }

  private setState(next: AuthState): void {
    if (sameState(this.state, next)) return;
    this.state = next;
    for (const listener of [...this.listeners]) listener(next);
  }
}
