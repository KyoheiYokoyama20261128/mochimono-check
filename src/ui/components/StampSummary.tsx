import type { LocalDate } from '../../domain/shared/LocalDate';
import type { StampBook } from '../../domain/stamps/StampBook';
import { StampMark } from './StampMark';

/**
 * 準備OKのシートに出す「スタンプ 12こ」とその日のスタンプ（design.md 5.15）。押すと台紙を開く。
 * まだ読めていない・その日のスタンプが無い（押すのに失敗した）ときも、数だけ出す
 */
export function StampSummary({ book, day, onOpen }: { book: StampBook | null; day: LocalDate; onOpen: () => void }) {
  if (book === null) return null;
  const has = book.has(day);
  return (
    <button type="button" className="stamp-summary" onClick={onOpen} aria-label={`スタンプ ${book.count}こ。台紙を見る`}>
      {has && <StampMark day={day} size="small" />}
      <span className="stamp-summary__text">
        <span className="stamp-summary__count">スタンプ {book.count}こ</span>
        <span className="stamp-summary__link">台紙を見る ›</span>
      </span>
    </button>
  );
}
