import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { PARADE_TIMING, VEHICLES, type VehicleConfig, type VehicleKind } from '../../config/vehicles';
import { usePrefersReducedMotion } from '../hooks/usePrefersReducedMotion';

const imageUrl = (v: VehicleConfig) => `${import.meta.env.BASE_URL}${v.image}`;

/**
 * 電車パレード（design-advice.md 5.3）。上の段の線路を電車、下の段の道路をバスが右から左へ順に走る。
 * 動きは CSS アニメーションだけ（animation-delay で順番を作る）。タップで名前の吹き出し。
 * 視差効果を減らす設定では止めて、並べて表示する
 */
export function TrainParade() {
  const reduced = usePrefersReducedMotion();
  const [tapped, setTapped] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (timer.current !== null) clearTimeout(timer.current);
  }, []);

  const tap = (id: string) => {
    if (timer.current !== null) clearTimeout(timer.current);
    setTapped(id);
    timer.current = setTimeout(() => setTapped(null), PARADE_TIMING.bubbleMs);
  };
  const tappedName = VEHICLES.find((v) => v.id === tapped)?.name ?? '';

  return (
    <div className={reduced ? 'parade parade--still' : 'parade'}>
      <Lane kind="train" reduced={reduced} tapped={tapped} onTap={tap} />
      <Lane kind="bus" reduced={reduced} tapped={tapped} onTap={tap} />
      <p className="visually-hidden" aria-live="polite">
        {tappedName}
      </p>
      <p className="parade__credit">イラスト：いらすとや</p>
    </div>
  );
}

function Lane({
  kind,
  reduced,
  tapped,
  onTap,
}: {
  kind: VehicleKind;
  reduced: boolean;
  tapped: string | null;
  onTap: (id: string) => void;
}) {
  const vehicles = VEHICLES.filter((v) => v.kind === kind);
  const timing = PARADE_TIMING[kind];
  return (
    <div className={`parade__lane parade__lane--${kind === 'train' ? 'track' : 'road'}`}>
      {vehicles.map((v, i) => {
        const style = {
          '--vehicle-color': v.color,
          animationDelay: reduced ? undefined : `${i * timing.gap}s`,
        } as CSSProperties;
        const showing = tapped === v.id;
        return (
          <button
            key={v.id}
            type="button"
            className={`vehicle vehicle--${kind}${showing ? ' vehicle--paused' : ''}`}
            style={style}
            aria-label={v.name}
            onClick={() => onTap(v.id)}
          >
            {showing && (
              <span className="vehicle__bubble" aria-hidden="true">
                {v.name}
              </span>
            )}
            <img className="vehicle__image" src={imageUrl(v)} alt="" draggable={false} />
          </button>
        );
      })}
    </div>
  );
}
