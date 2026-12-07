import { useId, useRef, useState, type FormEvent } from 'react';
import type { ItemIconId, Weekday } from '../../domain/checklist/Item';
import { LocalDate } from '../../domain/shared/LocalDate';
import { errorMessage, validationErrorOf } from '../format/errorMessage';
import { onlyOnHint, WEEKDAY_CHOICES, weekdaysMark } from '../format/weekdays';
import { itemIconOf, suggestItemIcon } from '../item-icons/itemIcons';
import { ChevronRightIcon } from './icons';
import { IconPicker } from './IconPicker';
import { ItemIconImage } from './ItemIconImage';
import { Modal } from './Modal';
import { QuantityStepper } from './QuantityStepper';
import { TextField } from './TextField';

/**
 * 追加シートに入れておく値（design.md 5.10。アドバイスのシート・資料の中身の「持ち物に追加」から開いたとき）。
 * 名前の下書きと日付を入れ、元の情報を名前の上に出す
 */
export interface ItemEditorPreset {
  name: string;
  onlyOn: LocalDate;
  /** 元の情報「給食：カレー」 */
  reference: string;
  /** 数量（AI の候補から直すとき。design-advice.md Q-A43）。省略時は 1 */
  quantity?: number;
  /** アイコン（AI の候補から直すとき）。省略時はなし */
  icon?: ItemIconId | null;
}

export type ItemEditorTarget =
  | { kind: 'add'; preset?: ItemEditorPreset }
  | {
      kind: 'edit';
      itemId: string;
      name: string;
      quantity: number;
      icon: string | null;
      /** 使う曜日（5.9）。毎日は null */
      weekdays: readonly Weekday[] | null;
      /** 今回だけの持ち物の日付（5.10）。今回だけでなければ null */
      onlyOn: LocalDate | null;
    };

export interface ItemEditorValues {
  name: string;
  quantity: number;
  /** アイコンの ID（5.7）。なしは null */
  icon: string | null;
  /** 使う曜日（0=日〜6=土、5.9）。毎日・日付のときは null（7つ全部を選んでもドメインが毎日として保存する） */
  weekdays: Weekday[] | null;
  /** 今回だけの持ち物の日付（5.10）。毎日・曜日のときは null */
  onlyOn: LocalDate | null;
}

/** 追加するリストの選択（design.md 5.10・Q21。資料の中身から開いたとき。リストが2つ以上のときだけ出す） */
export interface ItemEditorListChoice {
  lists: ReadonlyArray<{ id: string; name: string }>;
  selectedId: string;
  onChange: (id: string) => void;
}

/** 使う日の種類（design.md 5.10） */
type ScheduleMode = 'daily' | 'weekdays' | 'date';

const SCHEDULE_CHOICES: ReadonlyArray<readonly [ScheduleMode, string]> = [
  ['daily', '毎日'],
  ['weekdays', '曜日'],
  ['date', '日付'],
];

interface Props {
  /** null なら閉じている */
  target: ItemEditorTarget | null;
  /**
   * 対象日（checklistTargetDay(now)。12時前は今日、12時以降は明日）。日付を選ぶときの既定で、
   * これより前の日付は選べない（design.md 5.10）
   */
  targetDay: LocalDate;
  onClose: () => void;
  /** 保存。失敗したら例外を投げる（ValidationError は入力欄に表示する） */
  onSubmit: (target: ItemEditorTarget, values: ItemEditorValues) => Promise<void>;
  /**
   * 同じ名前の持ち物がほかにあるか（Checklist.hasItemNamed。編集のときは exceptItemId に自分の ID が入る）。
   * あれば名前の下に知らせる（保存は止めない。design.md 4.1 D2）
   */
  hasSameName?: (name: string, exceptItemId?: string) => boolean;
  /** 追加するリストの選択（追加のときだけ。リストが2つ以上なら名前の上に出す） */
  listChoice?: ItemEditorListChoice | undefined;
}

/**
 * D2 持ち物の追加・編集シート。S3 から開いた追加は続けて入力できるよう、保存後も開いたままにする
 * （情報から開いた追加・編集は保存したら閉じる）
 */
export function ItemEditorSheet({ target, targetDay, onClose, onSubmit, hasSameName, listChoice }: Props) {
  const titleId = useId();
  return (
    <Modal open={target !== null} onClose={onClose} variant="sheet" labelledBy={titleId}>
      {target && (
        <ItemForm
          key={target.kind === 'edit' ? target.itemId : target.preset ? `add-${target.preset.reference}` : 'add'}
          titleId={titleId}
          target={target}
          targetDay={targetDay}
          onClose={onClose}
          onSubmit={onSubmit}
          hasSameName={hasSameName}
          listChoice={listChoice}
        />
      )}
    </Modal>
  );
}

/**
 * 追加するリストの選択（リストが2つ以上のときだけ出す。design.md 5.10・Q21）。
 * 持ち物の入力欄と、情報から持ち物を追加するシートの候補の一覧（design-advice.md 5.2）で使う
 */
export function AddListSelect({ listChoice, disabled }: { listChoice: ItemEditorListChoice | undefined; disabled: boolean }) {
  const id = useId();
  if (listChoice === undefined || listChoice.lists.length < 2) return null;
  return (
    <div className="field">
      <label htmlFor={id} className="field__label">
        追加するリスト
      </label>
      <select
        id={id}
        className="field__input"
        value={listChoice.selectedId}
        onChange={(e) => listChoice.onChange(e.target.value)}
        disabled={disabled}
      >
        {listChoice.lists.map((list) => (
          <option key={list.id} value={list.id}>
            {list.name}
          </option>
        ))}
      </select>
    </div>
  );
}

/** 開いたときの使う日（編集は今の値、アドバイスから開いた追加は日付、それ以外は毎日） */
function initialSchedule(target: ItemEditorTarget): { mode: ScheduleMode; date: LocalDate | null } {
  if (target.kind === 'add') return target.preset ? { mode: 'date', date: target.preset.onlyOn } : { mode: 'daily', date: null };
  if (target.onlyOn !== null) return { mode: 'date', date: target.onlyOn };
  return { mode: target.weekdays === null ? 'daily' : 'weekdays', date: null };
}

/** <input type="date"> の値（空なら null。形の違う値・存在しない日付も null） */
function parseDateInput(value: string): LocalDate | null {
  try {
    return value === '' ? null : LocalDate.parse(value);
  } catch {
    return null;
  }
}

export type ItemFormProps = Omit<Props, 'target'> & {
  titleId: string;
  target: ItemEditorTarget;
  /** 左のボタンの文言（既定は編集「キャンセル」・追加「閉じる」）。情報から持ち物を追加するシートの中では「戻る」 */
  cancelLabel?: string;
  /** 元の情報の下に出す知らせ（AI で持ち物を探せなかった など。design-advice.md 5.2） */
  notice?: string | null;
};

/** D2 の入力欄（ItemEditorSheet と、情報から持ち物を追加するシート InfoItemAddSheet の中で使う） */
export function ItemForm({
  titleId,
  target,
  targetDay,
  onClose,
  onSubmit,
  hasSameName,
  listChoice,
  cancelLabel,
  notice,
}: ItemFormProps) {
  const isEdit = target.kind === 'edit';
  const preset = target.kind === 'add' ? target.preset : undefined;
  const initial = initialSchedule(target);
  const [name, setName] = useState(isEdit ? target.name : (preset?.name ?? ''));
  const [quantity, setQuantity] = useState(isEdit ? target.quantity : (preset?.quantity ?? 1));
  const [icon, setIcon] = useState<string | null>(isEdit ? target.icon : (preset?.icon ?? null));
  // 追加のとき、利用者が自分でアイコンを選んだら、名前からの自動選択をやめる（5.7）
  const [iconChosen, setIconChosen] = useState(isEdit);
  const [weekdays, setWeekdays] = useState<Weekday[]>(isEdit && target.weekdays !== null ? [...target.weekdays] : []);
  const [mode, setMode] = useState<ScheduleMode>(initial.mode);
  // 日付の入力欄の値（"YYYY-MM-DD"）。［日付］を選んだときの既定は対象日
  const [dateText, setDateText] = useState((initial.date ?? targetDay).toString());
  const [picking, setPicking] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<{
    name?: string;
    quantity?: string;
    icon?: string;
    weekdays?: string;
    onlyOn?: string;
  }>({});
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const iconButtonRef = useRef<HTMLButtonElement>(null);
  const quantityLabelId = useId();
  const iconLabelId = useId();
  const scheduleLabelId = useId();
  const weekdaysLabelId = useId();
  const dateHintId = useId();

  const toggleWeekday = (day: Weekday) => {
    setWeekdays((current) =>
      current.includes(day) ? current.filter((d) => d !== day) : [...current, day].sort((a, b) => a - b),
    );
  };

  const changeName = (value: string) => {
    setName(value);
    if (!iconChosen) setIcon(suggestItemIcon(value));
  };

  /**
   * 日付の検証（design.md 5.10）。空・対象日より前は保存しない。編集で日付を変えないときは、過ぎた日付のままでもよい。
   * iPhone の日付の入力は min を守らないことがあるので、保存の前にここで確かめる
   */
  const checkDate = (): { date: LocalDate } | { error: string } => {
    const date = parseDateInput(dateText);
    if (date === null) return { error: '日付を選んでください' };
    const unchanged = isEdit && target.onlyOn !== null && target.onlyOn.equals(date);
    if (!unchanged && date.compareTo(targetDay) < 0) return { error: '過ぎた日付は選べません' };
    return { date };
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setFieldErrors({});
    setError(null);
    setAdded(null);
    let onlyOn: LocalDate | null = null;
    if (mode === 'date') {
      const checked = checkDate();
      if ('error' in checked) {
        setFieldErrors({ onlyOn: checked.error });
        return;
      }
      onlyOn = checked.date;
    }
    const chosenWeekdays = mode === 'weekdays' && weekdays.length > 0 ? weekdays : null;
    setBusy(true);
    try {
      await onSubmit(target, { name, quantity, icon, weekdays: chosenWeekdays, onlyOn });
      // 編集と、情報から開いた追加（1件だけ足す。design.md 5.10）は保存したら閉じる
      if (isEdit || preset) {
        onClose();
        return;
      }
      // 続けて追加できるように、名前・数量・アイコンは空に、使う日は開いたときの状態に戻す
      setAdded(name.trim());
      setName('');
      setQuantity(1);
      setIcon(null);
      setIconChosen(false);
      setWeekdays([]);
      setMode(initial.mode);
      setDateText((initial.date ?? targetDay).toString());
      formRef.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    } catch (err) {
      const invalid = validationErrorOf(err);
      if (invalid?.field === 'name') setFieldErrors({ name: invalid.message });
      else if (invalid?.field === 'quantity') setFieldErrors({ quantity: invalid.message });
      else if (invalid?.field === 'icon') setFieldErrors({ icon: invalid.message });
      else if (invalid?.field === 'weekdays') setFieldErrors({ weekdays: invalid.message });
      else if (invalid?.field === 'onlyOn') setFieldErrors({ onlyOn: invalid.message });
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
  // 保存中は出さない（保存するとリストが先に更新され、足したばかりの持ち物と比べて一瞬出てしまう。design.md 4.1 D2）
  const sameName = !busy && (hasSameName?.(name, isEdit ? target.itemId : undefined) ?? false);
  const weekdaysHint =
    weekdays.length === 0
      ? '選ばなければ毎日です'
      : weekdays.length === WEEKDAY_CHOICES.length
        ? '全部選ぶと毎日です'
        : `${weekdaysMark(weekdays)}だけ使います`;
  const chosenDate = parseDateInput(dateText);

  return (
    <form ref={formRef} className="sheet-form" onSubmit={(e) => void submit(e)} noValidate>
      <h2 id={titleId} className="modal__title">
        {isEdit ? '持ち物を編集' : '持ち物を追加'}
      </h2>
      {preset && (
        <p className="item-editor__reference">
          <span className="item-editor__reference-label">元の情報：</span>
          {preset.reference}
        </p>
      )}
      {notice && (
        <p className="item-editor__notice" role="status">
          {notice}
        </p>
      )}
      {!isEdit && <AddListSelect listChoice={listChoice} disabled={busy} />}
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
          aria-labelledby={`${iconLabelId} ${iconLabelId}-value ${iconLabelId}-action`}
        >
          {current ? (
            <ItemIconImage iconId={current.id} size="small" />
          ) : (
            <span className="icon-none icon-none--small" aria-hidden="true" />
          )}
          <span id={`${iconLabelId}-value`} className="icon-field__value">
            {current ? current.label : 'なし'}
          </span>
          <span id={`${iconLabelId}-action`} className="icon-field__action">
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
      <fieldset className="field schedule-field">
        <legend id={scheduleLabelId} className="field__label">
          使う日
        </legend>
        <div className="segmented" role="radiogroup" aria-labelledby={scheduleLabelId}>
          {SCHEDULE_CHOICES.map(([m, label]) => (
            <label key={m} className={`segmented__option${mode === m ? ' segmented__option--active' : ''}`}>
              <input
                type="radio"
                name={`${scheduleLabelId}-mode`}
                checked={mode === m}
                onChange={() => {
                  setMode(m);
                  setFieldErrors((current) => ({ ...current, weekdays: undefined, onlyOn: undefined }));
                }}
              />
              {label}
            </label>
          ))}
        </div>
        {mode === 'weekdays' && (
          <>
            <div className="weekday-picker" role="group" aria-label="曜日" aria-describedby={`${weekdaysLabelId}-hint`}>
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
          </>
        )}
        {mode === 'date' && (
          <>
            <input
              type="date"
              className="field__input schedule-field__date"
              aria-label="日付"
              aria-describedby={dateHintId}
              aria-invalid={fieldErrors.onlyOn !== undefined}
              min={targetDay.toString()}
              value={dateText}
              onChange={(e) => {
                setDateText(e.target.value);
                setFieldErrors((current) => ({ ...current, onlyOn: undefined }));
              }}
            />
            <p id={dateHintId} className="field__hint" aria-live="polite">
              {chosenDate === null ? '日付を選んでください' : onlyOnHint(chosenDate)}
            </p>
          </>
        )}
        {mode === 'daily' && <p className="field__hint">毎日使います</p>}
        {fieldErrors.weekdays && (
          <p className="form-error" role="alert">
            {fieldErrors.weekdays}
          </p>
        )}
        {fieldErrors.onlyOn && (
          <p className="form-error" role="alert">
            {fieldErrors.onlyOn}
          </p>
        )}
      </fieldset>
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
          {cancelLabel ?? (isEdit ? 'キャンセル' : '閉じる')}
        </button>
        <button type="submit" className="button button--primary" disabled={busy}>
          {isEdit ? '保存' : '追加'}
        </button>
      </div>
    </form>
  );
}
