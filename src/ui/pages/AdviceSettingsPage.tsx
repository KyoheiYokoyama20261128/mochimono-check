import { useId, useState } from 'react';
import type { AdviceSettings } from '../../domain/advice/AdviceSettings';
import type { Checklist } from '../../domain/checklist/Checklist';
import { ListToggles } from '../components/ListToggles';
import { PageHeader } from '../components/PageHeader';
import { errorMessage } from '../format/errorMessage';
import { useAdviceSettings } from '../hooks/useAdvice';
import { useChecklists } from '../hooks/useChecklists';
import { useServices } from '../ServiceContext';

/** ワンタップで足せる語 */
const QUICK_WORDS = ['各クラス', '全体'] as const;

/** S7 アドバイスの設定（design-advice.md 5.1）。共有モードでは世帯で共通 */
export function AdviceSettingsPage() {
  const { advice, shared } = useServices();
  const settings = useAdviceSettings();
  const lists = useChecklists();
  const [error, setError] = useState<string | null>(null);

  const run = (change: () => Promise<unknown>) => {
    setError(null);
    change().catch((e: unknown) => setError(errorMessage(e)));
  };

  return (
    <div className="page">
      <PageHeader title="アドバイスの設定" back={{ parent: '/settings', label: '設定' }} />
      <main className="page__content">
        {shared && <p className="card__text">この設定は世帯のメンバーと共通です。</p>}
        {error && (
          <p className="form-error form-error--block" role="alert">
            {error}
          </p>
        )}
        {settings === null || lists.status !== 'ready' ? (
          <div className="page" aria-busy="true" />
        ) : (
          <>
            <KeywordsSection
              settings={settings}
              lists={lists.data}
              onChange={(words) => run(() => advice.settings.update({ audienceKeywords: words }))}
              onToggle={(word, listId, on) => run(() => advice.settings.setKeywordUsed(word, listId, on))}
            />
            <TargetSection
              settings={settings}
              lists={lists.data}
              onTarget={(target) => run(() => advice.settings.update({ adviceTarget: target }))}
              onToggle={(listId, on) => run(() => advice.settings.setAdviceEnabled(listId, on))}
            />
            <WeekendSection settings={settings} lists={lists.data} onToggle={(listId, on) => run(() => advice.settings.setWeekendDayOff(listId, on))} />
            <YearEndSection settings={settings} onChange={(on) => run(() => advice.settings.update({ yearEndIsDayOff: on }))} />
            {advice.relayAvailable && (
              <AiSection settings={settings} onChange={(on) => run(() => advice.settings.update({ useAi: on }))} />
            )}
          </>
        )}
      </main>
    </div>
  );
}

function KeywordsSection({
  settings,
  lists,
  onChange,
  onToggle,
}: {
  settings: AdviceSettings;
  lists: readonly Checklist[];
  onChange: (words: string[]) => void;
  onToggle: (word: string, listId: string, on: boolean) => void;
}) {
  const [draft, setDraft] = useState('');
  const inputId = useId();
  const words = settings.audience.words;
  // リストが2つ以上あるときだけ、語ごとに使うリストを選べる（Q-A29）
  const perList = lists.length >= 2;
  const removeButton = (w: string) => (
    <button type="button" className="chip__remove" aria-label={`「${w}」を外す`} onClick={() => onChange(words.filter((x) => x !== w))}>
      ×
    </button>
  );
  const add = (word: string) => {
    const w = word.trim();
    if (w === '') return;
    onChange([...words, w]);
    setDraft('');
  };
  return (
    <section className="card" aria-labelledby="keywords-title">
      <h2 id="keywords-title" className="card__title">
        自分向けとみなす語
      </h2>
      <p className="card__text">
        資料の「対象」にこの語が含まれる情報だけを出します。空なら全部出します。「、」で区切ると、まとめて追加できます。
      </p>
      {perList && words.length > 0 && (
        <p className="card__text">リストのボタンで、語ごとに使うリストを選べます。使う語が無いリストでは、絞り込まずに全部出します。</p>
      )}
      {words.length > 0 && !perList && (
        <ul className="chip-list" aria-label="登録した語">
          {words.map((w) => (
            <li key={w} className="chip">
              <span>{w}</span>
              {removeButton(w)}
            </li>
          ))}
        </ul>
      )}
      {words.length > 0 && perList && (
        <ul className="keyword-list" aria-label="登録した語">
          {words.map((w) => (
            <li key={w} className="keyword-row">
              <span className="keyword-row__head">
                <span className="keyword-row__word">{w}</span>
                {removeButton(w)}
              </span>
              <ListToggles
                label={`「${w}」を使うリスト`}
                lists={lists}
                isOn={(listId) => settings.isKeywordUsedFor(w, listId)}
                onToggle={(listId, on) => onToggle(w, listId, on)}
              />
            </li>
          ))}
        </ul>
      )}
      <form
        className="inline-form"
        onSubmit={(e) => {
          e.preventDefault();
          add(draft);
        }}
      >
        <label htmlFor={inputId} className="visually-hidden">
          追加する語
        </label>
        <input
          id={inputId}
          className="field__input"
          value={draft}
          maxLength={100}
          placeholder="例：さくら、幼児"
          autoComplete="off"
          enterKeyHint="done"
          onChange={(e) => setDraft(e.currentTarget.value)}
        />
        <button type="submit" className="button button--secondary" disabled={draft.trim() === ''}>
          追加
        </button>
      </form>
      <div className="quick-words">
        {QUICK_WORDS.filter((w) => !words.includes(w)).map((w) => (
          <button key={w} type="button" className="button button--secondary" onClick={() => add(w)}>
            ＋ {w}
          </button>
        ))}
      </div>
    </section>
  );
}

function TargetSection({
  settings,
  lists,
  onTarget,
  onToggle,
}: {
  settings: AdviceSettings;
  lists: readonly Checklist[];
  onTarget: (t: 'all' | 'selected') => void;
  onToggle: (listId: string, on: boolean) => void;
}) {
  const name = useId();
  return (
    <section className="card" aria-labelledby="target-title">
      <h2 id="target-title" className="card__title">
        アドバイスを出すリスト
      </h2>
      <p className="card__text">準備OKになったときに、電車とアドバイスを出すリストです。</p>
      <div role="radiogroup" aria-labelledby="target-title" className="choice-list">
        <label className="choice-row">
          <input type="radio" name={name} checked={settings.adviceTarget === 'all'} onChange={() => onTarget('all')} />
          <span>すべてのリスト</span>
        </label>
        <label className="choice-row">
          <input type="radio" name={name} checked={settings.adviceTarget === 'selected'} onChange={() => onTarget('selected')} />
          <span>選んだリストだけ</span>
        </label>
      </div>
      {settings.adviceTarget === 'selected' && (
        <div className="choice-list" aria-label="アドバイスを出すリストを選ぶ" role="group">
          {lists.length === 0 && <p className="card__text">リストがまだありません。</p>}
          {lists.map((l) => (
            <label key={l.id} className="choice-row">
              <input
                type="checkbox"
                checked={settings.isAdviceEnabledFor(l.id)}
                onChange={(e) => onToggle(l.id, e.currentTarget.checked)}
              />
              <span>{l.name}</span>
            </label>
          ))}
        </div>
      )}
    </section>
  );
}

function WeekendSection({
  settings,
  lists,
  onToggle,
}: {
  settings: AdviceSettings;
  lists: readonly Checklist[];
  onToggle: (listId: string, dayOff: boolean) => void;
}) {
  return (
    <section className="card" aria-labelledby="weekend-title">
      <h2 id="weekend-title" className="card__title">
        土日祝日はお休みの日とみなす
      </h2>
      <p className="card__text">
        オンのリストは、土日祝日（その日の情報が無い日）を飛ばして、お休み明けの日のアドバイスを出します。オフにすると、土日祝日も普通の日としてアドバイスを出します（スイミングなど土日に使うリスト向け）。
      </p>
      {lists.length === 0 && <p className="card__text">リストがまだありません。</p>}
      {lists.map((l) => (
        <label key={l.id} className="switch-row">
          <span className="switch-row__label">{l.name}</span>
          <input
            type="checkbox"
            role="switch"
            className="switch"
            checked={settings.treatsWeekendAsDayOff(l.id)}
            onChange={(e) => onToggle(l.id, e.currentTarget.checked)}
          />
        </label>
      ))}
    </section>
  );
}

/** 年末年始もお休みの日とみなすか（世帯で共通。Q-A39） */
function YearEndSection({ settings, onChange }: { settings: AdviceSettings; onChange: (on: boolean) => void }) {
  const inputId = useId();
  return (
    <section className="card" aria-labelledby="year-end-title">
      <h2 id="year-end-title" className="card__title">
        年末年始
      </h2>
      <label className="switch-row" htmlFor={inputId}>
        <span className="switch-row__label">年末年始（12/29〜1/3）もお休みの日とみなす</span>
        <input
          id={inputId}
          type="checkbox"
          role="switch"
          className="switch"
          checked={settings.yearEndIsDayOff}
          onChange={(e) => onChange(e.currentTarget.checked)}
        />
      </label>
      <p className="card__text">
        「土日祝日はお休みの日とみなす」がオンのリストで、年末年始（その日の情報が無い日）も飛ばして、お休み明けの日のアドバイスを出します。
      </p>
    </section>
  );
}

function AiSection({ settings, onChange }: { settings: AdviceSettings; onChange: (on: boolean) => void }) {
  const inputId = useId();
  return (
    <section className="card" aria-labelledby="ai-title">
      <h2 id="ai-title" className="card__title">
        AI
      </h2>
      <label className="switch-row" htmlFor={inputId}>
        <span className="switch-row__label">AI でアドバイスを作る</span>
        <input
          id={inputId}
          type="checkbox"
          role="switch"
          className="switch"
          checked={settings.useAi}
          onChange={(e) => onChange(e.currentTarget.checked)}
        />
      </label>
      <p className="card__text">オフにすると、天気と情報の件数から決まった文を出します。</p>
    </section>
  );
}
