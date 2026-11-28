import type { ReactNode } from 'react';
import type { SharedServices } from '../../composition';
import { MembersContext, useMembersLoader } from '../hooks/useMemberNames';

/** 共有モードで、世帯のメンバー一覧を1か所で読み、画面に配る（各画面で読み直さないように） */
export function MembersProvider({ shared, children }: { shared: SharedServices; children: ReactNode }) {
  const state = useMembersLoader(shared);
  return <MembersContext.Provider value={state}>{children}</MembersContext.Provider>;
}
