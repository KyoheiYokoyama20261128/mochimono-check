import { useMemo, useState, type CSSProperties } from 'react';
import { STAMP_ROTATIONS, STAMP_VEHICLES, stampVehicleById } from '../../config/stampVehicles';
import type { StampBook } from '../../domain/stamps/StampBook';
import { collectVehicles } from '../../domain/stamps/VehicleCollection';
import { collectedText, MEDAL_NAMES } from '../format/stampFormat';
import { stampVehicleOf } from './StampMark';
import { VehicleCard } from './VehicleCard';

const VEHICLE_IDS = STAMP_VEHICLES.map((v) => v.id);

/** 長い名前は、カタカナと漢字の間（スーパービュー／踊り子）で折り返せるようにする */
const breakable = (name: string) => name.replace(/ー(?=[一-龠])/g, 'ー\u200b');

/**
 * 電車図鑑（design.md 5.20）。スタンプでもらった車両を並べ、回数で どう・ぎん・きん のメダルを付ける。
 * まだの車両は影だけにして名前を出さない。最初は、いちばん新しいスタンプの車両を選んでおく
 */
export function VehicleZukan({ book }: { book: StampBook }) {
  const collected = useMemo(() => collectVehicles(book, STAMP_ROTATIONS, VEHICLE_IDS), [book]);
  const latest = book.stamps.at(-1);
  const [picked, setPicked] = useState<string | null>(null);
  const selectedId = picked ?? (latest === undefined ? null : stampVehicleOf(latest.day).id);
  const selected = collected.find((v) => v.vehicleId === selectedId && v.count > 0);
  const owned = collected.filter((v) => v.count > 0).length;

  return (
    <>
      <p className="stamp-book__total">
        {collected.length}しゅるいのうち {owned}しゅるい
      </p>
      {selected !== undefined && (
        <div className="stamp-book__selected">
          <VehicleCard vehicle={stampVehicleById(selected.vehicleId)} note={collectedText(selected)} />
        </div>
      )}
      <p className="zukan__legend">おなじ でんしゃを 3かい もらうと ぎん、5かいで きん</p>
      <ul className="zukan">
        {collected.map(({ vehicleId, count, medal }) => {
          const v = stampVehicleById(vehicleId);
          const image = <img className="stamp__image" src={`${import.meta.env.BASE_URL}${v.image}`} alt="" draggable={false} loading="lazy" />;
          return (
            <li key={vehicleId}>
              {medal === null ? (
                <span className="zukan__cell zukan__cell--unknown" role="img" aria-label="まだ もらっていない でんしゃ">
                  <span className="stamp__circle">{image}</span>
                  <span className="zukan__name" aria-hidden="true">
                    ？
                  </span>
                </span>
              ) : (
                <button
                  type="button"
                  className={`zukan__cell zukan__cell--${medal}`}
                  style={{ '--stamp-color': v.color } as CSSProperties}
                  aria-pressed={vehicleId === selected?.vehicleId}
                  aria-label={`${v.name} ${MEDAL_NAMES[medal]} ${count}かい`}
                  onClick={() => setPicked(vehicleId)}
                >
                  <span className="stamp__circle">{image}</span>
                  <span className="zukan__medal">{MEDAL_NAMES[medal]}</span>
                  <span className="zukan__name">{breakable(v.name)}</span>
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}
