import { useId, type ReactNode } from 'react';
import type { AdviceChecklistRef } from '../../application/advice/AdviceService';
import type { SeasonalDecoration } from '../../domain/weather/seasonalScene';
import { adviceHeading } from '../format/adviceFormat';
import { useAdvice } from '../hooks/useAdvice';
import { AdvicePanel, type AddItemFromInfo } from './AdvicePanel';
import { Modal } from './Modal';
import { WeatherSky } from './WeatherSky';

interface Props {
  open: boolean;
  onClose: () => void;
  checklist: AdviceChecklistRef;
  /** シートの上部に出すもの（電車パレード。空模様を出すときは空の中の地面に置く） */
  header?: ReactNode;
  /** アドバイスの上に空模様を出すか（端末ごとの設定。design-advice.md 5.3a） */
  showSky?: boolean;
  /** 空に重ねる季節の飾り（チェック画面の対象日で決める。5.3b） */
  season?: SeasonalDecoration | null;
  /** 対象日が誕生日のときの一行（birthdayMessage。5.3b）。空模様・パレードを出さない設定でも出す */
  birthday?: string | null;
  /** スタンプが10個目・20個目…の日の一行（「スタンプ 10こ たまったよ！」。design.md 5.15） */
  stampMilestone?: string | null;
  /** 「スタンプ 12こ」とその日のスタンプ（design.md 5.15）。押すと台紙を開く */
  stamps?: ReactNode;
  /** 明日の情報の「持ち物に追加」（design.md 5.10）。追加シートを開く（ここでは保存しない） */
  onAddItem?: AddItemFromInfo;
}

/**
 * 準備OKになったときに開くシート（design-advice.md 5.2）。<dialog> の下から出るシート。
 * チェック画面には領域を足さないので、持ち物の行は動かない
 */
export function AdviceSheet({ open, onClose, checklist, header, showSky = false, season = null, birthday = null, stampMilestone = null, stamps, onAddItem }: Props) {
  const titleId = useId();
  const { state, retry } = useAdvice(checklist, open);
  // 結果が届いたらその対象日（開いている間に12時をまたいでも、表示中のアドバイスの日付に合わせる）。
  // 対象日はお休みの日を飛ばすとリストごとに変わる（Q-A38）ので、届くまでは日付を出さない
  const heading =
    state.status === 'done' && state.result.status !== 'disabled'
      ? adviceHeading(state.result.date, state.result.dayLabel)
      : 'アドバイス';
  const dayOff = state.status === 'done' && state.result.status === 'ready' && state.result.advice.basis.isDayOff;
  // 空模様はアドバイスの元になった天気で描く。作っている間は場所だけ取り、天気が無ければ出さない。
  // 電車パレード（header）があれば空の中を走らせる（Q-A34）。空を出さないときはこれまでどおりパレードだけ
  const skyWeather = !showSky
    ? undefined
    : state.status === 'loading'
      ? null
      : state.status === 'done' && state.result.status === 'ready'
        ? state.result.advice.basis.weather
        : undefined;

  return (
    <Modal open={open} onClose={onClose} variant="sheet" labelledBy={titleId}>
      <div className="advice-sheet">
        <div className="advice-sheet__grip" aria-hidden="true" />
        <button type="button" className="advice-sheet__close" aria-label="閉じる" onClick={onClose}>
          ×
        </button>
        {skyWeather === undefined ? (
          header
        ) : (
          <WeatherSky weather={skyWeather} ground={header} season={season} balloons={birthday !== null || stampMilestone !== null} />
        )}
        {birthday !== null && (
          <p className="advice-sheet__birthday">
            <span aria-hidden="true">🎂 </span>
            {birthday}
          </p>
        )}
        {stampMilestone !== null && (
          <p className="advice-sheet__birthday advice-sheet__milestone">
            <span aria-hidden="true">🎉 </span>
            {stampMilestone}
          </p>
        )}
        {stamps}
        <h2 id={titleId} className="advice-sheet__title">
          {heading}
          {dayOff && <span className="advice-sheet__badge">お休みの日</span>}
        </h2>
        <AdvicePanel state={state} onRetry={retry} onAddItem={onAddItem} />
        <button type="button" className="button button--primary button--block advice-sheet__done" onClick={onClose}>
          閉じる
        </button>
      </div>
    </Modal>
  );
}
