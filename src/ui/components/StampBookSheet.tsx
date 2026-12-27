import { useId, useState } from 'react';
import type { LocalDate } from '../../domain/shared/LocalDate';
import { STAMPS_PER_CARD, type StampBook } from '../../domain/stamps/StampBook';
import { Modal } from './Modal';
import { StampMark, stampVehicleOf } from './StampMark';
import { VehicleCard } from './VehicleCard';
import { VehicleZukan } from './VehicleZukan';

interface Props {
  open: boolean;
  onClose: () => void;
  /** 読み込む前は null */
  book: StampBook | null;
}

type View = 'stamps' | 'zukan';
const VIEWS: readonly { value: View; label: string }[] = [
  { value: 'stamps', label: 'スタンプ' },
  { value: 'zukan', label: 'でんしゃずかん' },
];

/** スタンプ帳のシート。台紙（design.md 5.15）と電車図鑑（5.20）を上のボタンで切り替える */
export function StampBookSheet({ open, onClose, book }: Props) {
  const titleId = useId();
  return (
    <Modal open={open} onClose={onClose} variant="sheet" labelledBy={titleId}>
      {open && <StampBookContent titleId={titleId} book={book} onClose={onClose} />}
    </Modal>
  );
}

function StampBookContent({ titleId, book, onClose }: { titleId: string; book: StampBook | null; onClose: () => void }) {
  const [view, setView] = useState<View>('stamps');
  return (
    <div className="stamp-book">
      <h2 id={titleId} className="modal__title">
        スタンプ帳
      </h2>
      <div className="stamp-book__views">
        {VIEWS.map((v) => (
          <button
            key={v.value}
            type="button"
            className={`stamp-book__view${view === v.value ? ' stamp-book__view--active' : ''}`}
            aria-pressed={view === v.value}
            onClick={() => setView(v.value)}
          >
            {v.label}
          </button>
        ))}
      </div>
      {book === null ? (
        <p className="stamp-book__total">よみこみ中…</p>
      ) : view === 'stamps' ? (
        <StampCards book={book} />
      ) : (
        <VehicleZukan book={book} />
      )}
      <div className="stamp-book__footer">
        <button type="button" className="button button--primary button--block" onClick={onClose}>
          閉じる
        </button>
      </div>
    </div>
  );
}

/**
 * 台紙。いちばん新しい台紙から見せ、［まえ］［つぎ］でめくる。
 * 10マスのうち、押した日はその日の車両と日付、まだのマスは点線の丸と番号。
 * 押した日をタップすると、上に車両の絵と名前を出す（最初は、その台紙のいちばん新しいスタンプ）
 */
function StampCards({ book }: { book: StampBook }) {
  const cards = book.cards();
  // 開いたときはいちばん新しい台紙
  const [index, setIndex] = useState(cards.length - 1);
  const [picked, setPicked] = useState<LocalDate | null>(null);
  const current = Math.min(index, cards.length - 1);
  const card = cards[current] ?? [];
  const first = current * STAMPS_PER_CARD;
  const selected = card.find((s) => picked !== null && s.day.equals(picked)) ?? card.at(-1);

  return (
    <>
      <p className="stamp-book__total">ぜんぶで {book.count}こ</p>
      {selected !== undefined && (
        <div className="stamp-book__selected">
          <VehicleCard vehicle={stampVehicleOf(selected.day)} note={`${selected.day.month}月${selected.day.day}日の スタンプ`} />
        </div>
      )}
      <ol className="stamp-book__card" aria-label={`${current + 1}まいめ の台紙`}>
        {Array.from({ length: STAMPS_PER_CARD }, (_, i) => {
          const stamp = card[i];
          return (
            <li key={i} className="stamp-book__cell">
              {stamp ? (
                <button type="button" className="stamp-book__stamp" aria-pressed={stamp === selected} onClick={() => setPicked(stamp.day)}>
                  <StampMark day={stamp.day} />
                </button>
              ) : (
                <span className="stamp stamp--empty" aria-label={`${first + i + 1}こめ まだ`}>
                  <span className="stamp__circle">{first + i + 1}</span>
                </span>
              )}
            </li>
          );
        })}
      </ol>
      {cards.length > 1 && (
        <div className="stamp-book__nav">
          <button type="button" className="button button--secondary" onClick={() => setIndex(current - 1)} disabled={current === 0}>
            ‹ まえ
          </button>
          <span className="stamp-book__page">
            {current + 1} / {cards.length}まいめ
          </span>
          <button
            type="button"
            className="button button--secondary"
            onClick={() => setIndex(current + 1)}
            disabled={current === cards.length - 1}
          >
            つぎ ›
          </button>
        </div>
      )}
    </>
  );
}
