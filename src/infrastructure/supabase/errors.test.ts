import { afterEach, describe, expect, it, vi } from 'vitest';
import { InvalidOtpCodeError, OtpRateLimitError, UnregisteredEmailError } from '../../application/auth/errors';
import { OfflineError, RemoteServiceError } from '../../application/errors';
import {
  AlreadyInHouseholdError,
  BackupIdConflictError,
  HouseholdFullError,
} from '../../application/household/errors';
import { ChecklistNotFoundError, ValidationError } from '../../domain/checklist/errors';
import { RemoteCallError, toAppError, toAuthAppError, toRemoteCallError, toReplaceAllError } from './errors';

/** PostgREST が通信できなかったときに返す error（status 0） */
const fetchFailure = (message: string) => ({ message: `TypeError: ${message}`, details: '', hint: '', code: '' });
const rpcError = (message: string, code = 'P0001') => ({ message, details: '', hint: '', code });

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('toRemoteCallError', () => {
  it.each([
    ['Chrome', fetchFailure('Failed to fetch'), 0],
    ['Safari', fetchFailure('Load failed'), 0],
    ['ステータス 0', { message: 'x', code: '' }, 0],
  ])('%s は network', (_label, error, status) => {
    const e = toRemoteCallError(error, status);
    expect(e.kind).toBe('network');
    expect(e.code).toBeNull();
  });

  it('投げられた TypeError: Load failed は network', () => {
    expect(toRemoteCallError(new TypeError('Load failed')).kind).toBe('network');
  });

  it('navigator.onLine が false なら network', () => {
    vi.stubGlobal('navigator', { onLine: false });
    expect(toRemoteCallError(new Error('something')).kind).toBe('network');
  });

  it('PostgREST のエラーは server で code と message を持つ', () => {
    const e = toRemoteCallError(rpcError('checklist_not_found'), 400);
    expect(e).toMatchObject({ kind: 'server', code: 'P0001', message: 'checklist_not_found', status: 400 });
  });
});

describe('toAppError', () => {
  it('network → OfflineError（operation 付き）', () => {
    const e = toAppError(new RemoteCallError('network', null, 'Load failed'), 'write');
    expect(e).toBeInstanceOf(OfflineError);
    expect((e as OfflineError).operation).toBe('write');
    expect(e.message).toBe('オフラインのため保存できませんでした');
  });

  it('checklist_not_found → ChecklistNotFoundError（ID は呼び出し側）', () => {
    const e = toAppError(toRemoteCallError(rpcError('checklist_not_found')), 'write', { checklistId: 'c1' });
    expect(e).toBeInstanceOf(ChecklistNotFoundError);
    expect((e as ChecklistNotFoundError).checklistId).toBe('c1');
  });

  it('世帯の業務エラー', () => {
    expect(toAppError(rpcError('already_in_household'), 'write')).toBeInstanceOf(AlreadyInHouseholdError);
    expect(toAppError(rpcError('household_full'), 'write')).toBeInstanceOf(HouseholdFullError);
    const v = toAppError(rpcError('invalid_display_name'), 'write');
    expect(v).toBeInstanceOf(ValidationError);
    expect((v as ValidationError).field).toBe('displayName');
  });

  it('それ以外は RemoteServiceError（cause に元のエラー）', () => {
    const e = toAppError(rpcError('permission denied', '42501'), 'read');
    expect(e).toBeInstanceOf(RemoteServiceError);
    expect((e.cause as RemoteCallError).code).toBe('42501');
  });

  it('アプリのエラーはそのまま', () => {
    const offline = new OfflineError('read');
    expect(toAppError(offline, 'write')).toBe(offline);
  });
});

describe('toReplaceAllError', () => {
  it('23505 → BackupIdConflictError', () => {
    expect(toReplaceAllError(rpcError('duplicate key value violates unique constraint', '23505'))).toBeInstanceOf(
      BackupIdConflictError,
    );
  });
  it('通信できなければ OfflineError', () => {
    expect(toReplaceAllError(new TypeError('Failed to fetch'))).toBeInstanceOf(OfflineError);
  });
});

describe('toAuthAppError', () => {
  /** supabase-js の AuthError の形 */
  const authError = (name: string, status: number | undefined, code?: string) =>
    Object.assign(new Error('x'), { name, status, code });

  it('AuthRetryableFetchError（ステータス 0）は OfflineError', () => {
    expect(toAuthAppError(authError('AuthRetryableFetchError', 0), 'sendCode')).toBeInstanceOf(OfflineError);
    const restore = toAuthAppError(authError('AuthRetryableFetchError', 0), 'restoreSession');
    expect((restore as OfflineError).operation).toBe('read');
  });

  it('429・over_email_send_rate_limit は OtpRateLimitError', () => {
    expect(toAuthAppError(authError('AuthApiError', 429, 'over_email_send_rate_limit'), 'sendCode')).toBeInstanceOf(
      OtpRateLimitError,
    );
    expect(toAuthAppError(authError('AuthApiError', 400, 'over_email_send_rate_limit'), 'sendCode')).toBeInstanceOf(
      OtpRateLimitError,
    );
    expect(toAuthAppError(authError('AuthApiError', 429, 'over_request_rate_limit'), 'verifyCode')).toBeInstanceOf(
      OtpRateLimitError,
    );
  });

  it('verifyCode の otp_expired・400・403 は InvalidOtpCodeError', () => {
    expect(toAuthAppError(authError('AuthApiError', 403, 'otp_expired'), 'verifyCode')).toBeInstanceOf(
      InvalidOtpCodeError,
    );
    expect(toAuthAppError(authError('AuthApiError', 400), 'verifyCode')).toBeInstanceOf(InvalidOtpCodeError);
  });

  it('新規登録を止めていて未登録のアドレスなら（sendCode）UnregisteredEmailError', () => {
    for (const code of ['signup_disabled', 'otp_disabled', 'user_not_found']) {
      expect(toAuthAppError(authError('AuthApiError', 422, code), 'sendCode')).toBeInstanceOf(UnregisteredEmailError);
    }
    // 古い Auth サーバー: コードなし・メッセージだけ
    const legacy = Object.assign(new Error('Signups not allowed for otp'), { name: 'AuthApiError', status: 422 });
    expect(toAuthAppError(legacy, 'sendCode')).toBeInstanceOf(UnregisteredEmailError);
    // verifyCode では従来どおり
    expect(toAuthAppError(authError('AuthApiError', 400, 'otp_disabled'), 'verifyCode')).toBeInstanceOf(
      InvalidOtpCodeError,
    );
  });

  it('それ以外は RemoteServiceError', () => {
    expect(toAuthAppError(authError('AuthApiError', 400, 'validation_failed'), 'sendCode')).toBeInstanceOf(
      RemoteServiceError,
    );
    expect(toAuthAppError(authError('AuthRetryableFetchError', 503), 'verifyCode')).toBeInstanceOf(
      RemoteServiceError,
    );
  });
});
