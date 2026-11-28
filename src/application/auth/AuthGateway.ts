/** ログインの状態（design.md 9.8） */
export type AuthState =
  | { status: 'unknown' } // 起動直後（保存済みセッションの確認中）
  | { status: 'signedOut' }
  | { status: 'signedIn'; userId: string; email: string };

/**
 * 認証（Supabase Auth のメール OTP）の窓口。実装は infrastructure/supabase/SupabaseAuthGateway。
 * email・code は AuthService が正規化してから渡す。
 */
export interface AuthGateway {
  /** 端末に保存されたセッションを読み、今の状態を返す（期限切れなら更新を試みる） */
  restoreSession(): Promise<AuthState>;
  /** コードをメールで送る（ユーザーがいなければ作る）。OtpRateLimitError / UnregisteredEmailError（新規登録を止めている）/ OfflineError */
  sendCode(email: string): Promise<void>;
  /** コードを確かめてログインする。成功したら onStateChange で signedIn を通知する。InvalidOtpCodeError / OfflineError */
  verifyCode(email: string, code: string): Promise<void>;
  /** この端末だけログアウト。通信に失敗しても端末のセッションは消す */
  signOut(): Promise<void>;
  /** ログイン・ログアウト・トークン更新の失敗（＝ログアウト扱い）を通知。戻り値は購読解除関数 */
  onStateChange(listener: (state: AuthState) => void): () => void;
}
