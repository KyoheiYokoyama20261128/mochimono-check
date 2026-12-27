import { useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router';
import type { Checklist } from '../../domain/checklist/Checklist';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { DuplicateChecklistSheet } from '../components/DuplicateChecklistSheet';
import { CopyIcon, ShareIcon, TrashIcon } from '../components/icons';
import { PageHeader } from '../components/PageHeader';
import { SettingSwitch } from '../components/SettingSwitch';
import { TextField } from '../components/TextField';
import { checklistShareText, shareLabel } from '../format/checklistShareText';
import { errorMessage, validationErrorOf } from '../format/errorMessage';
import { checklistTargetDay } from '../format/weekdays';
import { useAdviceSettings } from '../hooks/useAdvice';
import { useChecklist } from '../hooks/useChecklist';
import { useLeaveOnListNotFound } from '../hooks/useLeaveOnListNotFound';
import { useLeaveWhenListGone } from '../hooks/useLeaveWhenListGone';
import { useNow } from '../hooks/useNow';
import type { NavState } from '../navigation';
import { useServices } from '../ServiceContext';
import { ChecklistLoadFallback } from './ChecklistLoadFallback';

/** S4 リスト設定（名前の変更・曜日の持ち物の使い方・リストを文章で送る・リストの複製・リストの削除） */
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
  const [duplicating, setDuplicating] = useState(false);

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

  const duplicated = (copy: Checklist) => {
    setDuplicating(false);
    // 持ち物が入っているのですぐ使えるチェック画面へ。「戻る」で一覧（作成と同じ）。複製したことを一度だけ知らせる
    void navigate(`/lists/${copy.id}`, {
      state: { replaceWithParent: true, duplicatedFrom: checklist.name } satisfies NavState,
    });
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

        <WeekdayItemsSection checklistId={id} />

        <ShareSection checklist={checklist} />

        <section className="card" aria-labelledby="duplicate-title">
          <h2 id="duplicate-title" className="card__title">
            リストの複製
          </h2>
          <p className="card__text">持ち物と並び順が同じ新しいリストを作ります。旅行ごとに使い回すときなどに。</p>
          <button type="button" className="button button--secondary" onClick={() => setDuplicating(true)}>
            <CopyIcon />
            このリストを複製
          </button>
        </section>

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

      <DuplicateChecklistSheet
        open={duplicating}
        source={checklist}
        onClose={() => setDuplicating(false)}
        onDuplicated={duplicated}
      />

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

/** 曜日の持ち物の使い方（design.md 5.18）。どちらも既定はオフ。世帯で共有する */
function WeekdayItemsSection({ checklistId }: { checklistId: string }) {
  const { advice, shared } = useServices();
  const settings = useAdviceSettings();
  return (
    <section className="card" aria-labelledby="weekday-items-title">
      <h2 id="weekday-items-title" className="card__title">
        曜日の持ち物
      </h2>
      <SettingSwitch
        label="時間割を使う"
        description="持ち物の編集に［時間割］ボタンが出ます。教科ごとの曜日を、月〜金の表でまとめて直せます。"
        value={settings?.usesTimetable(checklistId) ?? null}
        onChange={(on) => advice.settings.setTimetable(checklistId, on)}
      />
      <SettingSwitch
        label="今日使わない持ち物をたたむ"
        description="チェック画面で、その日に使わない曜日の持ち物を下にまとめてたたみます。"
        value={settings?.foldsUnused(checklistId) ?? null}
        onChange={(on) => advice.settings.setUnusedFolded(checklistId, on)}
      />
      <p className="card__text">オフに戻しても、持ち物と曜日はそのまま残ります。{shared && 'この設定は世帯のメンバーと共通です。'}</p>
    </section>
  );
}

type ShareNotice = { kind: 'ok' | 'error'; text: string } | null;

/**
 * リストを文章で送る（design.md 5.8）。祖父母・シッターに預けるときなどに、持ち物の一覧を LINE などで送る。
 * 共有シートが使えない端末ではコピーだけ
 */
function ShareSection({ checklist }: { checklist: Checklist }) {
  const { share } = useServices();
  const [notice, setNotice] = useState<ShareNotice>(null);
  const canShare = share.canShare();
  // 終わった今回だけの持ち物（日付が対象日より前）は送らない（design.md 5.8・5.10）
  const items = checklist.currentItems(checklistTargetDay(useNow()).date);
  const empty = items.length === 0;
  const text = () => checklistShareText(checklist.name, items.map(shareLabel));

  const copy = async () => {
    setNotice(null);
    try {
      await share.copy(text());
      setNotice({ kind: 'ok', text: 'コピーしました' });
    } catch {
      setNotice({ kind: 'error', text: 'コピーできませんでした' });
    }
  };

  const send = async () => {
    setNotice(null);
    try {
      const result = await share.share(text());
      if (result === 'unsupported') await copy();
    } catch {
      setNotice({ kind: 'error', text: '送れませんでした。コピーして送ってください' });
    }
  };

  return (
    <section className="card" aria-labelledby="share-title">
      <h2 id="share-title" className="card__title">
        リストを文章で送る
      </h2>
      <p className="card__text">
        {empty ? '持ち物がまだありません。' : '持ち物の一覧を LINE などで送れます。祖父母やシッターに預けるときなどに。'}
      </p>
      {notice && (
        <p className={notice.kind === 'ok' ? 'notice' : 'form-error form-error--block'} role={notice.kind === 'ok' ? 'status' : 'alert'}>
          {notice.text}
        </p>
      )}
      {canShare && (
        <button type="button" className="button button--secondary" onClick={() => void send()} disabled={empty}>
          <ShareIcon />
          LINE などで送る
        </button>
      )}
      <button type="button" className="button button--secondary" onClick={() => void copy()} disabled={empty}>
        <CopyIcon />
        コピー
      </button>
    </section>
  );
}
