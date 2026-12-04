import { Link } from 'react-router';
import type { AdviceResult } from '../../application/advice/AdviceService';
import type { AdviceEntry } from '../../domain/advice/AdviceContext';
import type { AdviceBasisEntry, AdviceBasisNotice } from '../../domain/advice/Advice';
import { dayLabelText, type DayLabel } from '../../domain/advice/targetDate';
import { infoLine, weatherSummary } from '../format/adviceFormat';
import { AdviceProgressView } from './AdviceProgressView';
import { errorMessage } from '../format/errorMessage';
import type { AdviceState } from '../hooks/useAdvice';
import { FORWARD } from '../navigation';

/** 最初に出す情報の件数（残りは「ほか n 件」） */
const FIRST_ENTRIES = 5;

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

function InfoItem({ e }: { e: { heading: string; content: string; sourceTitle: string } }) {
  return (
    <li className="advice-info__item">
      <span className="advice-info__text">{infoLine(e)}</span>
      <span className="advice-info__source">{e.sourceTitle}</span>
    </li>
  );
}

/** 情報の一覧。最初の5件と、残りはたたむ（見落とし防止のため隠しきらない） */
function InfoList({ entries, moreLabel }: { entries: readonly { heading: string; content: string; sourceTitle: string }[]; moreLabel: (n: number) => string }) {
  const first = entries.slice(0, FIRST_ENTRIES);
  const rest = entries.slice(FIRST_ENTRIES);
  return (
    <>
      <ul className="advice-info__list">
        {first.map((e, i) => (
          <InfoItem key={i} e={e} />
        ))}
      </ul>
      {rest.length > 0 && (
        <details className="advice-info__more">
          <summary>{moreLabel(rest.length)}</summary>
          <ul className="advice-info__list">
            {rest.map((e, i) => (
              <InfoItem key={i} e={e} />
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

function DayInfo({ dayLabel, entries }: { dayLabel: DayLabel; entries: readonly (AdviceBasisEntry | AdviceEntry)[] }) {
  if (entries.length === 0) return null;
  const related = entries.filter((e) => !('related' in e) || e.related);
  const others = entries.filter((e) => 'related' in e && !e.related);
  return (
    <section className="advice-info" aria-label={`${dayLabelText(dayLabel)}の情報`}>
      <h3 className="advice-info__title">{dayLabelText(dayLabel)}の情報</h3>
      <InfoList entries={related} moreLabel={(n) => `ほか ${n} 件`} />
      {others.length > 0 && (
        <details className="advice-info__more">
          <summary>ほかの情報 {others.length}件</summary>
          <InfoList entries={others} moreLabel={(n) => `ほか ${n} 件`} />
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

function AudienceHint() {
  return (
    <p className="advice__hint">
      対象のクラスで絞り込むには、<Link to="/settings/advice" state={FORWARD}>設定で自分向けの語を登録</Link>してください
    </p>
  );
}

/** アドバイスの本文（テンプレートの欄）・天気・情報・お知らせ（design-advice.md 5.2） */
export function AdvicePanel({ state }: { state: AdviceState }) {
  // アドバイスが届いたら role="status" の領域で読み上げる（領域は常に置き、中身だけを変える）
  const announce = state.status === 'done' && state.result.status === 'ready' ? state.result.advice.sections.map((s) => s.text).join(' ') : '';

  return (
    <div className="advice">
      <p className="visually-hidden" role="status">
        {announce}
      </p>
      <PanelBody state={state} />
    </div>
  );
}

function PanelBody({ state }: { state: AdviceState }) {
  if (state.status === 'loading') return <AdviceProgressView progress={state.progress} since={state.since} />;
  if (state.status === 'error') {
    return (
      <p className="form-error form-error--block" role="alert">
        {errorMessage(state.error)}
      </p>
    );
  }
  return <ResultBody result={state.result} />;
}

function ResultBody({ result }: { result: AdviceResult }) {
  if (result.status === 'disabled') return null;
  if (result.status === 'weatherUnavailable') {
    return (
      <>
        <p className="notice notice--warning">天気を取得できませんでした</p>
        <DayInfo dayLabel={result.dayLabel} entries={result.entries} />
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
      <DayInfo dayLabel={result.dayLabel} entries={advice.basis.entries} />
      <Notices notices={advice.basis.notices} />
      {result.audienceEmpty && advice.basis.entries.length > 0 && <AudienceHint />}
    </>
  );
}
