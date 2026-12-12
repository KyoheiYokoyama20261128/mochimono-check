import type { CSSProperties, ReactNode } from 'react';
import { skyViewLabel, skyViewOf, windLevelLabel, type SkyScene, type SkySceneInput, type WindLevel } from '../../domain/weather/skyScene';
import { seasonalDecorationLabel, type SeasonalDecoration } from '../../domain/weather/seasonalScene';
import { KOINOBORI_IMAGES, SEASONAL_IMAGES, seasonalImageUrl } from '../../config/seasonalImages';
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
 * 視差効果を減らす設定では止めて表示する。ただし端末ごとの設定「視差効果を減らす設定でも空を動かす」がオンなら動かす。
 * season（季節の飾り）・balloons（誕生日の風船）は空の中に重ねて描く（5.3b・Q-A46）。天気が届くまでは描かない。
 * 季節の飾りはいらすとやの絵なので、電車パレードが無い（出典の表記が無い）ときは空に「イラスト：いらすとや」を出す
 */
export function WeatherSky({
  weather,
  ground,
  season = null,
  balloons = false,
}: {
  weather: SkySceneInput | null;
  ground?: ReactNode;
  season?: SeasonalDecoration | null;
  balloons?: boolean;
}) {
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
    // こいのぼりは吹き流しの角度の 0.6 倍（そのままだと垂れた鯉どうしが重なる）
    '--koi-angle': `${m.sock * 0.6}deg`,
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
      <span className="sky__scene" role="img" aria-label={sceneLabel(skyViewLabel(view), season, balloons)} />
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
      {season !== null && <SeasonLayer season={season} />}
      {balloons && <Balloons />}
      <span className={season === 'koinobori' ? 'sky__pole sky__pole--koi' : 'sky__pole'}>
        {season === 'koinobori' ? (
          // こいのぼり（4/20〜5/5）は吹き流しの代わり。吹き流し・鯉は風の強さの角度で泳ぐ（頭がポール側）
          <>
            <DecoImage name={KOINOBORI_IMAGES.pole} className="sky__koi-pole" />
            {KOINOBORI_IMAGES.parts.map((part, i) => (
              <DecoImage key={part} name={`koi-${part}`} className={`sky__koi sky__koi--${part}`} style={{ '--d': `${m.flutter * (1 + i * 0.15)}s` }} />
            ))}
          </>
        ) : (
          <span className="sky__sock" style={{ '--d': `${m.flutter}s` } as Vars} />
        )}
      </span>
      {season !== null && !withGround && <span className="sky__credit">イラスト：いらすとや</span>}
      <span className="sky__label" aria-hidden="true">
        {weatherText}・風 {wind.windSpeed}m/s {windLevelLabel(wind.wind)}
      </span>
    </div>
  );
}

function sceneLabel(label: string, season: SeasonalDecoration | null, balloons: boolean): string {
  const parts = [label];
  if (season !== null) parts.push(`季節の飾り：${seasonalDecorationLabel(season)}`);
  if (balloons) parts.push('お誕生日の風船');
  return parts.join('、');
}

/** 飾りの絵。読み上げは空の読み上げ名（「季節の飾り：…」）でまとめて出すので、絵そのものは読ませない */
function DecoImage({ name, className, style }: { name: string; className: string; style?: Vars }) {
  return <img className={className} src={seasonalImageUrl(name)} alt="" aria-hidden="true" draggable={false} style={style} />;
}

/**
 * 花火を開く場所（左からの % と、上からの %。電車がある空でも無い空でも同じ割合。Q-A51）。
 * 左上の天気の文字・右上の出典・吹き流しを避け、続けて開くものどうしは離す
 */
const BURST_SPOTS = [
  { x: 2, y: 22 },
  { x: 54, y: 0 },
  { x: 22, y: 24 },
  { x: 62, y: 26 },
  { x: 50, y: 34 },
];

/**
 * 季節の飾り（5.3b・Q-A48）。いらすとやの絵を CSS で動かす。動きは --d（長さ）・--delay（ずらし）で渡し、
 * 視差効果を減らす設定で止めるときは、--x・--y の位置に止めて描く
 */
function SeasonLayer({ season }: { season: SeasonalDecoration }) {
  const { ground, swaying, hanging, falling, bursting } = SEASONAL_IMAGES[season];
  return (
    <>
      {falling !== undefined &&
        Array.from({ length: falling.count }, (_, i) => (
          <DecoImage
            key={`f${i}`}
            name={falling.images[i % falling.images.length]!}
            className="sky__petal"
            style={{
              left: `${(i * 29 + 7) % 100}%`,
              '--d': `${falling.seconds * (0.8 + spread(i + 2) * 0.4)}s`,
              '--delay': `${-spread(i) * falling.seconds}s`,
              '--y': `${Math.round(spread(i + 5) * 70)}px`,
              '--turn': `${Math.round(spread(i + 1) * 360)}deg`,
              ...(falling.size === undefined ? {} : { height: `${falling.size}px` }),
            }}
          />
        ))}
      {swaying !== undefined && <DecoImage name={swaying} className="sky__kite" style={{ '--d': '3.2s' }} />}
      {hanging !== undefined && <DecoImage name={hanging} className="sky__hanging" style={{ '--d': '2.6s' }} />}
      {bursting !== undefined &&
        bursting.images.map((name, i) => (
          <DecoImage
            key={`b${i}`}
            name={name}
            className="sky__burst"
            style={{
              left: `${BURST_SPOTS[i % BURST_SPOTS.length]!.x}%`,
              '--y': `${BURST_SPOTS[i % BURST_SPOTS.length]!.y}%`,
              '--d': `${bursting.seconds * bursting.images.length * 0.5}s`,
              '--delay': `${-i * bursting.seconds * 0.5}s`,
            }}
          />
        ))}
      {season === 'tanabata' &&
        Array.from({ length: 7 }, (_, i) => (
          <span
            key={`s${i}`}
            className="sky__star"
            style={{ left: `${8 + i * 13}%`, top: `${6 + Math.round(spread(i + 4) * 34)}px`, '--d': `${1.6 + spread(i) * 1.4}s`, '--delay': `${-spread(i + 9) * 2}s` } as Vars}
          >
            ✦
          </span>
        ))}
      {ground !== undefined && <DecoImage name={ground} className="sky__ground-deco" />}
    </>
  );
}

/** 誕生日の風船（5.3b）。下から上へ、ゆれながら上っていく */
function Balloons() {
  return [0, 1, 2, 3].map((i) => (
    <span
      key={i}
      className={`sky__balloon sky__balloon--${i}`}
      style={{ left: `${14 + i * 21}%`, '--d': `${7 + spread(i) * 3}s`, '--delay': `${-i * 2.1}s`, '--y': `${20 + Math.round(spread(i + 3) * 40)}px` } as Vars}
    >
      🎈
    </span>
  ));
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
