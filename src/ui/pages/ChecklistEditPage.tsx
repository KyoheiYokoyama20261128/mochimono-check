import { useState } from 'react';
import { Link, useParams } from 'react-router';
import type { Checklist } from '../../domain/checklist/Checklist';
import { BottomActionBar } from '../components/BottomActionBar';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { ArrowDownIcon, ArrowUpIcon, CalendarIcon, PencilIcon, PlusIcon, TrashIcon } from '../components/icons';
import { ItemEditorSheet, type ItemEditorTarget, type ItemEditorValues } from '../components/ItemEditorSheet';
import { ItemIconImage } from '../components/ItemIconImage';
import { PageHeader } from '../components/PageHeader';
import { errorMessage } from '../format/errorMessage';
import { checklistTargetDay, scheduleMark } from '../format/weekdays';
import { useAdviceSettings } from '../hooks/useAdvice';
import { useChecklist } from '../hooks/useChecklist';
import { useLeaveOnListNotFound } from '../hooks/useLeaveOnListNotFound';
import { useLeaveWhenListGone } from '../hooks/useLeaveWhenListGone';
import { useNow } from '../hooks/useNow';
import { FORWARD, useGoBack } from '../navigation';
import { useServices } from '../ServiceContext';
import { ChecklistLoadFallback } from './ChecklistLoadFallback';

/** S3 持ち物の編集（整える画面）。追加・名前/数量/アイコン/使う日の変更・削除・並べ替え */
export function ChecklistEditPage() {
  const { id = '' } = useParams();
  const state = useChecklist(id);
  const leaving = useLeaveWhenListGone(id, state);
  if (leaving) return <div className="page" aria-busy="true" />;
  if (state.status !== 'ready' || state.data === null) return <ChecklistLoadFallback state={state} />;
  return <EditView checklist={state.data} />;
}

function EditView({ checklist }: { checklist: Checklist }) {
  const { checklistService } = useServices();
  const id = checklist.id;
  const done = useGoBack(`/lists/${id}`);
  const leaveIfGone = useLeaveOnListNotFound();
  // 対象日（12時前は今日、12時以降は明日）。日付の印の「終了」と、日付を選ぶときの既定・下限（design.md 5.10）
  const day = checklistTargetDay(useNow()).date;
  const [editor, setEditor] = useState<ItemEditorTarget | null>(null);
  const [deletingItemId, setDeletingItemId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const submit = async (target: ItemEditorTarget, values: ItemEditorValues) => {
    try {
      if (target.kind === 'add') {
        await checklistService.addItem(id, values.name, values.quantity, values.icon, values.weekdays, values.onlyOn);
      } else await checklistService.updateItem(id, target.itemId, values);
    } catch (e) {
      if (leaveIfGone(e)) return;
      throw e;
    }
  };

  const move = (itemId: string, toIndex: number) => {
    checklistService.moveItem(id, itemId, toIndex).then(
      () => setError(null),
      (e: unknown) => {
        if (!leaveIfGone(e)) setError(errorMessage(e));
      },
    );
  };

  const deleting = deletingItemId === null ? null : checklist.items.find((i) => i.id === deletingItemId);
  const remove = async () => {
    try {
      if (deletingItemId !== null) await checklistService.removeItem(id, deletingItemId);
    } catch (e) {
      if (leaveIfGone(e)) return;
      throw e;
    }
    setDeletingItemId(null);
  };

  const last = checklist.items.length - 1;
  // 時間割を使うリストだけ（既定はオフ。design.md 5.18）
  const usesTimetable = useAdviceSettings()?.usesTimetable(id) ?? false;

  return (
    <div className="page page--with-bar">
      <PageHeader
        title="持ち物の編集"
        back={{ parent: `/lists/${id}`, label: '完了' }}
      />
      <main className="page__content">
        <p className="page__lead">{checklist.name}</p>
        {usesTimetable && (
          <Link to={`/lists/${id}/timetable`} state={FORWARD} className="button button--secondary">
            <CalendarIcon />
            時間割
          </Link>
        )}
        {error && (
          <p className="form-error form-error--block" role="alert">
            {error}
          </p>
        )}
        {checklist.items.length === 0 ? (
          <div className="empty-state">
            <p className="empty-state__title">持ち物がまだありません</p>
            <p>下の「持ち物を追加」から、持っていくものを登録しましょう</p>
          </div>
        ) : (
          <ul className="edit-list" aria-label="持ち物">
            {checklist.items.map((item, index) => {
              // 曜日「月曜」・日付「12/10(木)」・終わった今回だけの持ち物「12/10(木)・終了」（design.md 5.10）
              const mark = scheduleMark(item, day);
              return (
                <li key={item.id} className={item.isExpiredOn(day) ? 'edit-row edit-row--expired' : 'edit-row'}>
                  <button
                    type="button"
                    className="edit-row__main"
                    onClick={() =>
                      setEditor({
                        kind: 'edit',
                        itemId: item.id,
                        name: item.name,
                        quantity: item.quantity,
                        icon: item.icon,
                        weekdays: item.weekdays,
                        onlyOn: item.onlyOn,
                      })
                    }
                  >
                    <ItemIconImage iconId={item.icon} size="small" />
                    {/* 長い名前は2行までで省略する（全体は編集シートで見る。印は省略しない。design.md 4.1 S3） */}
                    {/* 読み上げは見えている文字＋「を編集」（「シーツ月曜を編集」）。音声コントロールで見えている文字のまま押せるように（2026-12-06 点検） */}
                    <span className="edit-row__label">
                      <span className="edit-row__name">{item.label}</span>
                      {mark !== null && <span className="weekday-mark">{mark}</span>}
                      <span className="visually-hidden">を編集</span>
                    </span>
                    <PencilIcon className="edit-row__pencil" />
                  </button>
                  <button
                    type="button"
                    className="icon-button"
                    onClick={() => move(item.id, index - 1)}
                    disabled={index === 0}
                    aria-label={`「${item.label}」を上へ`}
                  >
                    <ArrowUpIcon />
                  </button>
                  <button
                    type="button"
                    className="icon-button"
                    onClick={() => move(item.id, index + 1)}
                    disabled={index === last}
                    aria-label={`「${item.label}」を下へ`}
                  >
                    <ArrowDownIcon />
                  </button>
                  <button
                    type="button"
                    className="icon-button icon-button--danger"
                    onClick={() => setDeletingItemId(item.id)}
                    aria-label={`「${item.label}」を削除`}
                  >
                    <TrashIcon />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </main>

      <BottomActionBar>
        <button type="button" className="button button--secondary bottom-bar__narrow" onClick={done}>
          完了
        </button>
        <button type="button" className="button button--primary" onClick={() => setEditor({ kind: 'add' })}>
          <PlusIcon />
          持ち物を追加
        </button>
      </BottomActionBar>

      <ItemEditorSheet
        target={editor}
        targetDay={day}
        onClose={() => setEditor(null)}
        onSubmit={submit}
        hasSameName={(name, exceptItemId) => checklist.hasItemNamed(name, exceptItemId)}
      />
      <ConfirmDialog
        open={deleting != null}
        title="持ち物を削除しますか？"
        message={deleting ? `「${deleting.label}」を削除します。元に戻せません。` : undefined}
        confirmLabel="削除"
        danger
        onConfirm={remove}
        onCancel={() => setDeletingItemId(null)}
      />
    </div>
  );
}
