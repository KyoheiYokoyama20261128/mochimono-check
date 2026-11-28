import { useState } from 'react';
import type { SharedRuntime } from '../../composition';
import { CreateHouseholdPage } from './CreateHouseholdPage';
import { HouseholdChoicePage } from './HouseholdChoicePage';
import { JoinHouseholdPage } from './JoinHouseholdPage';

/** ログイン済みで世帯に入っていない（needsHousehold）ときの画面。H1（選ぶ）→ H2（作る）／H3（参加） */
export function HouseholdSetup({ shared, email }: { shared: SharedRuntime; email: string }) {
  const [step, setStep] = useState<'choice' | 'create' | 'join'>('choice');
  const back = () => setStep('choice');
  switch (step) {
    case 'choice':
      return (
        <HouseholdChoicePage
          email={email}
          onCreate={() => setStep('create')}
          onJoin={() => setStep('join')}
          onSignOut={() => shared.auth.signOut()}
        />
      );
    case 'create':
      return <CreateHouseholdPage session={shared.session} onBack={back} />;
    case 'join':
      return <JoinHouseholdPage session={shared.session} onBack={back} />;
  }
}
