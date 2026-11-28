import { useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router';
import type { Checklist } from '../../domain/checklist/Checklist';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { TrashIcon } from '../components/icons';
import { PageHeader } from '../components/PageHeader';
import { TextField } from '../components/TextField';
import { errorMessage, validationErrorOf } from '../format/errorMessage';
import { useChecklist } from '../hooks/useChecklist';
import { useLeaveOnListNotFound } from '../hooks/useLeaveOnListNotFound';
import { useLeaveWhenListGone } from '../hooks/useLeaveWhenListGone';
import { useServices } from '../ServiceContext';
import { ChecklistLoadFallback } from './ChecklistLoadFallback';

/** S4 リスト設定（名前の変更・リストの削除） */
export function ChecklistSettingsPage() {
  const { id = '' } = useParams();
  const state = useChecklist(id);
  const leaving = useLeaveWhenListGone(id, state);
  if (leaving) return <div className="page" aria-busy="true" />;
  if (state.status !== 'ready' || state.data === null) return <ChecklistLoadFallback state={state} />;
  return <SettingsView checklist={state.data} />;
}

function SettingsView({ checklist }: { checklist: Checklist }) {
  const { checklistService } = useServices();
  const navigate = useNavigate();
  const leaveIfGone = useLeaveOnListNotFound();
  const id = checklist.id;
  const [name, setName] = useState(checklist.name);
  const [nameError, setNameError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const rename = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setNameError(null);
    setError(null);
    setSaved(false);
    try {
      const renamed = await checklistService.renameChecklist(id, name);
      setName(renamed.name);
      setSaved(true);
    } catch (err) {
      if (leaveIfGone(err)) return;
      const invalid = validationErrorOf(err);
      if (invalid) setNameError(invalid.message);
      else setError(errorMessage(err));
    }
    setBusy(false);
  };

  const remove = async () => {
    await checklistService.deleteChecklist(id);
    // 削除の通知で useLeaveWhenListGone も一覧へ移動する。履歴に残ったこのリストの画面へ「戻る」で戻っても一覧に置き換わる
    void navigate('/', { replace: true });
  };

  return (
    <div className="page">
      <PageHeader title="リストの設定" back={{ parent: `/lists/${id}`, label: '戻る' }} />
      <main className="page__content">
        <form className="form card" onSubmit={(e) => void rename(e)} noValidate>
          <TextField
            label="リスト名"
            value={name}
            onChange={(v) => {
              setName(v);
              setSaved(false);
            }}
            error={nameError}
          />
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          {saved && (
            <p className="notice" role="status">
              名前を保存しました
            </p>
          )}
          <button type="submit" className="button button--primary" disabled={busy}>
            名前を保存
          </button>
        </form>

        <section className="card danger-zone" aria-labelledby="danger-zone-title">
          <h2 id="danger-zone-title" className="card__title">
            リストの削除
          </h2>
          <p className="card__text">リストと中の持ち物がすべて削除されます。元に戻せません。</p>
          <button type="button" className="button button--danger-outline" onClick={() => setConfirmingDelete(true)}>
            <TrashIcon />
            このリストを削除
          </button>
        </section>
      </main>

      <ConfirmDialog
        open={confirmingDelete}
        title="リストを削除しますか？"
        message={`「${checklist.name}」と${checklist.items.length}個の持ち物を削除します。元に戻せません。`}
        confirmLabel="削除"
        danger
        onConfirm={remove}
        onCancel={() => setConfirmingDelete(false)}
      />
    </div>
  );
}
