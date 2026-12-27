import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { hornOf, VEHICLE_DISPLAY_HEIGHT } from '../../config/vehicles';
import type { PrepTimer } from '../../domain/timer/PrepTimer';
import { prepTimerText, stopName } from '../format/prepTimer';
import { checklistTargetDay } from '../format/weekdays';
import { useServices } from '../ServiceContext';
import { stampVehicleOf } from './StampMark';

interface Props {
  timer: PrepTimer;
  /** 対象日に準備OKになった時刻（準備OKでなければ null） */
  readyAt: Date | null;
  /** やめる・とじる・自動で消える */
  onClose: () => void;
}

/**
 * したくタイマーの帯（design.md 5.19）。画面の下に固定し、その日のスタンプの車両が左から右の駅（バスはバス停）へ進む。
 * 位置は始めた時刻から計算して1秒ごとに描き直す（画面を閉じても・再読み込みしても続く）
 */
export function PrepTimerBar({ timer, readyAt, onClose }: Props) {
  const { clock, sound } = useServices();
  const [now, setNow] = useState(() => clock.now());
  useEffect(() => {
    const interval = setInterval(() => setNow(clock.now()), 1000);
    return () => clearInterval(interval);
  }, [clock]);

  const expired = timer.isExpired(now);
  useEffect(() => {
    if (expired) onClose();
  }, [expired, onClose]);

  const vehicle = stampVehicleOf(checklistTargetDay(timer.startedAt).date);
  const state = timer.state(now, readyAt);
  // 走っていて着いたときだけ汽笛（着いたあとで開き直したときは鳴らさない）
  const previous = useRef(state);
  useEffect(() => {
    if (previous.current === 'running' && state === 'arrived') sound.player.play(hornOf(vehicle));
    previous.current = state;
  }, [state, sound, vehicle]);

  const finished = state === 'inTime' || state === 'done';
  // 準備OKになったら駅まで進める
  const progress = finished ? 1 : timer.progress(now);

  return (
    <section className={`prep-timer prep-timer--${finished ? 'finished' : state}`} aria-label="したくタイマー">
      <div className="prep-timer__inner">
        <div className="prep-timer__head">
          {/* 残りの分は変わるたびに読み上げない（着いた・できたときだけ） */}
          <p className="prep-timer__text" aria-live={state === 'running' ? 'off' : 'polite'}>
            {prepTimerText(state, timer.remainingMinutes(now), vehicle.kind)}
          </p>
          <button type="button" className="button button--secondary prep-timer__close" onClick={onClose}>
            {finished ? 'とじる' : 'やめる'}
          </button>
        </div>
        <div
          className={`parade__lane parade__lane--${vehicle.kind === 'train' ? 'track' : 'road'} prep-timer__lane`}
          style={{ '--progress': progress } as CSSProperties}
          aria-hidden="true"
        >
          <span className={`prep-timer__vehicle prep-timer__vehicle--${vehicle.kind}`}>
            <img
              className="vehicle__image"
              src={`${import.meta.env.BASE_URL}${vehicle.image}`}
              alt=""
              draggable={false}
              style={{ height: VEHICLE_DISPLAY_HEIGHT[vehicle.kind] }}
            />
          </span>
          <span className="prep-timer__stop">
            <span className="prep-timer__sign">{stopName(vehicle.kind)}</span>
          </span>
        </div>
      </div>
    </section>
  );
}
