import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import type { Member, MemberId } from '../../domain/household/Member';
import type { SharedServices } from '../../composition';

/** 世帯のメンバー一覧（共有モード）。ローカルモードでは members が null */
export interface MembersState {
  /** 読み込み前・ローカルモードは null */
  members: readonly Member[] | null;
  /** 世帯の代表（ほかのメンバーを外せる人。Q18）。読み込み前・分からなければ null */
  ownerId: MemberId | null;
  /** 読み直す（表示名を変えたあとなど） */
  reload: () => void;
}

const NO_MEMBERS: MembersState = { members: null, ownerId: null, reload: () => {} };

export const MembersContext = createContext<MembersState>(NO_MEMBERS);

/** メンバー一覧（設定画面の「世帯」など）。ローカルモードでは members が null */
export function useMembers(): MembersState {
  return useContext(MembersContext);
}

/**
 * メンバー ID → 表示名（「誰が」の表示。design.md 9.12）。ローカルモード・読み込み前は null
 * （null のときは名前を出さない）
 */
export function useMemberNames(): ReadonlyMap<MemberId, string> | null {
  const { members } = useMembers();
  return useMemo(() => (members === null ? null : new Map(members.map((m) => [m.id, m.displayName]))), [members]);
}

/**
 * MembersProvider の中身。household.listMembers() を読み、メンバーの変更通知（Realtime）と前面復帰で読み直す。
 * 読めなかったとき（オフラインなど）は前の一覧のまま
 */
export function useMembersLoader(shared: SharedServices): MembersState {
  const [list, setList] = useState<{ members: readonly Member[]; ownerId: MemberId | null } | null>(null);
  const [version, setVersion] = useState(0);
  const { household, membership } = shared;

  useEffect(() => {
    let active = true;
    let generation = 0;
    const load = () => {
      const current = ++generation;
      household.listMembers().then(
        (list) => {
          if (active && current === generation) setList(list);
        },
        () => {
          // 前の一覧のまま（名前が出ないだけで操作はできる）
        },
      );
    };
    load();
    const unsubscribe = household.subscribeMembers(membership.householdId, load);
    const onVisible = () => {
      if (document.visibilityState === 'visible') load();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      active = false;
      unsubscribe();
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [household, membership.householdId, version]);

  return useMemo(
    () => ({ members: list?.members ?? null, ownerId: list?.ownerId ?? null, reload: () => setVersion((v) => v + 1) }),
    [list],
  );
}
