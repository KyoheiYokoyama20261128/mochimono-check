import { Fragment, useEffect, useRef, type KeyboardEvent } from 'react';
import { ITEM_ICON_GROUPS, ITEM_ICONS, type ItemIconGroup } from '../item-icons/itemIcons';
import { BackIcon, CheckCircleIcon } from './icons';
import { ItemIconImage } from './ItemIconImage';

interface Props {
  titleId: string;
  /** 今選んでいるアイコンの ID（なしは null） */
  value: string | null;
  /** タイルを押した（null は「なし」） */
  onSelect: (icon: string | null) => void;
  /** 選ばずに戻る */
  onBack: () => void;
}

/** 選択肢（先頭は「なし」）。一覧に無い ID（新しい版のアイコン）を選んでいるときはどれも選択されていない表示 */
const OPTIONS: ReadonlyArray<{ id: string | null; label: string; group: ItemIconGroup | null }> = [
  { id: null, label: 'なし', group: null },
  ...ITEM_ICONS.map((i) => ({ id: i.id, label: i.label, group: i.group })),
];

/** そのタイルの前に出す見出し（グループの先頭のタイルだけ） */
function headingBefore(index: number): string | null {
  const group = OPTIONS[index]?.group ?? null;
  if (group === null || OPTIONS[index - 1]?.group === group) return null;
  return ITEM_ICON_GROUPS.find((g) => g.id === group)?.label ?? null;
}

/** 上（-1）・下（1）の行で、今のタイルに横の位置がいちばん近いタイル。行が無ければ今のまま（見出しで行の途中が空くため、位置で探す） */
function tileInNextRow(tiles: readonly HTMLElement[], index: number, direction: 1 | -1): number {
  const current = tiles[index];
  if (current === undefined) return index;
  const rows = tiles.map((t) => t.offsetTop).filter((top) => (top - current.offsetTop) * direction > 0);
  if (rows.length === 0) return index;
  const row = direction === 1 ? Math.min(...rows) : Math.max(...rows);
  let nearest = index;
  let distance = Infinity;
  tiles.forEach((tile, i) => {
    const d = Math.abs(tile.offsetLeft - current.offsetLeft);
    if (tile.offsetTop === row && d < distance) {
      nearest = i;
      distance = d;
    }
  });
  return nearest;
}

/**
 * D2 の中のアイコン選択（design.md 5.7）。シートを重ねず、持ち物の編集シートの中身を切り替えて表示する。
 * radiogroup / radio のセマンティクスで、矢印キーでも選択肢を移動できる（フォーカスは選択中のタイル1つだけに入る）
 */
export function IconPicker({ titleId, value, onSelect, onBack }: Props) {
  const gridRef = useRef<HTMLDivElement>(null);
  const selectedIndex = Math.max(
    0,
    OPTIONS.findIndex((o) => o.id === value),
  );

  useEffect(() => {
    const tile = gridRef.current?.querySelectorAll<HTMLElement>('[role="radio"]')[selectedIndex];
    tile?.focus();
    tile?.scrollIntoView({ block: 'nearest' });
    // 開いたときだけ
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const moveFocus = (e: KeyboardEvent<HTMLDivElement>) => {
    const grid = gridRef.current;
    if (grid === null) return;
    const tiles = [...grid.querySelectorAll<HTMLElement>('[role="radio"]')];
    const index = tiles.indexOf(document.activeElement as HTMLElement);
    if (index < 0) return;
    const next: Record<string, number> = {
      ArrowRight: index + 1,
      ArrowLeft: index - 1,
      ArrowDown: tileInNextRow(tiles, index, 1),
      ArrowUp: tileInNextRow(tiles, index, -1),
      Home: 0,
      End: tiles.length - 1,
    };
    const to = next[e.key];
    if (to === undefined) return;
    e.preventDefault();
    tiles[Math.min(Math.max(to, 0), tiles.length - 1)]?.focus();
  };

  return (
    <div className="icon-picker">
      <div className="icon-picker__header">
        <button type="button" className="icon-button" onClick={onBack} aria-label="戻る">
          <BackIcon />
        </button>
        <h2 id={titleId} className="modal__title">
          アイコンを選ぶ
        </h2>
      </div>
      <div ref={gridRef} className="icon-picker__grid" role="radiogroup" aria-labelledby={titleId} onKeyDown={moveFocus}>
        {OPTIONS.map((option, index) => {
          const checked = option.id === value;
          const heading = headingBefore(index);
          return (
            <Fragment key={option.id ?? 'none'}>
              {heading !== null && <h3 className="icon-picker__heading">{heading}</h3>}
              <button
                type="button"
                role="radio"
                aria-checked={checked}
                tabIndex={index === selectedIndex ? 0 : -1}
                className={`icon-tile${checked ? ' icon-tile--selected' : ''}`}
                onClick={() => onSelect(option.id)}
              >
                {option.id === null ? (
                  <span className="icon-none icon-none--tile" aria-hidden="true" />
                ) : (
                  <ItemIconImage iconId={option.id} size="tile" />
                )}
                <span className="icon-tile__label">{option.label}</span>
                {checked && <CheckCircleIcon className="icon-tile__check" />}
              </button>
            </Fragment>
          );
        })}
      </div>
      <button type="button" className="button button--secondary" onClick={onBack}>
        戻る
      </button>
    </div>
  );
}
