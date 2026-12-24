import { useEffect, useRef, useState, type AnimationEvent, type CSSProperties } from 'react';
import { hornOf, PARADE_TIMING, pickNextVehicle, runSeconds, VEHICLE_DISPLAY_HEIGHT, VEHICLES, type VehicleConfig } from '../../config/vehicles';
import { usePrefersReducedMotion } from '../hooks/usePrefersReducedMotion';
import { useServices } from '../ServiceContext';

const imageUrl = (v: VehicleConfig) => `${import.meta.env.BASE_URL}${v.image}`;

/**
 * 電車パレード（design-advice.md 5.3）。電車・バスからランダムに選んだ1台が、
 * 線路（バスは道路）の上を左から右へ走る（画像は左右反転して先頭を右に向ける。Q-A36）。走り終えたら次の1台をランダムに選ぶ。
 * 動きは CSS アニメーション（animationend で次へ）。タップで名前の吹き出しと汽笛（Q-A47。効果音がオフなら鳴らない）。
 * 視差効果を減らす設定では、選んだ1台を止めて表示する。
 * ただし端末ごとの設定「視差効果を減らす設定でも電車を走らせる」がオンなら走らせる（Q-A30）。
 * celebrate（対象日が誕生日。5.3b・Q-A46）のときは、車両が「おめでとう」の旗を後ろに引いて走る。
 * 旗はボタンの中に並べるので、走り終えるまで一緒に動き、途中で消えない
 */
export function TrainParade({ celebrate = false }: { celebrate?: boolean }) {
  const { parade, sound } = useServices();
  const prefersReduced = usePrefersReducedMotion();
  // 走らせると決めたときに、全体の「動きを減らす」CSS を電車だけ上書きする印
  const forced = prefersReduced && parade.alwaysRun();
  const reduced = prefersReduced && !forced;
  // pass は何台目か（key にしてアニメーションを最初からやり直す）
  const [run, setRun] = useState(() => ({ vehicle: pickNextVehicle(VEHICLES, null), pass: 0 }));
  const [tapped, setTapped] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (timer.current !== null) clearTimeout(timer.current);
  }, []);

  const tap = () => {
    // iOS は AudioContext をタップの中でしか始められないので、同期的に prime してから鳴らす
    sound.player.prime();
    sound.player.play(hornOf(run.vehicle));
    if (timer.current !== null) clearTimeout(timer.current);
    setTapped(true);
    timer.current = setTimeout(() => setTapped(false), PARADE_TIMING.bubbleMs);
  };
  const next = (e: AnimationEvent<HTMLButtonElement>) => {
    // 中の旗のゆれの終わりも伝わってくる（animationend は親に伝わる）。走り終えたのは車両自身のときだけ
    if (e.target !== e.currentTarget) return;
    if (timer.current !== null) clearTimeout(timer.current);
    setTapped(false);
    setRun((r) => ({ vehicle: pickNextVehicle(VEHICLES, r.vehicle.id), pass: r.pass + 1 }));
  };

  const v = run.vehicle;
  const style = {
    '--vehicle-color': v.color,
    // 長さ・待ちは変数でも渡す（視差効果を減らす設定の !important を電車だけ上書きするため）
    '--run-duration': `${runSeconds(v)}s`,
    // 最初の1台はすぐ、2台目からは少しあけて走らせる
    '--run-delay': run.pass === 0 ? '0.2s' : `${PARADE_TIMING.rest}s`,
  } as CSSProperties;

  return (
    <div className={reduced ? 'parade parade--still' : forced ? 'parade parade--forced' : 'parade'}>
      <div className={`parade__lane parade__lane--${v.kind === 'train' ? 'track' : 'road'}`}>
        <button
          key={run.pass}
          type="button"
          className={`vehicle vehicle--${v.kind}${celebrate ? ' vehicle--celebrate' : ''}${tapped ? ' vehicle--paused' : ''}`}
          style={style}
          aria-label={v.name}
          onClick={tap}
          onAnimationEnd={reduced ? undefined : next}
        >
          {tapped && (
            <span className="vehicle__bubble" aria-hidden="true">
              {v.name}
            </span>
          )}
          {celebrate && (
            <span className="vehicle__flag" aria-hidden="true">
              <span className="vehicle__flag-cloth">おめでとう</span>
            </span>
          )}
          <img className="vehicle__image" src={imageUrl(v)} alt="" draggable={false} style={{ height: VEHICLE_DISPLAY_HEIGHT[v.kind] }} />
        </button>
      </div>
      <p className="visually-hidden" aria-live="polite">
        {tapped ? v.name : ''}
      </p>
      <p className="parade__credit">イラスト：いらすとや</p>
    </div>
  );
}
