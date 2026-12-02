import { useEffect, useId, useRef, useState } from 'react';
import { useBeforeUnload, useBlocker, useParams } from 'react-router';
import type { ImportDraft } from '../../application/info/InfoImportService';
import { ValidationError } from '../../domain/checklist/errors';
import type { AudienceKeywords } from '../../domain/info/AudienceKeywords';
import { blankEntryDraft, EntryDraftError, parseTargets, type EntryDraft } from '../../domain/info/entryDrafts';
import { INFO_CONTENT_MAX_LENGTH, INFO_HEADING_MAX_LENGTH } from '../../domain/info/InfoEntry';
import { INFO_TITLE_MAX_LENGTH } from '../../domain/info/InfoSource';
import { INFO_ENTRIES_MAX } from '../../domain/info/InfoSourceEntry';
import { YearMonth, YearMonthRange } from '../../domain/info/YearMonth';
import { LocalDate } from '../../domain/shared/LocalDate';
import { BottomActionBar } from '../components/BottomActionBar';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { ArrowDownIcon, ArrowUpIcon, PlusIcon, TrashIcon } from '../components/icons';
import { PageHeader } from '../components/PageHeader';
import { StatusMessage } from '../components/StatusMessage';
import { errorMessage } from '../format/errorMessage';
import { periodText, yearMonthText } from '../format/infoFormat';
import { useAdviceSettings } from '../hooks/useAdvice';
import { useInfoLibrary } from '../hooks/useInfoLibrary';
import { useLeaveWhenSourceGone } from '../hooks/useLeaveWhenSourceGone';
import { useGoBack } from '../navigation';
import { useServices } from '../ServiceContext';

/** 画面で直す1行（対象は入力中のカンマを保つため文字のまま持つ） */
interface Row {
  draft: EntryDraft;
  targetsText: string;
}

const toRows = (entries: readonly EntryDraft[]): Row[] => entries.map((draft) => ({ draft, targetsText: draft.targets.join('、') }));

/** S9 登録・確認（design-advice.md 5.4）。/info/new は新規、/info/:id/edit は保存済みの資料を直す */
export function InfoImportPage() {
  const { id } = useParams();
  return id === undefined ? <NewImport /> : <EditImport sourceId={id} />;
}

/** 新規: 登録の方法を選ぶ → 下書きを直す */
function NewImport() {
  const { advice } = useServices();
  const [draft, setDraft] = useState<ImportDraft | null>(null);
  if (draft !== null) return <DraftEditor initial={draft} parent="/info" />;
  return (
    <div className="page">
      <PageHeader title="登録" back={{ parent: '/info', label: '一覧' }} />
      <main className="page__content">
        <section className="card" aria-labelledby="method-title">
          <h2 id="method-title" className="card__title">
            登録の方法
          </h2>
          <div className="method-buttons">
            <button type="button" className="button button--secondary" disabled>
              PDF
            </button>
            <button type="button" className="button button--secondary" disabled>
              写真・画像
            </button>
            <button type="button" className="button button--secondary" disabled>
              テキストを貼り付け
            </button>
            <button
              type="button"
              className="button button--primary"
              onClick={() => setDraft(advice.importer.blankDraft({ period: advice.importer.defaultPeriod() }))}
            >
              手入力
            </button>
          </div>
          {!advice.relayAvailable && <p className="card__text">資料の読み取りは中継サーバーが設定されていないため使えません。手入力で登録できます。</p>}
        </section>
      </main>
    </div>
  );
}

/** 直す: 保存済みの項目を入れて開く。相手が資料を消したら一覧へ戻る */
function EditImport({ sourceId }: { sourceId: string }) {
  const { advice } = useServices();
  const library = useInfoLibrary();
  const leaving = useLeaveWhenSourceGone(sourceId, library);
  const [state, setState] = useState<{ status: 'loading' } | { status: 'ready'; draft: ImportDraft } | { status: 'error'; error: unknown }>({
    status: 'loading',
  });

  useEffect(() => {
    let alive = true;
    advice.importer.draftOf(sourceId).then(
      (draft) => alive && setState({ status: 'ready', draft }),
      (error: unknown) => alive && setState({ status: 'error', error }),
    );
    return () => {
      alive = false;
    };
  }, [advice, sourceId]);

  if (leaving || state.status === 'loading') return <div className="page" aria-busy="true" />;
  if (state.status === 'error') {
    return (
      <div className="page">
        <PageHeader title="直す" back={{ parent: '/info', label: '一覧' }} />
        <main className="page__content">
          <StatusMessage>{errorMessage(state.error)}</StatusMessage>
        </main>
      </div>
    );
  }
  return <DraftEditor initial={state.draft} parent={`/info/${sourceId}`} />;
}

type PeriodMode = 'month' | 'fiscal' | 'custom';

function modeOf(period: YearMonthRange): PeriodMode {
  if (period.months === 1) return 'month';
  if (period.from.month === 4 && period.equals(YearMonthRange.fiscalYear(period.from.year))) return 'fiscal';
  return 'custom';
}

/** 下書き一式を直して保存する（確認画面）。保存前に離れようとしたら確認する */
function DraftEditor({ initial, parent }: { initial: ImportDraft; parent: string }) {
  const { advice } = useServices();
  const settings = useAdviceSettings();
  const goBack = useGoBack(parent);
  const [title, setTitle] = useState(initial.title);
  const [period, setPeriod] = useState(initial.period);
  const [rows, setRows] = useState<Row[]>(() => toRows(initial.entries));
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<{ message: string; rowIndex: number | null; field: string | null } | null>(null);
  const [saved, setSaved] = useState(false);
  const titleId = useId();

  const blocker = useBlocker(dirty && !saved);
  useBeforeUnload((e) => {
    if (dirty && !saved) e.preventDefault();
  });
  // 保存したら1回だけ戻る（ブロックを外した描画のあとで）
  const left = useRef(false);
  useEffect(() => {
    if (!saved || left.current) return;
    left.current = true;
    goBack();
  }, [saved, goBack]);

  const touch = () => {
    setDirty(true);
    setError(null);
  };
  const updateRow = (index: number, change: (r: Row) => Row) => {
    touch();
    setRows((rs) => rs.map((r, i) => (i === index ? change(r) : r)));
  };
  const moveRow = (index: number, delta: number) => {
    touch();
    setRows((rs) => {
      const next = [...rs];
      const [r] = next.splice(index, 1);
      if (r !== undefined) next.splice(index + delta, 0, r);
      return next;
    });
  };
  const addRow = () => {
    touch();
    setRows((rs) => [...rs, { draft: blankEntryDraft(advice.importer.newKey()), targetsText: '' }]);
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await advice.importer.save({
        ...initial,
        title,
        period,
        entries: rows.map((r) => ({ ...r.draft, targets: parseTargets(r.targetsText) })),
      });
      setSaved(true);
    } catch (e) {
      if (e instanceof EntryDraftError) {
        setError({ message: e.message, rowIndex: e.index, field: e.field });
        document.getElementById(`row-${rows[e.index]?.draft.key ?? ''}`)?.scrollIntoView({ block: 'center' });
      } else if (e instanceof ValidationError) {
        setError({ message: e.message, rowIndex: null, field: e.field });
      } else {
        setError({ message: errorMessage(e), rowIndex: null, field: null });
      }
    } finally {
      setSaving(false);
    }
  };

  const heading = initial.sourceId === null ? '内容の確認' : '直す';
  return (
    <div className="page page--with-bar">
      <PageHeader title={heading} back={{ parent, label: '戻る' }} />
      <main className="page__content">
        {initial.notes !== null && <p className="notice notice--warning">{initial.notes}</p>}
        {error !== null && error.rowIndex === null && (
          <p className="form-error form-error--block" role="alert">
            {error.message}
          </p>
        )}

        <section className="card" aria-label="資料">
          <div className="field">
            <label className="field__label" htmlFor={titleId}>
              題名
            </label>
            <input
              id={titleId}
              className={`field__input${error?.field === 'title' ? ' field__input--invalid' : ''}`}
              value={title}
              maxLength={INFO_TITLE_MAX_LENGTH}
              placeholder="例：12月の園だより"
              enterKeyHint="done"
              onChange={(e) => {
                touch();
                setTitle(e.target.value);
              }}
            />
          </div>
          <PeriodField
            period={period}
            onChange={(p) => {
              touch();
              setPeriod(p);
            }}
          />
        </section>

        <section aria-labelledby="entries-title">
          <h2 id="entries-title" className="section-title">
            項目（{rows.length}件）
          </h2>
          <ol className="draft-rows">
            {rows.map((row, i) => (
              <DraftRow
                key={row.draft.key}
                row={row}
                index={i}
                count={rows.length}
                period={period}
                audience={settings?.audience ?? null}
                error={error?.rowIndex === i ? error.message : null}
                onChange={(change) => updateRow(i, change)}
                onMove={(delta) => moveRow(i, delta)}
                onRemove={() => {
                  touch();
                  setRows((rs) => rs.filter((_, j) => j !== i));
                }}
              />
            ))}
          </ol>
          <button type="button" className="button button--secondary button--block" onClick={addRow} disabled={rows.length >= INFO_ENTRIES_MAX}>
            <PlusIcon />
            行を追加
          </button>
        </section>
      </main>

      <BottomActionBar>
        <button type="button" className="button button--primary" onClick={() => void save()} disabled={saving}>
          {saving ? '保存中…' : '保存'}
        </button>
      </BottomActionBar>

      <ConfirmDialog
        open={blocker.state === 'blocked'}
        title="入力した内容を破棄しますか？"
        message="保存していない変更は消えます。"
        confirmLabel="破棄して移動"
        danger
        onConfirm={() => blocker.proceed?.()}
        onCancel={() => blocker.reset?.()}
      />
    </div>
  );
}

/** 対象期間（1か月・年度・期間を指定） */
function PeriodField({ period, onChange }: { period: YearMonthRange; onChange: (p: YearMonthRange) => void }) {
  const [mode, setMode] = useState<PeriodMode>(() => modeOf(period));
  const [error, setError] = useState<string | null>(null);
  const id = useId();
  const select = (m: PeriodMode) => {
    setMode(m);
    setError(null);
    if (m === 'month') onChange(YearMonthRange.month(period.from));
    if (m === 'fiscal') onChange(YearMonthRange.fiscalYear(period.from.month >= 4 ? period.from.year : period.from.year - 1));
  };
  const setRange = (from: YearMonth, to: YearMonth) => {
    try {
      onChange(YearMonthRange.of(from, to));
      setError(null);
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  const parseMonth = (v: string): YearMonth | null => {
    try {
      return YearMonth.parse(v);
    } catch {
      return null;
    }
  };
  return (
    <fieldset className="field period-field">
      <legend className="field__label">対象期間</legend>
      <div className="segmented" role="radiogroup" aria-label="対象期間の種類">
        {(
          [
            ['month', '1か月'],
            ['fiscal', '年度（4月〜翌3月）'],
            ['custom', '期間を指定'],
          ] as const
        ).map(([m, label]) => (
          <label key={m} className={`segmented__option${mode === m ? ' segmented__option--active' : ''}`}>
            <input type="radio" name={`${id}-mode`} checked={mode === m} onChange={() => select(m)} />
            {label}
          </label>
        ))}
      </div>
      {mode === 'month' && (
        <input
          type="month"
          className="field__input"
          aria-label="月"
          value={period.from.toString()}
          onChange={(e) => {
            const ym = parseMonth(e.target.value);
            if (ym !== null) onChange(YearMonthRange.month(ym));
          }}
        />
      )}
      {mode === 'fiscal' && (
        <select
          className="field__input"
          aria-label="年度"
          value={period.from.year}
          onChange={(e) => onChange(YearMonthRange.fiscalYear(Number(e.target.value)))}
        >
          {[-1, 0, 1].map((n) => {
            const y = (period.from.month >= 4 ? period.from.year : period.from.year - 1) + n;
            return (
              <option key={y} value={y}>
                {y}年度（{y}年4月〜{y + 1}年3月）
              </option>
            );
          })}
        </select>
      )}
      {mode === 'custom' && (
        <div className="period-field__range">
          <input
            type="month"
            className="field__input"
            aria-label="始まりの月"
            value={period.from.toString()}
            onChange={(e) => {
              const ym = parseMonth(e.target.value);
              if (ym !== null) setRange(ym, period.to);
            }}
          />
          <span aria-hidden="true">〜</span>
          <input
            type="month"
            className="field__input"
            aria-label="終わりの月"
            value={period.to.toString()}
            onChange={(e) => {
              const ym = parseMonth(e.target.value);
              if (ym !== null) setRange(period.from, ym);
            }}
          />
        </div>
      )}
      <p className="field__hint">{periodText(period)}（年はこの期間から決まります）</p>
      {error !== null && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
    </fieldset>
  );
}

interface DraftRowProps {
  row: Row;
  index: number;
  count: number;
  period: YearMonthRange;
  audience: AudienceKeywords | null;
  error: string | null;
  onChange: (change: (r: Row) => Row) => void;
  onMove: (delta: number) => void;
  onRemove: () => void;
}

/** 1行（日付・見出し・対象・内容）。自分向けの語で表示されるかもその場で出す */
function DraftRow({ row, index, count, period, audience, error, onChange, onMove, onRemove }: DraftRowProps) {
  const { draft } = row;
  const id = useId();
  const set = (patch: Partial<EntryDraft>) => onChange((r) => ({ ...r, draft: { ...r.draft, ...patch, warning: null } }));
  const shown = audience === null || audience.isTargetOf(parseTargets(row.targetsText));
  const months = period.yearMonths();
  return (
    <li id={`row-${draft.key}`} className={`draft-row${error !== null ? ' draft-row--invalid' : ''}`}>
      <div className="draft-row__head">
        <span className="draft-row__number">{index + 1}</span>
        {draft.warning !== null && <span className="badge badge--warning">確認してください：{draft.warning}</span>}
        <span className={`draft-row__audience${shown ? '' : ' draft-row__audience--hidden'}`}>{shown ? '表示される' : '表示されない（対象外）'}</span>
      </div>
      <div className="draft-row__date">
        <label className="field__label" htmlFor={`${id}-date`}>
          日付
        </label>
        <input
          id={`${id}-date`}
          type="date"
          className="field__input"
          value={draft.date?.toString() ?? ''}
          min={`${period.from.toString()}-01`}
          max={LocalDate.parse(`${period.to.plusMonths(1).toString()}-01`).plusDays(-1).toString()}
          onChange={(e) => {
            const v = e.target.value;
            if (v === '') set({ date: null });
            else {
              try {
                set({ date: LocalDate.parse(v), month: null });
              } catch {
                // 入力途中の値は無視する
              }
            }
          }}
        />
        {draft.date === null && (
          <select
            className="field__input"
            aria-label="日付なしの項目を出す月"
            value={draft.month?.toString() ?? ''}
            onChange={(e) => set({ month: e.target.value === '' ? null : YearMonth.parse(e.target.value) })}
          >
            <option value="">日付なし（期間中ずっと）</option>
            {months.map((ym) => (
              <option key={ym.toString()} value={ym.toString()}>
                日付なし（{yearMonthText(ym)}）
              </option>
            ))}
          </select>
        )}
      </div>
      <div className="draft-row__fields">
        <input
          className="field__input"
          aria-label="見出し"
          placeholder="見出し（例：給食・持ち物。空でもよい）"
          maxLength={INFO_HEADING_MAX_LENGTH}
          value={draft.heading}
          onChange={(e) => set({ heading: e.target.value })}
        />
        <input
          className="field__input"
          aria-label="対象"
          placeholder="対象（例：さくら組、幼児。空なら全員）"
          value={row.targetsText}
          onChange={(e) => {
            const text = e.target.value;
            onChange((r) => ({ ...r, targetsText: text }));
          }}
        />
        <textarea
          className={`field__input field__textarea${error !== null ? ' field__input--invalid' : ''}`}
          aria-label="内容"
          placeholder="内容（例：上履きを持ち帰ります）"
          maxLength={INFO_CONTENT_MAX_LENGTH}
          rows={2}
          value={draft.content}
          onChange={(e) => set({ content: e.target.value })}
        />
      </div>
      {error !== null && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="draft-row__actions">
        <button type="button" className="icon-button" aria-label={`${index + 1}行目を上へ`} disabled={index === 0} onClick={() => onMove(-1)}>
          <ArrowUpIcon />
        </button>
        <button type="button" className="icon-button" aria-label={`${index + 1}行目を下へ`} disabled={index === count - 1} onClick={() => onMove(1)}>
          <ArrowDownIcon />
        </button>
        <button type="button" className="icon-button icon-button--danger" aria-label={`${index + 1}行目を削除`} onClick={onRemove}>
          <TrashIcon />
        </button>
      </div>
    </li>
  );
}
