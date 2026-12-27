import { InvalidOtpCodeError, OtpRateLimitError, UnregisteredEmailError } from '../../application/auth/errors';
import { OfflineError, RemoteServiceError, UserFacingError } from '../../application/errors';
import {
  AlreadyInHouseholdError,
  BackupIdConflictError,
  HouseholdFullError,
  LastMemberError,
  NotHouseholdOwnerError,
} from '../../application/household/errors';
import { ChecklistNotFoundError, DomainError, ValidationError } from '../../domain/checklist/errors';

/**
 * Supabase（PostgREST・RPC・Auth）の呼び出しの失敗（design.md 9.9）。
 * - network: 通信できなかった（fetch の TypeError、navigator.onLine === false、HTTP ステータス 0）
 * - server: それ以外。code は PostgREST のエラーコード（P0001 / 23505 など）、message は 9.4 のコード
 */
export class RemoteCallError extends Error {
  constructor(
    readonly kind: 'network' | 'server',
    readonly code: string | null,
    message: string,
    readonly status: number | null = null,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = 'RemoteCallError';
  }
}

/** 業務上のエラーのコード（RPC の raise exception ... message = '<コード>'。9.4） */
export type RemoteErrorCode =
  | 'not_authenticated'
  | 'not_in_household'
  | 'already_in_household'
  | 'invalid_display_name'
  | 'household_full'
  | 'checklist_not_found'
  | 'invalid_payload'
  | 'last_member'
  | 'cannot_remove_self'
  | 'not_household_owner';

/** 一意制約違反（バックアップ復元で他の世帯の ID と重なった） */
export const UNIQUE_VIOLATION = '23505';

// Chrome「Failed to fetch」、Safari「Load failed」、Firefox「NetworkError when attempting to fetch resource.」
const NETWORK_MESSAGE = /failed to fetch|load failed|networkerror|network request failed|fetch failed/i;

function isNavigatorOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

function stringProp(value: unknown, key: string): string | null {
  if (typeof value !== 'object' || value === null) return null;
  const v = (value as Record<string, unknown>)[key];
  return typeof v === 'string' ? v : null;
}

function numberProp(value: unknown, key: string): number | null {
  if (typeof value !== 'object' || value === null) return null;
  const v = (value as Record<string, unknown>)[key];
  return typeof v === 'number' ? v : null;
}

/**
 * supabase-js の結果の error（PostgrestError など）や投げられた例外を RemoteCallError にする。
 * status は PostgREST の応答のステータス（通信できなかったときは 0）。
 */
export function toRemoteCallError(error: unknown, status?: number | null): RemoteCallError {
  if (error instanceof RemoteCallError) return error;
  const message = stringProp(error, 'message') ?? (error instanceof Error ? error.message : String(error));
  const code = stringProp(error, 'code');
  const httpStatus = status ?? numberProp(error, 'status');
  const network =
    error instanceof TypeError ||
    stringProp(error, 'name') === 'TypeError' ||
    httpStatus === 0 ||
    NETWORK_MESSAGE.test(message) ||
    ((code === null || code === '') && isNavigatorOffline());
  return new RemoteCallError(network ? 'network' : 'server', code === '' ? null : code, message, httpStatus, {
    cause: error,
  });
}

/** 業務上のエラー（P0001）ならそのコード */
export function remoteErrorCode(e: RemoteCallError): string | null {
  return e.kind === 'server' && (e.code === 'P0001' || e.code === null) ? e.message : null;
}

/**
 * リポジトリ・ゲートウェイが投げるエラーに変える。
 * network → OfflineError、checklist_not_found → ChecklistNotFoundError（ID は呼び出し側で渡す）、
 * 世帯の業務エラー → 各エラー、それ以外 → RemoteServiceError（cause に元のエラー）。
 * すでにアプリのエラー（UserFacingError・DomainError）ならそのまま返す。
 */
export function toAppError(
  error: unknown,
  operation: 'read' | 'write',
  context: { checklistId?: string } = {},
): Error {
  if (error instanceof UserFacingError || error instanceof DomainError) return error;
  const e = toRemoteCallError(error);
  if (e.kind === 'network') return new OfflineError(operation, { cause: e });
  switch (remoteErrorCode(e)) {
    case 'checklist_not_found':
      if (context.checklistId !== undefined) return new ChecklistNotFoundError(context.checklistId);
      break;
    case 'already_in_household':
      return new AlreadyInHouseholdError({ cause: e });
    case 'household_full':
      return new HouseholdFullError({ cause: e });
    case 'last_member':
      return new LastMemberError({ cause: e });
    case 'not_household_owner':
      return new NotHouseholdOwnerError({ cause: e });
    case 'invalid_display_name':
      return new ValidationError('表示名は1〜10文字で入力してください', 'displayName');
  }
  return new RemoteServiceError({ cause: e });
}

/** バックアップ復元（restore_backup・replace_all_checklists）のエラー。ID の重なり（23505）は BackupIdConflictError */
export function toReplaceAllError(error: unknown): Error {
  const e = error instanceof UserFacingError || error instanceof DomainError ? null : toRemoteCallError(error);
  if (e !== null && e.kind === 'server' && e.code === UNIQUE_VIOLATION) return new BackupIdConflictError({ cause: e });
  return toAppError(e ?? error, 'write');
}

/** 新規登録を止めているときに、未登録のアドレスへコードを送ろうとしたエラーのコード（supabase-js の ErrorCode） */
const UNREGISTERED_EMAIL_CODES: ReadonlySet<string> = new Set(['signup_disabled', 'otp_disabled', 'user_not_found']);
const SIGNUPS_NOT_ALLOWED_MESSAGE = /signups? not allowed/i;

/**
 * Supabase Auth のエラー（AuthError: status・code を持つ）を変える（design.md 9.9）。
 * - 通信できない（AuthRetryableFetchError のステータス 0 など）→ OfflineError
 * - 429・over_email_send_rate_limit など → OtpRateLimitError
 * - sendCode の signup_disabled・otp_disabled・user_not_found（新規登録を止めていて未登録のアドレス。
 *   古い Auth サーバーはコードなしで「Signups not allowed for otp」）→ UnregisteredEmailError
 * - verifyCode の otp_expired・400・403 → InvalidOtpCodeError
 * - それ以外 → RemoteServiceError
 */
export function toAuthAppError(error: unknown, operation: 'restoreSession' | 'sendCode' | 'verifyCode'): Error {
  if (error instanceof UserFacingError || error instanceof DomainError) return error;
  const status = numberProp(error, 'status');
  const code = stringProp(error, 'code');
  const message = stringProp(error, 'message') ?? '';
  const network =
    error instanceof TypeError ||
    (stringProp(error, 'name') === 'AuthRetryableFetchError' && (status === 0 || status === null)) ||
    status === 0 ||
    NETWORK_MESSAGE.test(message) ||
    (status === null && isNavigatorOffline());
  if (network) return new OfflineError(operation === 'restoreSession' ? 'read' : 'write', { cause: error });
  if (status === 429 || (code !== null && /rate_limit/.test(code))) return new OtpRateLimitError({ cause: error });
  if (
    operation === 'sendCode' &&
    ((code !== null && UNREGISTERED_EMAIL_CODES.has(code)) || SIGNUPS_NOT_ALLOWED_MESSAGE.test(message))
  ) {
    return new UnregisteredEmailError({ cause: error });
  }
  if (operation === 'verifyCode' && (code === 'otp_expired' || status === 400 || status === 403)) {
    return new InvalidOtpCodeError({ cause: error });
  }
  return new RemoteServiceError({ cause: error });
}
