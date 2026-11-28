import { useId, useRef, useState, type FormEvent } from 'react';
import { errorMessage, validationErrorOf } from '../format/errorMessage';
import { TrashIcon } from './icons';
import { Modal } from './Modal';
import { QuantityStepper } from './QuantityStepper';
import { TextField } from './TextField';

export type ItemEditorTarget = { kind: 'add' } | { kind: 'edit'; itemId: string; name: string; quantity: number };

interface Props {
  /** null なら閉じている */
  target: ItemEditorTarget | null;
  onClose: () => void;
  /** 保存。失敗したら例外を投げる（ValidationError は入力欄に表示する） */
  onSubmit: (target: ItemEditorTarget, values: { name: string; quantity: number }) => Promise<void>;
  /** 編集時の「削除」（確認ダイアログは呼び出し側で出す） */
  onRequestDelete: (itemId: string) => void;
}

/** D2 持ち物の追加・編集シート。追加のときは続けて入力できるよう、保存後も開いたままにする */
export function ItemEditorSheet({ target, onClose, onSubmit, onRequestDelete }: Props) {
  const titleId = useId();
  return (
    <Modal open={target !== null} onClose={onClose} variant="sheet" labelledBy={titleId}>
      {target && (
        <ItemForm
          key={target.kind === 'edit' ? target.itemId : 'add'}
          titleId={titleId}
          target={target}
          onClose={onClose}
          onSubmit={onSubmit}
          onRequestDelete={onRequestDelete}
        />
      )}
    </Modal>
  );
}

function ItemForm({
  titleId,
  target,
  onClose,
  onSubmit,
  onRequestDelete,
}: Omit<Props, 'target'> & { titleId: string; target: ItemEditorTarget }) {
  const isEdit = target.kind === 'edit';
  const [name, setName] = useState(isEdit ? target.name : '');
  const [quantity, setQuantity] = useState(isEdit ? target.quantity : 1);
  const [fieldErrors, setFieldErrors] = useState<{ name?: string; quantity?: string }>({});
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const quantityLabelId = useId();

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFieldErrors({});
    setError(null);
    setAdded(null);
    try {
      await onSubmit(target, { name, quantity });
      if (isEdit) {
        onClose();
        return;
      }
      // 続けて追加できるように入力欄を空にする
      setAdded(name.trim());
      setName('');
      setQuantity(1);
      formRef.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    } catch (err) {
      const invalid = validationErrorOf(err);
      if (invalid?.field === 'name') setFieldErrors({ name: invalid.message });
      else if (invalid?.field === 'quantity') setFieldErrors({ quantity: invalid.message });
      else setError(errorMessage(err));
    }
    setBusy(false);
  };

  return (
    <form ref={formRef} className="sheet-form" onSubmit={(e) => void submit(e)} noValidate>
      <h2 id={titleId} className="modal__title">
        {isEdit ? '持ち物を編集' : '持ち物を追加'}
      </h2>
      <TextField
        label="名前"
        value={name}
        onChange={setName}
        error={fieldErrors.name}
        placeholder="例：着替え"
        autoFocus={!isEdit}
      />
      <div className="field">
        <span id={quantityLabelId} className="field__label">
          数量
        </span>
        <QuantityStepper value={quantity} onChange={setQuantity} labelId={quantityLabelId} />
        {fieldErrors.quantity && (
          <p className="form-error" role="alert">
            {fieldErrors.quantity}
          </p>
        )}
      </div>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {added && (
        <p className="notice" role="status">
          「{added}」を追加しました
        </p>
      )}
      <div className="modal__actions">
        <button type="button" className="button button--secondary" onClick={onClose} disabled={busy}>
          {isEdit ? 'キャンセル' : '閉じる'}
        </button>
        <button type="submit" className="button button--primary" disabled={busy}>
          {isEdit ? '保存' : '追加'}
        </button>
      </div>
      {isEdit && (
        <button
          type="button"
          className="button button--danger-outline"
          onClick={() => onRequestDelete(target.itemId)}
          disabled={busy}
        >
          <TrashIcon />
          この持ち物を削除
        </button>
      )}
    </form>
  );
}
