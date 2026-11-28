import { UserFacingError } from '../errors';

/** ログインのコードが違う・有効期限切れ */
export class InvalidOtpCodeError extends UserFacingError {
  constructor(options?: { cause?: unknown }) {
    super('コードが違うか、有効期限が切れています', options);
  }
}

/** コードの送信が多すぎる（Supabase Auth のレート制限） */
export class OtpRateLimitError extends UserFacingError {
  constructor(options?: { cause?: unknown }) {
    super('送信が多すぎます。しばらく待ってからもう一度お試しください', options);
  }
}
