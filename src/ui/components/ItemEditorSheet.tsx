import { useId, useRef, useState, type FormEvent } from 'react';
import type { Weekday } from '../../domain/checklist/Item';
import { errorMessage, validationErrorOf } from '../format/errorMessage';
import { WEEKDAY_CHOICES, weekdaysMark } from '../format/weekdays';
import { itemIconOf, suggestItemIcon } from '../item-icons/itemIcons';
import { ChevronRightIcon } from './icons';
import { IconPicker } from './IconPicker';
import { ItemIconImage } from './ItemIconImage';
import { Modal } from './Modal';
import { QuantityStepper } from './QuantityStepper';
import { TextField } from './TextField';

export type ItemEditorTarget =
  | { kind: 'add' }
  | {
      kind: 'edit';
      itemId: string;
      name: string;
      quantity: number;
      icon: string | null;
      /** 使う曜日（5.9）。毎日は null */
      weekdays: readonly Weekday[] | null;
    };

export interface ItemEditorValues {
  name: string;
  quantity: number;
  /** アイコンの ID（5.7）。なしは null */
  icon: string | null;
  /** 使う曜日（0=日〜6=土、5.9）。毎日は null（7つ全部を選んでもドメインが毎日として保存する） */
  weekdays: Weekday[] | null;
}

interface Props {
  /** null なら閉じている */
  target: ItemEditorTarget | null;
  onClose: () => void;
  /** 保存。失敗したら例外を投げる（ValidationError は入力欄に表示する） */
  onSubmit: (target: ItemEditorTarget, values: ItemEditorValues) => Promise<void>;
  /**
   * 同じ名前の持ち物がほかにあるか（Checklist.hasItemNamed。編集のときは exceptItemId に自分の ID が入る）。
   * あれば名前の下に知らせる（保存は止めない。design.md 4.1 D2）
   */
  hasSameName?: (name: string, exceptItemId?: string) => boolean;
}

/** D2 持ち物の追加・編集シート。追加のときは続けて入力できるよう、保存後も開いたままにする */
export function ItemEditorSheet({ target, onClose, onSubmit, hasSameName }: Props) {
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
          hasSameName={hasSameName}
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
  hasSameName,
}: Omit<Props, 'target'> & { titleId: string; target: ItemEditorTarget }) {
  const isEdit = target.kind === 'edit';
  const [name, setName] = useState(isEdit ? target.name : '');
  const [quantity, setQuantity] = useState(isEdit ? target.quantity : 1);
  const [icon, setIcon] = useState<string | null>(isEdit ? target.icon : null);
  // 追加のとき、利用者が自分でアイコンを選んだら、名前からの自動選択をやめる（5.7）
  const [iconChosen, setIconChosen] = useState(isEdit);
  const [weekdays, setWeekdays] = useState<Weekday[]>(isEdit && target.weekdays !== null ? [...target.weekdays] : []);
  const [picking, setPicking] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<{ name?: string; quantity?: string; icon?: string; weekdays?: string }>(
    {},
  );
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const iconButtonRef = useRef<HTMLButtonElement>(null);
  const quantityLabelId = useId();
  const iconLabelId = useId();
  const weekdaysLabelId = useId();

  const toggleWeekday = (day: Weekday) => {
    setWeekdays((current) =>
      current.includes(day) ? current.filter((d) => d !== day) : [...current, day].sort((a, b) => a - b),
    );
  };

  const changeName = (value: string) => {
    setName(value);
    if (!iconChosen) setIcon(suggestItemIcon(value));
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFieldErrors({});
    setError(null);
    setAdded(null);
    try {
      await onSubmit(target, { name, quantity, icon, weekdays: weekdays.length === 0 ? null : weekdays });
      if (isEdit) {
        onClose();
        return;
      }
      // 続けて追加できるように入力欄を空にする
      setAdded(name.trim());
      setName('');
      setQuantity(1);
      setIcon(null);
      setIconChosen(false);
      setWeekdays([]);
      formRef.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    } catch (err) {
      const invalid = validationErrorOf(err);
      if (invalid?.field === 'name') setFieldErrors({ name: invalid.message });
      else if (invalid?.field === 'quantity') setFieldErrors({ quantity: invalid.message });
      else if (invalid?.field === 'icon') setFieldErrors({ icon: invalid.message });
      else if (invalid?.field === 'weekdays') setFieldErrors({ weekdays: invalid.message });
      else setError(errorMessage(err));
    }
    setBusy(false);
  };

  const closePicker = () => {
    setPicking(false);
    // 描画し直した後に「アイコン」欄へフォーカスを戻す
    requestAnimationFrame(() => iconButtonRef.current?.focus());
  };

  if (picking) {
    return (
      <IconPicker
        titleId={titleId}
        value={icon}
        onSelect={(next) => {
          setIcon(next);
          setIconChosen(true);
          closePicker();
        }}
        onBack={closePicker}
      />
    );
  }

  const current = itemIconOf(icon);
  const sameName = hasSameName?.(name, isEdit ? target.itemId : undefined) ?? false;
  const weekdaysHint =
    weekdays.length === 0
      ? '選ばなければ毎日です'
      : weekdays.length === WEEKDAY_CHOICES.length
        ? '全部選ぶと毎日です'
        : `${weekdaysMark(weekdays)}だけ使います`;

  return (
    <form ref={formRef} className="sheet-form" onSubmit={(e) => void submit(e)} noValidate>
      <h2 id={titleId} className="modal__title">
        {isEdit ? '持ち物を編集' : '持ち物を追加'}
      </h2>
      <TextField
        label="名前"
        value={name}
        onChange={changeName}
        error={fieldErrors.name}
        warning={sameName ? '同じ名前の持ち物がすでにあります' : null}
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
      <div className="field">
        <span id={iconLabelId} className="field__label">
          アイコン
        </span>
        <button
          ref={iconButtonRef}
          type="button"
          className="icon-field"
          onClick={() => setPicking(true)}
          aria-labelledby={`${iconLabelId} ${iconLabelId}-value`}
        >
          {current ? (
            <ItemIconImage iconId={current.id} size="small" />
          ) : (
            <span className="icon-none icon-none--small" aria-hidden="true" />
          )}
          <span id={`${iconLabelId}-value`} className="icon-field__value">
            {current ? current.label : 'なし'}
          </span>
          <span className="icon-field__action">
            選ぶ
            <ChevronRightIcon />
          </span>
        </button>
        {fieldErrors.icon && (
          <p className="form-error" role="alert">
            {fieldErrors.icon}
          </p>
        )}
      </div>
      <div className="field">
        <span id={weekdaysLabelId} className="field__label">
          曜日
        </span>
        <div
          className="weekday-picker"
          role="group"
          aria-labelledby={weekdaysLabelId}
          aria-describedby={`${weekdaysLabelId}-hint`}
        >
          {WEEKDAY_CHOICES.map((choice) => (
            <button
              key={choice.value}
              type="button"
              className="weekday-picker__day"
              aria-pressed={weekdays.includes(choice.value)}
              aria-label={`${choice.label}曜日`}
              onClick={() => toggleWeekday(choice.value)}
            >
              {choice.label}
            </button>
          ))}
        </div>
        <p id={`${weekdaysLabelId}-hint`} className="field__hint" aria-live="polite">
          {weekdaysHint}
        </p>
        {fieldErrors.weekdays && (
          <p className="form-error" role="alert">
            {fieldErrors.weekdays}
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
    </form>
  );
}
