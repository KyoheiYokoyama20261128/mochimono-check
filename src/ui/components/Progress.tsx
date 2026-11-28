/** 「3 / 7」と進捗バー */
export function Progress({ checked, total }: { checked: number; total: number }) {
  return (
    <div className="progress">
      <p className="progress__count" aria-label={`${total}個中${checked}個チェック済み`}>
        <span className="progress__checked">{checked}</span>
        <span className="progress__total"> / {total}</span>
      </p>
      <div className="progress__bar" aria-hidden="true">
        <div className="progress__fill" style={{ width: total === 0 ? 0 : `${(checked / total) * 100}%` }} />
      </div>
    </div>
  );
}
