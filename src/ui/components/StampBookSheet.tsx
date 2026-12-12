import { useId, useState } from 'react';
import { STAMPS_PER_CARD, type StampBook } from '../../domain/stamps/StampBook';
import { Modal } from './Modal';
import { StampMark } from './StampMark';

interface Props {
  open: boolean;
  onClose: () => void;
  /** 読み込む前は null */
  book: StampBook | null;
}

/**
 * スタンプ帳の台紙（design.md 5.15）。下から出るシート。いちばん新しい台紙から見せ、［まえ］［つぎ］でめくる。
 * 10マスのうち、押した日はその日の車両と日付、まだのマスは点線の丸と番号
 */
export function StampBookSheet({ open, onClose, book }: Props) {
  const titleId = useId();
  return (
    <Modal open={open} onClose={onClose} variant="sheet" labelledBy={titleId}>
      {open && <StampCards titleId={titleId} book={book} onClose={onClose} />}
    </Modal>
  );
}

function StampCards({ titleId, book, onClose }: { titleId: string; book: StampBook | null; onClose: () => void }) {
  const cards = book?.cards() ?? [[]];
  // 開いたときはいちばん新しい台紙
  const [index, setIndex] = useState(cards.length - 1);
  const current = Math.min(index, cards.length - 1);
  const card = cards[current] ?? [];
  const first = current * STAMPS_PER_CARD;

  return (
    <div className="stamp-book">
      <h2 id={titleId} className="modal__title">
        スタンプ帳
      </h2>
      <p className="stamp-book__total">{book === null ? 'よみこみ中…' : `ぜんぶで ${book.count}こ`}</p>
      <ol className="stamp-book__card" aria-label={`${current + 1}まいめ の台紙`}>
        {Array.from({ length: STAMPS_PER_CARD }, (_, i) => {
          const stamp = card[i];
          return (
            <li key={i} className="stamp-book__cell">
              {stamp ? (
                <StampMark day={stamp.day} />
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
      <button type="button" className="button button--primary button--block" onClick={onClose}>
        閉じる
      </button>
    </div>
  );
}
