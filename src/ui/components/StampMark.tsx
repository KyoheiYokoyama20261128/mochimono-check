import type { CSSProperties } from 'react';
import { STAMP_ROTATIONS, stampVehicleById, type StampVehicle } from '../../config/stampVehicles';
import type { LocalDate } from '../../domain/shared/LocalDate';
import { stampVehicleId } from '../../domain/stamps/StampBook';

/** その日のスタンプの車両（design.md 5.15） */
export function stampVehicleOf(day: LocalDate): StampVehicle {
  return stampVehicleById(stampVehicleId(day, STAMP_ROTATIONS));
}

/**
 * スタンプ1つ（丸い枠の中にその日の車両の先頭、下に日付）。
 * 枠の色は車両のラインカラー。画像は飾りなので読み上げは「12月11日 京王線」
 */
export function StampMark({ day, size = 'normal' }: { day: LocalDate; size?: 'normal' | 'small' }) {
  const v = stampVehicleOf(day);
  const style = { '--stamp-color': v.color } as CSSProperties;
  return (
    <span className={`stamp stamp--${size}`} style={style} role="img" aria-label={`${day.month}月${day.day}日 ${v.name}`}>
      <span className="stamp__circle" aria-hidden="true">
        <img className="stamp__image" src={`${import.meta.env.BASE_URL}${v.image}`} alt="" draggable={false} />
      </span>
      <span className="stamp__date" aria-hidden="true">
        {day.month}/{day.day}
      </span>
    </span>
  );
}
