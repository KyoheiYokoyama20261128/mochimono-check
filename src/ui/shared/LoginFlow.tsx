import { useState } from 'react';
import type { SharedRuntime } from '../../composition';
import { LoginCodePage } from './LoginCodePage';
import { LoginEmailPage } from './LoginEmailPage';

type Step = { step: 'email'; email: string } | { step: 'code'; email: string; sentAtMs: number };

/** 未ログイン（signedOut）のときの画面。A1（メール）→ A2（コード）。ログインできれば SharedAppGate が次の画面に切り替える */
export function LoginFlow({ shared }: { shared: SharedRuntime }) {
  const [state, setState] = useState<Step>({ step: 'email', email: '' });
  if (state.step === 'email') {
    return (
      <LoginEmailPage
        auth={shared.auth}
        initialEmail={state.email}
        onSent={(email) => setState({ step: 'code', email, sentAtMs: Date.now() })}
      />
    );
  }
  return (
    <LoginCodePage
      auth={shared.auth}
      email={state.email}
      sentAtMs={state.sentAtMs}
      onResent={() => setState({ ...state, sentAtMs: Date.now() })}
      onChangeEmail={() => setState({ step: 'email', email: state.email })}
    />
  );
}
