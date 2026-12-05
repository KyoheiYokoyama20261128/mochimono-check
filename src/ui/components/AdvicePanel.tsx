import { Link } from 'react-router';
import type { AdviceResult } from '../../application/advice/AdviceService';
import type { AdviceEntry } from '../../domain/advice/AdviceContext';
import type { AdviceBasisEntry, AdviceBasisNotice } from '../../domain/advice/Advice';
import { dayLabelText, type DayLabel } from '../../domain/advice/targetDate';
import type { LocalDate } from '../../domain/shared/LocalDate';
import { infoLine, weatherSummary } from '../format/adviceFormat';
import { AdviceProgressView } from './AdviceProgressView';
import { ResetIcon } from './icons';
import { errorMessage } from '../format/errorMessage';
import type { AdviceState } from '../hooks/useAdvice';
import { FORWARD } from '../navigation';

/** 最初に出す情報の件数（残りは「ほか n 件」） */
const FIRST_ENTRIES = 5;

/** 情報の1項目（明日の情報・今月のお知らせ） */
type InfoLike = { heading: string; content: string; sourceTitle: string };

/**
 * 「明日の情報」の1項目から持ち物を足す（design.md 5.10）。date はその情報の日付（アドバイスの対象日）。
 * 追加シートを開くだけで、ここでは保存しない
 */
export type AddItemFromInfo = (entry: { heading: string; content: string }, date: LocalDate) => void;

/** 天気の出典（CC BY 4.0。必ず出す） */
export function WeatherAttribution() {
  return (
    <p className="advice__credit">
      天気データ：
      <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">
        Open-Meteo
      </a>
      （気象庁のデータをもとに作成）
    </p>
  );
}

function InfoItem({ e, onAdd }: { e: InfoLike; onAdd?: ((e: InfoLike) => void) | undefined }) {
  const text = infoLine(e);
  if (onAdd === undefined) {
    return (
      <li className="advice-info__item">
        <span className="advice-info__text">{text}</span>
        <span className="advice-info__source">{e.sourceTitle}</span>
      </li>
    );
  }
  return (
    <li className="advice-info__item advice-info__item--addable">
      <span className="advice-info__body">
        <span className="advice-info__text">{text}</span>
        <span className="advice-info__source">{e.sourceTitle}</span>
      </span>
      <button
        type="button"
        className="button button--secondary advice-info__add"
        aria-label={`「${text}」を持ち物に追加`}
        onClick={() => onAdd(e)}
      >
        持ち物に追加
      </button>
    </li>
  );
}

/** 情報の一覧。最初の5件と、残りはたたむ（見落とし防止のため隠しきらない） */
function InfoList({
  entries,
  moreLabel,
  onAdd,
}: {
  entries: readonly InfoLike[];
  moreLabel: (n: number) => string;
  onAdd?: ((e: InfoLike) => void) | undefined;
}) {
  const first = entries.slice(0, FIRST_ENTRIES);
  const rest = entries.slice(FIRST_ENTRIES);
  return (
    <>
      <ul className="advice-info__list">
        {first.map((e, i) => (
          <InfoItem key={i} e={e} onAdd={onAdd} />
        ))}
      </ul>
      {rest.length > 0 && (
        <details className="advice-info__more">
          <summary>{moreLabel(rest.length)}</summary>
          <ul className="advice-info__list">
            {rest.map((e, i) => (
              <InfoItem key={i} e={e} onAdd={onAdd} />
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

function DayInfo({
  dayLabel,
  date,
  entries,
  onAddItem,
}: {
  dayLabel: DayLabel;
  date: LocalDate;
  entries: readonly (AdviceBasisEntry | AdviceEntry)[];
  onAddItem?: AddItemFromInfo | undefined;
}) {
  if (entries.length === 0) return null;
  const related = entries.filter((e) => !('related' in e) || e.related);
  const others = entries.filter((e) => 'related' in e && !e.related);
  // 日付のある項目（対象日の情報）だけに「持ち物に追加」を付ける（design.md 5.10）
  const onAdd =
    onAddItem === undefined ? undefined : (e: InfoLike) => onAddItem({ heading: e.heading, content: e.content }, date);
  return (
    <section className="advice-info" aria-label={`${dayLabelText(dayLabel)}の情報`}>
      <h3 className="advice-info__title">{dayLabelText(dayLabel)}の情報</h3>
      <InfoList entries={related} moreLabel={(n) => `ほか ${n} 件`} onAdd={onAdd} />
      {others.length > 0 && (
        <details className="advice-info__more">
          <summary>ほかの情報 {others.length}件</summary>
          <InfoList entries={others} moreLabel={(n) => `ほか ${n} 件`} onAdd={onAdd} />
        </details>
      )}
    </section>
  );
}

function Notices({ notices }: { notices: readonly AdviceBasisNotice[] }) {
  if (notices.length === 0) return null;
  return (
    <section className="advice-info" aria-label="今月のお知らせ">
      <h3 className="advice-info__title">今月のお知らせ</h3>
      <InfoList entries={notices} moreLabel={(n) => `ほか ${n} 件`} />
    </section>
  );
}

/** 天気を取得できなかった・読み込めなかったときに取り直すボタン（design-advice.md 5.2） */
function RetryButton({ onRetry }: { onRetry: () => void }) {
  return (
    <button type="button" className="button button--secondary advice__retry" onClick={onRetry}>
      <ResetIcon />
      もう一度
    </button>
  );
}

function AudienceHint() {
  return (
    <p className="advice__hint">
      対象のクラスで絞り込むには、<Link to="/settings/advice" state={FORWARD}>設定で自分向けの語を登録</Link>してください
    </p>
  );
}

/**
 * アドバイスの本文（テンプレートの欄）・天気・情報・お知らせ（design-advice.md 5.2）。
 * onRetry があれば、天気を取得できなかった・読み込めなかったときに「もう一度」ボタンを出す。
 * onAddItem があれば、明日の情報の各項目に「持ち物に追加」ボタンを出す（design.md 5.10）
 */
export function AdvicePanel({
  state,
  onRetry,
  onAddItem,
}: {
  state: AdviceState;
  onRetry?: () => void;
  onAddItem?: AddItemFromInfo | undefined;
}) {
  // アドバイスが届いたら role="status" の領域で読み上げる（領域は常に置き、中身だけを変える）
  const announce = state.status === 'done' && state.result.status === 'ready' ? state.result.advice.sections.map((s) => s.text).join(' ') : '';

  return (
    <div className="advice">
      <p className="visually-hidden" role="status">
        {announce}
      </p>
      <PanelBody state={state} onRetry={onRetry} onAddItem={onAddItem} />
    </div>
  );
}

function PanelBody({
  state,
  onRetry,
  onAddItem,
}: {
  state: AdviceState;
  onRetry?: (() => void) | undefined;
  onAddItem?: AddItemFromInfo | undefined;
}) {
  if (state.status === 'loading') return <AdviceProgressView progress={state.progress} since={state.since} />;
  if (state.status === 'error') {
    return (
      <>
        <p className="form-error form-error--block" role="alert">
          {errorMessage(state.error)}
        </p>
        {onRetry && <RetryButton onRetry={onRetry} />}
      </>
    );
  }
  return <ResultBody result={state.result} onRetry={onRetry} onAddItem={onAddItem} />;
}

function ResultBody({
  result,
  onRetry,
  onAddItem,
}: {
  result: AdviceResult;
  onRetry?: (() => void) | undefined;
  onAddItem?: AddItemFromInfo | undefined;
}) {
  if (result.status === 'disabled') return null;
  if (result.status === 'weatherUnavailable') {
    return (
      <>
        <p className="notice notice--warning">天気を取得できませんでした</p>
        {onRetry && <RetryButton onRetry={onRetry} />}
        <DayInfo dayLabel={result.dayLabel} date={result.date} entries={result.entries} onAddItem={onAddItem} />
        <Notices notices={result.notices} />
        {result.audienceEmpty && result.entries.length > 0 && <AudienceHint />}
      </>
    );
  }
  const { advice } = result;
  const single = advice.sections.length === 1;
  return (
    <>
      <div className="advice__sections">
        {advice.sections.map((s) => (
          <div key={s.id} className="advice__section">
            {!single && <h3 className="advice__section-title">{s.label}</h3>}
            <p className={single ? 'advice__text advice__text--large' : 'advice__text'}>{s.text}</p>
          </div>
        ))}
      </div>
      <p className="advice__weather">{weatherSummary(advice.basis.weather)}</p>
      <WeatherAttribution />
      <DayInfo dayLabel={result.dayLabel} date={result.date} entries={advice.basis.entries} onAddItem={onAddItem} />
      <Notices notices={advice.basis.notices} />
      {result.audienceEmpty && advice.basis.entries.length > 0 && <AudienceHint />}
    </>
  );
}
