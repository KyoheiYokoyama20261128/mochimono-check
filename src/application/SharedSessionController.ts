import type { Member } from '../domain/household/Member';
import type { AuthState } from './auth/AuthGateway';
import type { AuthService } from './auth/AuthService';
import type { Membership } from './household/HouseholdGateway';
import type { HouseholdService } from './household/HouseholdService';

/** 共有モードで今どの画面を出すか（design.md 9.8・9.12） */
export type SharedSessionState =
  | { status: 'starting' } // セッション・所属の確認中
  | { status: 'signedOut' } // A1 / A2
  | { status: 'needsHousehold'; email: string } // H1〜H3
  | { status: 'ready'; email: string; membership: Membership; justCreated: boolean } // アプリ本体（justCreated なら M1 を先に出す）
  | { status: 'error'; error: unknown }; // 起動時に所属を読めなかった（オフラインなど）

/**
 * 認証状態と所属を組み合わせて「今どの画面を出すか」を決める。UI はこの状態を見るだけにする。
 * 認証状態が signedOut になったら（ログアウト・トークン更新の失敗）、どの状態からでも signedOut にする。
 */
export class SharedSessionController {
  private state: SharedSessionState = { status: 'starting' };
  private readonly listeners = new Set<(state: SharedSessionState) => void>();
  private unsubscribeAuth: (() => void) | null = null;
  /** 所属を確かめた（確かめている）ユーザー。同じユーザーの通知（トークン更新など）では読み直さない */
  private resolvedUserId: string | null = null;
  /** 古い非同期処理の結果で状態を上書きしないための世代番号 */
  private generation = 0;
  private resolving: Promise<void> = Promise.resolve();

  constructor(
    private readonly auth: AuthService,
    private readonly household: HouseholdService,
  ) {}

  getState(): SharedSessionState {
    return this.state;
  }

  /** 状態の変化を通知する。戻り値は購読解除関数 */
  subscribe(listener: (state: SharedSessionState) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** auth.start() → signedIn なら getMyMembership()。失敗したら error */
  async start(): Promise<void> {
    this.unsubscribeAuth ??= this.auth.subscribe((s) => this.onAuthState(s));
    await this.startAuth();
  }

  /** error から再試行（「再読み込み」ボタン・online イベント）。error 以外のときは何もしない */
  async retry(): Promise<void> {
    if (this.state.status !== 'error') return;
    const auth = this.auth.getState();
    if (auth.status === 'signedIn') {
      this.resolvedUserId = auth.userId;
      this.resolving = this.resolveMembership(auth.email);
      await this.resolving;
    } else {
      await this.startAuth();
    }
  }

  /** 世帯を作る。成功で ready（justCreated: true）。失敗したら状態は変えずにエラーを投げる */
  async createHousehold(displayName: string): Promise<void> {
    const { email, generation } = this.requireNeedsHousehold();
    const membership = await this.household.createHousehold(displayName);
    if (generation !== this.generation) return;
    this.setState({ status: 'ready', email, membership, justCreated: true });
  }

  /** 招待コードで参加する。成功で ready（justCreated: false）。失敗したら状態は変えずにエラーを投げる */
  async joinHousehold(code: string, displayName: string): Promise<void> {
    const { email, generation } = this.requireNeedsHousehold();
    const membership = await this.household.joinHousehold(code, displayName);
    if (generation !== this.generation) return;
    this.setState({ status: 'ready', email, membership, justCreated: false });
  }

  /** M1（共有に移す確認）を閉じた（justCreated: false にする） */
  finishLocalUpload(): void {
    if (this.state.status !== 'ready' || !this.state.justCreated) return;
    this.setState({ ...this.state, justCreated: false });
  }

  /** 表示名を変えたとき。ready 以外・別のメンバーなら何もしない */
  updateMembership(member: Member): void {
    if (this.state.status !== 'ready' || this.state.membership.member.id !== member.id) return;
    this.setState({ ...this.state, membership: { ...this.state.membership, member } });
  }

  // ---- private ----

  private async startAuth(): Promise<void> {
    const generation = ++this.generation;
    this.resolvedUserId = null;
    this.setState({ status: 'starting' });
    try {
      await this.auth.start();
    } catch (error) {
      if (generation === this.generation) this.setState({ status: 'error', error });
      return;
    }
    // 状態が変わらなかった（通知が来なかった）ときのために、今の状態でも判定する
    this.onAuthState(this.auth.getState());
    await this.resolving;
  }

  private onAuthState(auth: AuthState): void {
    if (auth.status === 'unknown') return;
    if (auth.status === 'signedOut') {
      this.generation += 1;
      this.resolvedUserId = null;
      this.setState({ status: 'signedOut' });
      return;
    }
    if (auth.userId === this.resolvedUserId) return;
    this.resolvedUserId = auth.userId;
    this.resolving = this.resolveMembership(auth.email);
  }

  private async resolveMembership(email: string): Promise<void> {
    const generation = ++this.generation;
    this.setState({ status: 'starting' });
    try {
      const membership = await this.household.getMyMembership();
      if (generation !== this.generation) return;
      this.setState(
        membership === null
          ? { status: 'needsHousehold', email }
          : { status: 'ready', email, membership, justCreated: false },
      );
    } catch (error) {
      if (generation !== this.generation) return;
      this.setState({ status: 'error', error });
    }
  }

  private requireNeedsHousehold(): { email: string; generation: number } {
    if (this.state.status !== 'needsHousehold') {
      throw new Error(`世帯の準備中ではありません（${this.state.status}）`);
    }
    return { email: this.state.email, generation: this.generation };
  }

  private setState(next: SharedSessionState): void {
    this.state = next;
    for (const listener of [...this.listeners]) listener(next);
  }
}
