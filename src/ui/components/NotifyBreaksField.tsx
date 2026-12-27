import { useId, useState, type FormEvent } from 'react';
import { isBreakOver, NOTIFY_BREAKS_MAX, type NotifyBreak } from '../../domain/notification/NotificationSettings';
import { LocalDate } from '../../domain/shared/LocalDate';
import { errorMessage, validationErrorOf } from '../format/errorMessage';
import { breakText } from '../format/notificationTimes';
import { ConfirmDialog } from './ConfirmDialog';
import { Modal } from './Modal';

interface Props {
  listName: string;
  breaks: readonly NotifyBreak[];
  today: LocalDate;
  /** 足す。失敗したら例外を投げる（シートの中に表示する） */
  onAdd: (added: NotifyBreak) => Promise<unknown>;
  onRemove: (removed: NotifyBreak) => Promise<unknown>;
}

/** お休みの期間（夏休みなど。その間の「準備がまだ」を送らない。design.md 5.17・Q34・Q35）。一覧と、足す・消す */
export function NotifyBreaksField({ listName, breaks, today, onAdd, onRemove }: Props) {
  const titleId = useId();
  const sheetTitleId = useId();
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<NotifyBreak | null>(null);
  // 終わった期間は足すときに消えるので、数えるのはこれからの分だけ
  const full = breaks.filter((b) => !isBreakOver(b, today)).length >= NOTIFY_BREAKS_MAX;

  return (
    <div className="notify-days" role="group" aria-label={`「${listName}」のお休みの期間`}>
      <p id={titleId} className="notify-days__title">
        お休みの期間（夏休みなど）
      </p>
      {breaks.length > 0 && (
        <ul className="member-list" aria-labelledby={titleId}>
          {breaks.map((b) => (
            <li key={breakText(b, today)} className="member-list__item">
              <span className="notify-breaks__text">
                <span className="notify-breaks__range">{breakText(b, today)}</span>
                {isBreakOver(b, today) && <span className="notify-breaks__over">終わりました</span>}
              </span>
              <button
                type="button"
                className="button button--danger-outline member-list__remove"
                aria-label={`${breakText(b, today)} を削除`}
                onClick={() => setRemoving(b)}
              >
                削除
              </button>
            </li>
          ))}
        </ul>
      )}
      {full ? (
        <p className="field__hint">期間は{NOTIFY_BREAKS_MAX}件まで登録できます。</p>
      ) : (
        <button type="button" className="button button--secondary" onClick={() => setAdding(true)}>
          期間を足す
        </button>
      )}
      <p className="field__hint">持って行く日がこの期間の「準備がまだ」は届きません。今回だけの持ち物がある日は届きます。</p>

      <Modal open={adding} onClose={() => setAdding(false)} variant="sheet" labelledBy={sheetTitleId}>
        {/* 開くたびに空の入力から始める */}
        {adding && (
          <BreakForm
            titleId={sheetTitleId}
            listName={listName}
            today={today}
            onClose={() => setAdding(false)}
            onSubmit={async (added) => {
              await onAdd(added);
              setAdding(false);
            }}
          />
        )}
      </Modal>
      <ConfirmDialog
        open={removing !== null}
        title="お休みの期間を削除しますか？"
        message={removing === null ? undefined : `「${listName}」の ${breakText(removing, today)} を削除します。`}
        confirmLabel="削除する"
        danger
        onConfirm={async () => {
          if (removing === null) return;
          await onRemove(removing);
          setRemoving(null);
        }}
        onCancel={() => setRemoving(null)}
      />
    </div>
  );
}

function BreakForm({
  titleId,
  listName,
  today,
  onClose,
  onSubmit,
}: {
  titleId: string;
  listName: string;
  today: LocalDate;
  onClose: () => void;
  onSubmit: (added: NotifyBreak) => Promise<void>;
}) {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fromId = useId();
  const toId = useId();

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (from === '' || to === '') {
      setError('始まりの日と終わりの日を選んでください');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onSubmit({ from: LocalDate.parse(from), to: LocalDate.parse(to) });
      return;
    } catch (err) {
      setError(validationErrorOf(err)?.message ?? errorMessage(err));
    }
    setBusy(false);
  };

  return (
    <form className="sheet-form" onSubmit={(e) => void submit(e)} noValidate>
      <h2 id={titleId} className="modal__title">
        お休みの期間を足す
      </h2>
      <p className="card__text">「{listName}」を持って行かない期間を選びます（始まりと終わりの日も含みます）。</p>
      <div className="field">
        <label className="field__label" htmlFor={fromId}>
          始まりの日
        </label>
        <input id={fromId} type="date" className="field__input" value={from} onChange={(e) => setFrom(e.target.value)} />
      </div>
      <div className="field">
        <label className="field__label" htmlFor={toId}>
          終わりの日
        </label>
        <input
          id={toId}
          type="date"
          className="field__input"
          min={from === '' ? today.toString() : from}
          value={to}
          onChange={(e) => setTo(e.target.value)}
        />
      </div>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="modal__actions">
        <button type="button" className="button button--secondary" onClick={onClose} disabled={busy}>
          キャンセル
        </button>
        <button type="submit" className="button button--primary" disabled={busy}>
          足す
        </button>
      </div>
    </form>
  );
}
