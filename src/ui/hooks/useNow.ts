import { useEffect, useState } from 'react';
import { ADVICE_SWITCH_HOUR } from '../../config/adviceDefaults';
import { useServices } from '../ServiceContext';
import { msUntilNextDayBoundary } from './msUntilNextLocalMidnight';

/** 0時ちょうどだと端末の時計のずれで「まだ昨日」になることがあるので少し遅らせる */
const MIDNIGHT_MARGIN_MS = 1000;

/**
 * 「今日／昨日」の表示とチェックリストの対象日（design.md 5.9）に使う現在時刻。
 * アプリが前面に戻ったとき（visibilitychange / pageshow）と、次の端末ローカルの0時・切り替え時刻（12時）に更新する。
 * 時計を刻み続けはしない（表示はその単位でしか変わらないため）。
 */
export function useNow(): Date {
  const { clock } = useServices();
  const [now, setNow] = useState(() => clock.now());

  // 次の0時・12時に更新（更新されるたびに次を予約し直す）
  useEffect(() => {
    const timer = window.setTimeout(
      () => setNow(clock.now()),
      msUntilNextDayBoundary(now, ADVICE_SWITCH_HOUR) + MIDNIGHT_MARGIN_MS,
    );
    return () => window.clearTimeout(timer);
  }, [clock, now]);

  // ホーム画面からの復帰・タブの切り替えで更新（iOS はバックグラウンド中のタイマーが止まる）
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === 'visible') setNow(clock.now());
    };
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('pageshow', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('pageshow', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [clock]);

  return now;
}
