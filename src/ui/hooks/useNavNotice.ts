import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import type { NavState } from '../navigation';

/**
 * 履歴の state で受け取った知らせを画面の state に移し、履歴からは消す
 * （戻る・再読み込みでまた出ないように。複製の知らせと同じ考え方）
 */
export function useNavNotice<K extends keyof NavState>(key: K): NavState[K] | undefined {
  const location = useLocation();
  const navigate = useNavigate();
  const navState = location.state as NavState | null;
  const [value] = useState(() => navState?.[key]);
  useEffect(() => {
    if (navState?.[key] === undefined) return;
    void navigate(location.pathname, { replace: true, state: { ...navState, [key]: undefined } satisfies NavState });
  }, [navState, key, location.pathname, navigate]);
  return value;
}
