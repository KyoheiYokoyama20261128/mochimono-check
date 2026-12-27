import type { CSSProperties } from 'react';
import type { StampVehicle } from '../../config/stampVehicles';

/**
 * 選んだスタンプ・図鑑の車両の、大きな絵と名前（design.md 5.15・5.20）。
 * 選び直しても下の並びが動かないよう、高さはいつも同じにする。長い編成は右がはみ出す
 */
export function VehicleCard({ vehicle, note }: { vehicle: StampVehicle; note: string }) {
  return (
    <div className="vehicle-card" style={{ '--stamp-color': vehicle.color } as CSSProperties} aria-live="polite">
      <span className="vehicle-card__stage" aria-hidden="true">
        <img src={`${import.meta.env.BASE_URL}${vehicle.image}`} alt="" draggable={false} />
      </span>
      <p className="vehicle-card__name">
        <span>{vehicle.name}</span>
        {vehicle.reading !== undefined && <span className="vehicle-card__reading">{vehicle.reading}</span>}
      </p>
      <p className="vehicle-card__note">{note}</p>
    </div>
  );
}
