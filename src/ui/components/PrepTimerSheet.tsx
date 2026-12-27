import { useId } from 'react';
import { PREP_TIMER_MINUTES, type PrepTimerMinutes } from '../../domain/timer/PrepTimer';
import { minutesText } from '../format/prepTimer';
import { Modal } from './Modal';

interface Props {
  open: boolean;
  onClose: () => void;
  /** 前に選んだ時間（印を付ける。まだ無ければ null） */
  lastMinutes: PrepTimerMinutes | null;
  onStart: (minutes: PrepTimerMinutes) => void;
}

/** したくタイマーの時間を選ぶシート（design.md 5.19・Q36）。選ぶとすぐ始まる */
export function PrepTimerSheet({ open, onClose, lastMinutes, onStart }: Props) {
  const titleId = useId();
  return (
    <Modal open={open} onClose={onClose} variant="sheet" labelledBy={titleId}>
      <div className="prep-timer-sheet">
        <h2 id={titleId} className="modal__title">
          なんぷんで じゅんびする？
        </h2>
        <p className="card__text">でんしゃや バスが つくまでに、ぜんぶ じゅんびしよう。</p>
        <div className="prep-timer-sheet__choices">
          {PREP_TIMER_MINUTES.map((minutes) => (
            <button key={minutes} type="button" className="button button--primary prep-timer-sheet__choice" onClick={() => onStart(minutes)}>
              <span>{minutesText(minutes)}</span>
              {minutes === lastMinutes && <span className="prep-timer-sheet__last">まえと おなじ</span>}
            </button>
          ))}
        </div>
        <button type="button" className="button button--secondary button--block" onClick={onClose}>
          とじる
        </button>
      </div>
    </Modal>
  );
}
