import { beforeEach, describe, expect, it } from 'vitest';
import { ValidationError } from '../../domain/checklist/errors';
import { FakeAuthGateway } from '../../testing/FakeAuthGateway';
import { OfflineError } from '../errors';
import type { AuthState } from './AuthGateway';
import { AuthService } from './AuthService';
import { InvalidOtpCodeError, OtpRateLimitError } from './errors';

describe('AuthService', () => {
  let gateway: FakeAuthGateway;
  let auth: AuthService;
  let states: AuthState[];

  beforeEach(() => {
    gateway = new FakeAuthGateway();
    auth = new AuthService(gateway);
    states = [];
    auth.subscribe((s) => states.push(s));
  });

  it('start 前は unknown', () => {
    expect(auth.getState()).toEqual({ status: 'unknown' });
  });

  it('保存済みのセッションがなければ signedOut', async () => {
    await auth.start();
    expect(auth.getState()).toEqual({ status: 'signedOut' });
    expect(states).toEqual([{ status: 'signedOut' }]);
  });

  it('保存済みのセッションがあれば signedIn', async () => {
    const userId = gateway.seedSession('papa@example.com');
    await auth.start();
    expect(auth.getState()).toEqual({ status: 'signedIn', userId, email: 'papa@example.com' });
  });

  it('セッションの読み込みに失敗したら例外。状態は unknown のまま、呼び直せる', async () => {
    gateway.failNext('restoreSession', new OfflineError('read'));
    await expect(auth.start()).rejects.toBeInstanceOf(OfflineError);
    expect(auth.getState()).toEqual({ status: 'unknown' });
    await auth.start();
    expect(auth.getState()).toEqual({ status: 'signedOut' });
    // ゲートウェイの購読は1回だけ
    expect(gateway.listenerCount).toBe(1);
  });

  it('sendCode はメールアドレスを正規化して送り、正規化したものを返す', async () => {
    await auth.start();
    await expect(auth.sendCode('  Papa＠Example.com ')).resolves.toBe('papa@example.com');
    expect(gateway.sentCodes).toEqual(['papa@example.com']);
  });

  it('sendCode は形式が違えば送らずに ValidationError', async () => {
    await expect(auth.sendCode('papa')).rejects.toBeInstanceOf(ValidationError);
    expect(gateway.sentCodes).toEqual([]);
  });

  it('sendCode のゲートウェイのエラー（送信が多すぎる）はそのまま', async () => {
    gateway.failNext('sendCode', new OtpRateLimitError());
    await expect(auth.sendCode('papa@example.com')).rejects.toBeInstanceOf(OtpRateLimitError);
  });

  it('verifyCode はコードを正規化して確かめ、signedIn になる', async () => {
    await auth.start();
    const email = await auth.sendCode('papa@example.com');
    await auth.verifyCode(email, '１２３ ４５６');
    expect(gateway.verifiedCodes).toEqual([{ email: 'papa@example.com', code: '123456' }]);
    expect(auth.getState()).toMatchObject({ status: 'signedIn', email: 'papa@example.com' });
    expect(states.at(-1)).toMatchObject({ status: 'signedIn' });
  });

  it('verifyCode は形式が違えば確かめずに ValidationError', async () => {
    await expect(auth.verifyCode('papa@example.com', '12345')).rejects.toBeInstanceOf(ValidationError);
    await expect(auth.verifyCode('papa', '123456')).rejects.toBeInstanceOf(ValidationError);
    expect(gateway.verifiedCodes).toEqual([]);
  });

  it('コードが違えば InvalidOtpCodeError で、signedOut のまま', async () => {
    await auth.start();
    await auth.sendCode('papa@example.com');
    await expect(auth.verifyCode('papa@example.com', '000000')).rejects.toBeInstanceOf(InvalidOtpCodeError);
    expect(auth.getState()).toEqual({ status: 'signedOut' });
  });

  it('verifyCode 後に通知が来なくても、読み直して signedIn になる', async () => {
    const quiet = new (class extends FakeAuthGateway {
      override onStateChange(): () => void {
        return () => {};
      }
    })();
    const service = new AuthService(quiet);
    await service.start();
    await service.sendCode('mama@example.com');
    await service.verifyCode('mama@example.com', '123456');
    expect(service.getState()).toMatchObject({ status: 'signedIn', email: 'mama@example.com' });
  });

  it('signOut で signedOut になる', async () => {
    gateway.seedSession('papa@example.com');
    await auth.start();
    await auth.signOut();
    expect(auth.getState()).toEqual({ status: 'signedOut' });
    expect(gateway.signOutCalls).toBe(1);
  });

  it('signOut の通信に失敗しても signedOut になり、エラーは投げる', async () => {
    gateway.seedSession('papa@example.com');
    await auth.start();
    gateway.failNext('signOut', new OfflineError('write'));
    await expect(auth.signOut()).rejects.toBeInstanceOf(OfflineError);
    expect(auth.getState()).toEqual({ status: 'signedOut' });
  });

  it('トークン更新の失敗（ゲートウェイの signedOut 通知）で signedOut になる', async () => {
    gateway.seedSession('papa@example.com');
    await auth.start();
    gateway.expireSession();
    expect(auth.getState()).toEqual({ status: 'signedOut' });
  });

  it('同じ状態の通知（トークン更新）では購読者に知らせない', async () => {
    gateway.seedSession('papa@example.com');
    await auth.start();
    const before = states.length;
    gateway.refreshToken();
    expect(states).toHaveLength(before);
  });

  it('restoreSession の途中に来た通知を、古い結果で上書きしない', async () => {
    let release!: () => void;
    const slow = new (class extends FakeAuthGateway {
      override async restoreSession(): Promise<AuthState> {
        await new Promise<void>((r) => (release = r));
        return { status: 'signedOut' };
      }
    })();
    const service = new AuthService(slow);
    const started = service.start();
    slow.seedSession('papa@example.com');
    slow.refreshToken(); // 読み込み中にログインの通知
    release();
    await started;
    expect(service.getState()).toMatchObject({ status: 'signedIn' });
  });

  it('購読を解除すると通知されない', async () => {
    const seen: AuthState[] = [];
    const unsubscribe = auth.subscribe((s) => seen.push(s));
    unsubscribe();
    await auth.start();
    expect(seen).toEqual([]);
  });
});
