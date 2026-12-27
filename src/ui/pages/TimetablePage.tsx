import { useEffect, useRef, useState } from 'react';
import { useBeforeUnload, useBlocker, useParams } from 'react-router';
import type { Checklist } from '../../domain/checklist/Checklist';
import type { Weekday } from '../../domain/checklist/Item';
import {
  isEmptyWeekdayTableDraft,
  newWeekdayTableRow,
  toggleWeekdayTableDay,
  weekdayTableDraft,
  weekdayTableRows,
  WORKWEEK,
  type WeekdayTableRow,
} from '../../domain/checklist/weekdayTable';
import { BottomActionBar } from '../components/BottomActionBar';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { ItemIconImage } from '../components/ItemIconImage';
import { PageHeader } from '../components/PageHeader';
import { errorMessage } from '../format/errorMessage';
import { weekdayName, weekendMark } from '../format/weekdays';
import { useChecklist } from '../hooks/useChecklist';
import { useLeaveOnListNotFound } from '../hooks/useLeaveOnListNotFound';
import { useLeaveWhenListGone } from '../hooks/useLeaveWhenListGone';
import { ITEM_ICONS, type ItemIcon } from '../item-icons/itemIcons';
import { useGoBack } from '../navigation';
import { useServices } from '../ServiceContext';
import { ChecklistLoadFallback } from './ChecklistLoadFallback';

/** 「教科を足す」に並べる教科（教科のアイコン。design.md 5.7・5.18） */
const SUBJECTS = ITEM_ICONS.filter((i) => i.group === 'subject');

const quoted = (names: readonly string[]) => names.map((n) => `「${n}」`).join('');

/** S11 時間割（design.md 5.18）。曜日付きの持ち物を、持ち物 × 月〜金の表でまとめて直す */
export function TimetablePage() {
  const { id = '' } = useParams();
  const state = useChecklist(id);
  const leaving = useLeaveWhenListGone(id, state);
  if (leaving) return <div className="page" aria-busy="true" />;
  if (state.status !== 'ready' || state.data === null) return <ChecklistLoadFallback state={state} />;
  return <TimetableView key={id} checklist={state.data} />;
}

function TimetableView({ checklist }: { checklist: Checklist }) {
  const { checklistService } = useServices();
  const id = checklist.id;
  const goBack = useGoBack(`/lists/${id}/edit`);
  const leaveIfGone = useLeaveOnListNotFound();
  // 開いたときの表を直していく（相手がほかの行を変えても、直している表は動かさない。保存は変えた行だけ）
  const [rows, setRows] = useState<WeekdayTableRow[]>(() => weekdayTableRows(checklist.items));
  const [confirmingRemoval, setConfirmingRemoval] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const draft = weekdayTableDraft(rows);
  const changed = !isEmptyWeekdayTableDraft(draft);
  const removedNames = rows.filter((r) => r.itemId !== null && draft.removals.includes(r.itemId)).map((r) => r.name);
  const unchosenNames = rows.filter((r) => r.itemId === null && r.days.length === 0).map((r) => r.name);
  const subjects = SUBJECTS.filter((s) => !checklist.hasItemNamed(s.label) && !rows.some((r) => r.itemId === null && r.name === s.label));
  const hasDailyItems = checklist.items.some((i) => i.weekdays === null && i.onlyOn === null);

  const blocker = useBlocker(changed && !saved);
  useBeforeUnload((e) => {
    if (changed && !saved) e.preventDefault();
  });
  // 保存したら1回だけ戻る（ブロックを外した描画のあとで）
  const left = useRef(false);
  useEffect(() => {
    if (!saved || left.current) return;
    left.current = true;
    goBack();
  }, [saved, goBack]);

  const toggle = (index: number, day: Weekday) => {
    setError(null);
    setRows((rs) => rs.map((r, i) => (i === index ? toggleWeekdayTableDay(r, day) : r)));
  };

  const addSubject = (subject: ItemIcon) => setRows((rs) => [...rs, newWeekdayTableRow(subject.label, subject.id)]);

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await checklistService.saveWeekdayTable(id, draft);
      setSaved(true);
    } catch (e) {
      if (leaveIfGone(e)) return;
      setError(errorMessage(e));
      setSaving(false);
    }
  };

  return (
    <div className="page page--with-bar">
      <PageHeader title="時間割" back={{ parent: `/lists/${id}/edit`, label: '戻る' }} />
      <main className="page__content">
        <p className="page__lead">{checklist.name}</p>
        {error && (
          <p className="form-error form-error--block" role="alert">
            {error}
          </p>
        )}
        {rows.length === 0 ? (
          <div className="empty-state">
            <p className="empty-state__title">曜日の付いた持ち物がまだありません</p>
            <p>下の「教科を足す」から教科を選び、使う曜日を押しましょう</p>
          </div>
        ) : (
          <table className="timetable" aria-label="持ち物を使う曜日">
            <thead>
              <tr>
                <th scope="col">
                  <span className="visually-hidden">持ち物</span>
                </th>
                {WORKWEEK.map((d) => (
                  <th key={d} scope="col">
                    {weekdayName(d)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, index) => (
                <tr key={row.itemId ?? `new-${row.name}`}>
                  <th scope="row">
                    <span className="timetable__name">
                      <ItemIconImage iconId={row.icon} size="small" />
                      <span className="timetable__label">{row.name}</span>
                      {row.weekend.length > 0 && <span className="weekday-mark">＋{weekendMark(row.weekend)}</span>}
                    </span>
                  </th>
                  {WORKWEEK.map((d) => {
                    const on = row.days.includes(d);
                    return (
                      <td key={d}>
                        <button
                          type="button"
                          className={on ? 'timetable__cell timetable__cell--on' : 'timetable__cell'}
                          aria-pressed={on}
                          aria-label={`${row.name} ${weekdayName(d)}曜日`}
                          onClick={() => toggle(index, d)}
                        >
                          <span className="timetable__dot" aria-hidden="true" />
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {unchosenNames.length > 0 && (
          <p className="timetable__note" role="status">
            {quoted(unchosenNames)}は、使う曜日を押すと追加されます
          </p>
        )}
        {hasDailyItems && <p className="timetable__note">毎日の持ち物は、持ち物の編集で直します</p>}

        {subjects.length > 0 && (
          <section className="card" aria-labelledby="subjects-title">
            <h2 id="subjects-title" className="card__title">
              教科を足す
            </h2>
            <div className="timetable__subjects">
              {subjects.map((s) => (
                <button key={s.id} type="button" className="timetable__subject" onClick={() => addSubject(s)}>
                  <ItemIconImage iconId={s.id} size="small" />
                  {s.label}
                </button>
              ))}
            </div>
          </section>
        )}
      </main>

      <BottomActionBar>
        <button
          type="button"
          className="button button--primary"
          disabled={!changed || saving}
          onClick={() => {
            if (removedNames.length > 0) setConfirmingRemoval(true);
            else void save();
          }}
        >
          保存
        </button>
      </BottomActionBar>

      <ConfirmDialog
        open={confirmingRemoval}
        title="使う曜日の無い持ち物を削除しますか？"
        message={`${quoted(removedNames)}は使う曜日が無いので、リストから削除します。元に戻せません。`}
        confirmLabel="削除して保存"
        danger
        onConfirm={() => {
          setConfirmingRemoval(false);
          void save();
        }}
        onCancel={() => setConfirmingRemoval(false)}
      />
      <ConfirmDialog
        open={blocker.state === 'blocked'}
        title="保存せずに戻りますか？"
        message="保存していない変更は消えます。"
        confirmLabel="保存せずに戻る"
        danger
        onConfirm={() => blocker.proceed?.()}
        onCancel={() => blocker.reset?.()}
      />
    </div>
  );
}
