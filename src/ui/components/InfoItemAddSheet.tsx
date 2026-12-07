import { useEffect, useId, useRef, useState } from 'react';
import type { ItemDraft } from '../../application/ChecklistService';
import type { Checklist } from '../../domain/checklist/Checklist';
import type { ItemSuggestion } from '../../domain/checklist/itemSuggestions';
import type { LocalDate } from '../../domain/shared/LocalDate';
import { infoLine } from '../format/adviceFormat';
import { errorMessage } from '../format/errorMessage';
import { shortDateText } from '../format/infoFormat';
import { itemNameFromInfo } from '../format/itemFromInfo';
import { onlyOnHint } from '../format/weekdays';
import { suggestItemIcon } from '../item-icons/itemIcons';
import { useServices } from '../ServiceContext';
import {
  AddListSelect,
  ItemForm,
  type ItemEditorListChoice,
  type ItemEditorPreset,
  type ItemEditorTarget,
  type ItemEditorValues,
} from './ItemEditorSheet';
import { ItemIconImage } from './ItemIconImage';
import { Modal } from './Modal';

/** 「持ち物に追加」を押した情報1件と、その日付（使う日。design.md 5.10） */
export interface InfoItemAddRequest {
  entry: { heading: string; content: string };
  date: LocalDate;
}

interface Props {
  /** null なら閉じている */
  request: InfoItemAddRequest | null;
  /** 対象日（checklistTargetDay(now)）。これより前の日付には足さない */
  targetDay: LocalDate;
  /** 追加先のリスト（その日の持ち物にもうあるか・同じ名前があるかの判定）。読み込み中は null */
  checklist: Checklist | null;
  onClose: () => void;
  /** 入力欄から1件足す。失敗したら例外を投げる（ValidationError は入力欄に表示する） */
  onAddOne: (values: ItemEditorValues) => Promise<void>;
  /** 候補をまとめて足す（1回の保存）。失敗したら例外を投げる */
  onAddMany: (drafts: ItemDraft[]) => Promise<void>;
  /** 足すたびに、このシートで足した持ち物の名前（追加先のリストを変えたら数え直す）。知らせに使う */
  onAdded: (names: readonly string[], date: LocalDate) => void;
  /** 追加するリストの選択（資料の中身から開いたとき。リストが2つ以上なら出す） */
  listChoice?: ItemEditorListChoice | undefined;
}

/**
 * D2a 情報から持ち物を追加（design-advice.md 5.2「情報から持ち物を追加」、Q-A43）。
 * 中継サーバーがあれば AI の候補を出し、選んでまとめて追加する。候補が無い・使えないときは D2 の入力欄（内容の先頭30文字の下書き）
 */
export function InfoItemAddSheet(props: Props) {
  const titleId = useId();
  const { request, onClose } = props;
  return (
    <Modal open={request !== null} onClose={onClose} variant="sheet" labelledBy={titleId}>
      {request && <Content key={`${request.date.toString()}\n${infoLine(request.entry)}`} {...props} request={request} titleId={titleId} />}
    </Modal>
  );
}

/** いまの画面: AI の答えを待つ／候補の一覧／D2 の入力欄 */
type Phase =
  | { kind: 'loading' }
  | { kind: 'list' }
  | {
      kind: 'form';
      preset: ItemEditorPreset;
      /** 候補の一覧に戻れるか（戻れないときは保存したらシートを閉じる） */
      fromList: boolean;
      /** 直している候補の番号（「ほかの持ち物を入力」は null） */
      candidate: number | null;
      /** 元の情報の下に出す知らせ（候補なし・失敗） */
      notice: string | null;
      /** 入力欄を作り直すための番号 */
      key: number;
    };

function isAbortError(e: unknown): boolean {
  return e instanceof DOMException && e.name === 'AbortError';
}

/** 名前から選んだアイコン（無ければ同じ幅の空き。名前の位置をそろえる） */
function SuggestIcon({ name }: { name: string }) {
  const icon = suggestItemIcon(name);
  return icon === null ? <span className="item-suggest__icon-space" aria-hidden="true" /> : <ItemIconImage iconId={icon} size="small" />;
}

/** 「着替え ×2」（数量が1なら名前だけ） */
function suggestionLabel(s: ItemSuggestion): string {
  return s.quantity > 1 ? `${s.name} ×${s.quantity}` : s.name;
}

function Content({
  request,
  targetDay,
  checklist,
  onClose,
  onAddOne,
  onAddMany,
  onAdded,
  listChoice,
  titleId,
}: Props & { request: InfoItemAddRequest; titleId: string }) {
  const { advice } = useServices();
  const suggestions = advice.itemSuggestions;
  const { entry, date } = request;
  const reference = infoLine(entry);
  // 今までどおりの下書き（内容の先頭30文字）。候補なし・失敗・中継サーバーなしのとき
  const draftPreset: ItemEditorPreset = { name: itemNameFromInfo(entry.content), onlyOn: date, reference };
  const [phase, setPhase] = useState<Phase>(() =>
    suggestions.available ? { kind: 'loading' } : { kind: 'form', preset: draftPreset, fromList: false, candidate: null, notice: null, key: 0 },
  );
  const [items, setItems] = useState<readonly ItemSuggestion[]>([]);
  const [selected, setSelected] = useState<ReadonlySet<number>>(new Set());
  // 「直す」で1件ずつ足した候補（番号 → 足したときの名前）
  const [addedNames, setAddedNames] = useState<ReadonlyMap<number, string>>(new Map());
  const [added, setAdded] = useState<{ listId: string | null; names: readonly string[] }>({ listId: null, names: [] });
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // AI への問い合わせ（「自分で入力する」で中止する）
  const pending = useRef<AbortController | null>(null);

  // 開いたらすぐ AI に候補を出してもらう。閉じたら（このシートが消えたら）問い合わせを中止する
  useEffect(() => {
    if (!suggestions.available) return;
    const controller = new AbortController();
    pending.current = controller;
    suggestions
      .suggest(entry, controller.signal)
      .then((found) => {
        if (found.length === 0) {
          setPhase({ kind: 'form', preset: draftPreset, fromList: false, candidate: null, notice: 'この情報から持ち物は見つかりませんでした', key: 0 });
          return;
        }
        setItems(found);
        // その日の持ち物にもうあるもの（毎日の水筒など）は、最初からチェックを外しておく
        setSelected(new Set(found.flatMap((s, i) => (checklist?.hasItemNeededOn(s.name, date) ? [] : [i]))));
        setPhase({ kind: 'list' });
      })
      .catch((e: unknown) => {
        if (isAbortError(e)) return;
        setPhase({ kind: 'form', preset: draftPreset, fromList: false, candidate: null, notice: errorMessage(e), key: 0 });
      });
    return () => controller.abort();
    // 開いたときに1回だけ（候補の判定に使うリストは、そのときのもの）
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** 足した名前を知らせる（追加先のリストを変えていたら数え直す） */
  const report = (names: readonly string[]) => {
    const listId = listChoice?.selectedId ?? null;
    const all = added.listId === listId ? [...added.names, ...names] : [...names];
    setAdded({ listId, names: all });
    onAdded(all, date);
  };

  const backToList = () => setPhase({ kind: 'list' });

  // 入力欄から1件足す。一覧から開いた入力欄なら、足したら一覧に戻る（入力欄が onClose を呼ぶ）
  const submitOne = async (_target: ItemEditorTarget, values: ItemEditorValues) => {
    await onAddOne(values);
    const name = values.name.trim();
    report([name]);
    if (phase.kind === 'form' && phase.candidate !== null) {
      const index = phase.candidate;
      setAddedNames((current) => new Map(current).set(index, values.quantity > 1 ? `${name} ×${values.quantity}` : name));
      setSelected((current) => {
        const next = new Set(current);
        next.delete(index);
        return next;
      });
    }
    setStatus(`「${name}」を追加しました`);
    setError(null);
  };

  if (phase.kind === 'form') {
    return (
      <ItemForm
        key={phase.key}
        titleId={titleId}
        target={{ kind: 'add', preset: phase.preset }}
        targetDay={targetDay}
        onClose={phase.fromList ? backToList : onClose}
        onSubmit={submitOne}
        hasSameName={(name) => checklist?.hasItemNamed(name) ?? false}
        listChoice={listChoice}
        cancelLabel={phase.fromList ? '戻る' : undefined}
        notice={phase.notice}
      />
    );
  }

  const editCandidate = (index: number) => {
    const s = items[index];
    if (s === undefined) return;
    setStatus(null);
    setPhase({
      kind: 'form',
      preset: { name: s.name, quantity: s.quantity, icon: suggestItemIcon(s.name), onlyOn: date, reference },
      fromList: true,
      candidate: index,
      notice: null,
      key: index + 1,
    });
  };

  const enterOther = () => {
    setStatus(null);
    setPhase({ kind: 'form', preset: { name: '', onlyOn: date, reference }, fromList: true, candidate: null, notice: null, key: -1 });
  };

  const toggle = (index: number) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
  };

  const chosen = items.flatMap((s, i) => (selected.has(i) && !addedNames.has(i) ? [s] : []));

  const addSelected = async () => {
    setError(null);
    setStatus(null);
    // シートを開いたまま12時をまたぐと、日付が対象日より前になることがある（D2 と同じく過ぎた日付には足さない）
    if (date.compareTo(targetDay) < 0) {
      setError('過ぎた日付の持ち物は追加できません');
      return;
    }
    setBusy(true);
    try {
      await onAddMany(chosen.map((s) => ({ name: s.name, quantity: s.quantity, icon: suggestItemIcon(s.name), weekdays: null, onlyOn: date })));
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
      return;
    }
    report(chosen.map((s) => s.name));
    onClose();
  };

  const dayText = shortDateText(date);

  return (
    <div className="sheet-form">
      <h2 id={titleId} className="modal__title">
        持ち物を追加
      </h2>
      <p className="item-editor__reference">
        <span className="item-editor__reference-label">元の情報：</span>
        {reference}
      </p>
      <AddListSelect listChoice={listChoice} disabled={busy} />
      {phase.kind === 'loading' ? (
        <>
          <p className="item-suggest__loading" role="status">
            AI が持ち物を探しています…
          </p>
          <div className="modal__actions">
            <button type="button" className="button button--secondary" onClick={onClose}>
              閉じる
            </button>
            <button
              type="button"
              className="button button--secondary"
              onClick={() => {
                pending.current?.abort();
                setPhase({ kind: 'form', preset: draftPreset, fromList: false, candidate: null, notice: null, key: 0 });
              }}
            >
              自分で入力する
            </button>
          </div>
        </>
      ) : (
        <>
          <fieldset className="field item-suggest">
            <legend className="field__label">追加する持ち物を選んでください</legend>
            <ul className="item-suggest__list">
              {items.map((s, i) => {
                const addedLabel = addedNames.get(i);
                if (addedLabel !== undefined) {
                  // 直して足したときは、足した名前で出す
                  return (
                    <li key={i} className="item-suggest__row item-suggest__row--added">
                      <span className="item-suggest__label">
                        <span className="item-suggest__done" aria-hidden="true">
                          ✓
                        </span>
                        <SuggestIcon name={addedLabel} />
                        <span className="item-suggest__text">
                          <span className="item-suggest__name">{addedLabel}</span>
                          <span className="item-suggest__note">追加しました</span>
                        </span>
                      </span>
                    </li>
                  );
                }
                const covered = checklist?.hasItemNeededOn(s.name, date) ?? false;
                return (
                  <li key={i} className="item-suggest__row">
                    <label className="item-suggest__label">
                      <input type="checkbox" checked={selected.has(i)} onChange={() => toggle(i)} disabled={busy} />
                      <SuggestIcon name={s.name} />
                      <span className="item-suggest__text">
                        <span className="item-suggest__name">{suggestionLabel(s)}</span>
                        {covered && <span className="item-suggest__note">{dayText} の持ち物にもうあります</span>}
                      </span>
                    </label>
                    <button
                      type="button"
                      className="button button--secondary item-suggest__edit"
                      aria-label={`「${s.name}」を直して追加`}
                      onClick={() => editCandidate(i)}
                      disabled={busy}
                    >
                      直す
                    </button>
                  </li>
                );
              })}
            </ul>
          </fieldset>
          <p className="field__hint">{onlyOnHint(date)}</p>
          <button type="button" className="button button--secondary" onClick={enterOther} disabled={busy}>
            ほかの持ち物を入力
          </button>
          {status && (
            <p className="notice" role="status">
              {status}
            </p>
          )}
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <div className="modal__actions">
            <button type="button" className="button button--secondary" onClick={onClose} disabled={busy}>
              閉じる
            </button>
            <button type="button" className="button button--primary" onClick={() => void addSelected()} disabled={busy || chosen.length === 0}>
              {chosen.length}件を追加
            </button>
          </div>
        </>
      )}
    </div>
  );
}
