import { useEffect, useState, type ComponentType, type ReactNode } from 'react';
import type { Membership } from '../../application/household/HouseholdGateway';
import type { Services, SharedRuntime } from '../../composition';
import { useSharedSessionState } from '../hooks/useSharedSessionState';
import { HouseholdSetup } from './HouseholdSetup';
import { LocalUploadPrompt } from './LocalUploadPrompt';
import { LoginFlow } from './LoginFlow';
import { SharedStarting, SharedStartupError } from './SharedStartupError';

/** ゲートの各画面（SharedSessionState の status ごと。テストでは差し替えられる） */
export interface GateScreens {
  /** starting: セッション・所属の確認中 */
  Starting: ComponentType;
  /** signedOut: A1 / A2 */
  SignedOut: ComponentType<{ shared: SharedRuntime }>;
  /** needsHousehold: H1〜H3（notice: 世帯から抜けた・外された直後の知らせ。Q17） */
  NeedsHousehold: ComponentType<{ shared: SharedRuntime; email: string; notice?: 'left' | 'removed' }>;
  /** error: E1（オフラインで起動など） */
  StartupError: ComponentType<{ shared: SharedRuntime; error: unknown }>;
  /** ready で justCreated: M1（この端末のリストを共有に移すか） */
  LocalUpload: ComponentType<{ shared: SharedRuntime }>;
}

export const DEFAULT_GATE_SCREENS: GateScreens = {
  Starting: SharedStarting,
  SignedOut: LoginFlow,
  NeedsHousehold: HouseholdSetup,
  StartupError: SharedStartupError,
  LocalUpload: LocalUploadPrompt,
};

interface Props {
  shared: SharedRuntime;
  /** 所属が決まったら、その世帯用のサービスでアプリ本体を描画する */
  children: (services: Services) => ReactNode;
  screens?: GateScreens;
}

/**
 * 共有モードの入口（ルーターの外。design.md 9.12）。SharedSessionState に応じてゲートの画面を出し分け、
 * ready になったらアプリ本体を出す。URL（ハッシュ）は変えないので、ログイン後は開いていた画面がそのまま出る。
 * session.start() は main.tsx が1回だけ呼ぶ。
 */
export function SharedAppGate({ shared, children, screens = DEFAULT_GATE_SCREENS }: Props) {
  const state = useSharedSessionState(shared.session);
  useRetryWhenOnline(shared, state.status === 'error');

  switch (state.status) {
    case 'starting':
      return <screens.Starting />;
    case 'signedOut':
      return <screens.SignedOut shared={shared} />;
    case 'needsHousehold':
      return <screens.NeedsHousehold shared={shared} email={state.email} notice={state.notice} />;
    case 'error':
      return <screens.StartupError shared={shared} error={state.error} />;
    case 'ready': {
      // 世帯を作った直後は、アプリ本体の前に M1（この端末のリストを共有に移すか）を出す（9.11）
      if (state.justCreated) return <screens.LocalUpload shared={shared} />;
      const { membership } = state;
      return (
        <HouseholdApp
          key={`${membership.householdId}:${membership.member.id}`}
          shared={shared}
          membership={membership}
        >
          {children}
        </HouseholdApp>
      );
    }
  }
}

/** 所属ごとに1回だけ世帯用のサービスを作る（世帯・メンバーが変わったら key で作り直す） */
function HouseholdApp({
  shared,
  membership,
  children,
}: {
  shared: SharedRuntime;
  membership: Membership;
  children: (services: Services) => ReactNode;
}) {
  const [services] = useState(() => shared.createHouseholdServices(membership));
  return children(services);
}

/** 起動時のエラー（E1）の間、通信が戻ったら自動で再試行する */
function useRetryWhenOnline(shared: SharedRuntime, active: boolean): void {
  useEffect(() => {
    if (!active) return;
    return shared.connection.subscribe((status) => {
      if (status === 'online') void shared.session.retry();
    });
  }, [shared, active]);
}
