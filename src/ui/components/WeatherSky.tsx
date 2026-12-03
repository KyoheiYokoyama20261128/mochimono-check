import type { CSSProperties, ReactNode } from 'react';
import { skyViewLabel, skyViewOf, windLevelLabel, type SkyScene, type SkySceneInput, type WindLevel } from '../../domain/weather/skyScene';
import { weatherLabel, type WeatherKind } from '../../domain/weather/weatherCode';
import { usePrefersReducedMotion } from '../hooks/usePrefersReducedMotion';
import { useServices } from '../ServiceContext';

/** 風の強さごとの動き（秒・度・px）。雲の流れ・雨の斜め・吹き流しの角度とはためき・風の筋 */
const WIND_MOTION: Record<WindLevel, { cloud: number; tilt: number; drift: number; sock: number; flutter: number; gusts: number; gust: number }> = {
  calm: { cloud: 70, tilt: 0, drift: 0, sock: -75, flutter: 3, gusts: 0, gust: 0 },
  light: { cloud: 40, tilt: 8, drift: -12, sock: -40, flutter: 1.2, gusts: 1, gust: 4 },
  moderate: { cloud: 20, tilt: 18, drift: -28, sock: -15, flutter: 0.6, gusts: 2, gust: 2.4 },
  strong: { cloud: 9, tilt: 30, drift: -56, sock: -3, flutter: 0.28, gusts: 3, gust: 1.3 },
};

const CLOUDS: Record<WeatherKind, number> = { clear: 1, cloudy: 3, fog: 0, drizzle: 2, rain: 3, snow: 3, thunder: 3 };
const CLOUD_TOP = [6, 26, 14, 34];
const CLOUD_SCALE = [1, 0.8, 1.2, 0.9];

/** 0〜1 に散らばる決まった並び（毎回同じ絵になるように乱数は使わない） */
const spread = (i: number) => (i * 0.618034) % 1;

type Vars = CSSProperties & Record<`--${string}`, string>;

/**
 * 空模様（design-advice.md 5.3a、Q-A32）。天気予報に合わせた空と、風の強さ（吹き流し・雲の速さ・雨の斜め・風の筋）を
 * CSS で描いて動かす。weather が null のときは空の色だけの帯で場所を取っておく（アドバイスを作っている間）。
 * ground（電車パレード）を渡すと、空の下の地面に置き、空の中を電車が走る1枚の景色にする（Q-A34）。
 * ground は天気が届く前後で同じ位置（最初の子）に置き、作り直されない（走っている電車が最初からにならない）ようにする。
 * 視差効果を減らす設定では止めて表示する。ただし端末ごとの設定「視差効果を減らす設定でも空を動かす」がオンなら動かす
 */
export function WeatherSky({ weather, ground }: { weather: SkySceneInput | null; ground?: ReactNode }) {
  const { sky } = useServices();
  const prefersReduced = usePrefersReducedMotion();
  const withGround = ground !== undefined && ground !== null;
  const groundSlot = withGround ? (
    <div key="ground" className="sky__ground">
      {ground}
    </div>
  ) : null;
  if (weather === null) {
    return (
      <div className={`sky sky--placeholder${withGround ? ' sky--with-ground' : ''}`}>
        {groundSlot}
      </div>
    );
  }

  const view = skyViewOf(weather);
  // 風・ラベルは左右で共通（1日の最大風速）
  const wind = view.split ? view.morning : view.scene;
  const forced = prefersReduced && sky.alwaysMove();
  const still = prefersReduced && !forced;
  const m = WIND_MOTION[wind.wind];
  const rootVars: Vars = {
    '--tilt': `${m.tilt}deg`,
    '--drift': `${m.drift}px`,
    '--sock-angle': `${m.sock}deg`,
  };
  const kindClass = view.split ? `sky--split sky--${view.morning.kind}-${view.evening.kind}` : `sky--${view.scene.kind}`;
  const weatherText = view.split
    ? `${weatherLabel(view.morning.kind)}→${weatherLabel(view.evening.kind)}`
    : weatherLabel(view.scene.kind);

  return (
    <div
      className={`sky ${kindClass} sky--wind-${wind.wind}${withGround ? ' sky--with-ground' : ''}${still ? ' sky--still' : forced ? ' sky--forced' : ''}`}
      style={rootVars}
    >
      {groundSlot}
      {/* 読み上げ名は空の部分にだけ付ける（電車のボタンを role="img" の中に隠さないため） */}
      <span className="sky__scene" role="img" aria-label={skyViewLabel(view)} />
      {view.split ? (
        <>
          {/* 左が朝・右が夕方（晴れのち雨など。Q-A35）。境目はなだらかにつなぐ */}
          <div className={`sky__half sky__half--morning sky--${view.morning.kind}`}>
            <SkyLayer scene={view.morning} cloudSeconds={m.cloud} />
          </div>
          <div className={`sky__half sky__half--evening sky--${view.evening.kind}`}>
            <SkyLayer scene={view.evening} cloudSeconds={m.cloud} />
          </div>
          <span className="sky__when sky__when--morning" aria-hidden="true">
            朝
          </span>
          <span className="sky__when sky__when--evening" aria-hidden="true">
            夕方
          </span>
        </>
      ) : (
        <SkyLayer scene={view.scene} cloudSeconds={m.cloud} />
      )}
      <Gusts count={m.gusts} seconds={m.gust} />
      <span className="sky__pole">
        <span className="sky__sock" style={{ '--d': `${m.flutter}s` } as Vars} />
      </span>
      <span className="sky__label" aria-hidden="true">
        {weatherText}・風 {wind.windSpeed}m/s {windLevelLabel(wind.wind)}
      </span>
    </div>
  );
}

/** 1つの空の中身（太陽・もや・雲・雨や雪・稲光） */
function SkyLayer({ scene, cloudSeconds }: { scene: SkyScene; cloudSeconds: number }) {
  return (
    <>
      {scene.kind === 'clear' && <span className="sky__sun" />}
      {scene.kind === 'fog' && <Haze />}
      <Clouds kind={scene.kind} seconds={cloudSeconds} />
      <Falling scene={scene} />
      {scene.kind === 'thunder' && (
        <>
          <span className="sky__flash" />
          <span className="sky__bolt" />
        </>
      )}
    </>
  );
}

function Clouds({ kind, seconds }: { kind: WeatherKind; seconds: number }) {
  const n = CLOUDS[kind];
  return Array.from({ length: n }, (_, i) => {
    const at = n === 1 ? 0.35 : (i + 0.3) / n;
    const style: Vars = {
      top: `${CLOUD_TOP[i % CLOUD_TOP.length]}px`,
      '--scale': String(CLOUD_SCALE[i % CLOUD_SCALE.length]),
      '--d': `${seconds}s`,
      '--delay': `${-at * seconds}s`,
      // 止めるときの位置（流れの途中の同じ所）
      '--at': String(at),
    };
    return <span key={i} className="sky__cloud" style={style} />;
  });
}

function Haze() {
  return [0, 1, 2].map((i) => (
    <span key={i} className="sky__haze" style={{ top: `${18 + i * 22}px`, '--d': `${24 + i * 8}s`, '--delay': `${-i * 7}s` } as Vars} />
  ));
}

function Falling({ scene }: { scene: SkyScene }) {
  if (scene.precipitation === 'none') return null;
  const snow = scene.kind === 'snow';
  const heavy = scene.precipitation === 'heavy';
  const count = snow ? (heavy ? 28 : 14) : scene.kind === 'drizzle' ? 12 : heavy ? 34 : 18;
  const seconds = snow ? (scene.wind === 'strong' ? 2.6 : 4.2) : scene.kind === 'drizzle' ? 1.1 : heavy ? 0.55 : 0.75;
  return Array.from({ length: count }, (_, i) => {
    const style: Vars = {
      left: `${(i * 37 + 11) % 100}%`,
      // 雨つぶは同じ速さにする（速さが違うと、ときどき揃って一列に見える）。雪だけ少しばらつかせる
      '--d': `${snow ? seconds * (0.85 + spread(i + 3) * 0.3) : seconds}s`,
      '--delay': `${-spread(i) * seconds}s`,
      // 止めるときの高さ
      '--y': `${Math.round(spread(i + 7) * 80)}px`,
    };
    return <span key={i} className={snow ? 'sky__flake' : 'sky__drop'} style={style} />;
  });
}

function Gusts({ count, seconds }: { count: number; seconds: number }) {
  return Array.from({ length: count }, (_, i) => (
    <span
      key={i}
      className="sky__gust"
      style={{ top: `${22 + i * 20}px`, '--d': `${seconds * (1 + i * 0.25)}s`, '--delay': `${-i * seconds * 0.45}s` } as Vars}
    />
  ));
}
