import type { Checklist } from '../../domain/checklist/Checklist';

/**
 * リスト名のボタンを並べて、リストごとにオン・オフする（Q-A29。自分向けの語・資料の「使うリスト」）。
 * オンは色に加えて ✓ でも示す
 */
export function ListToggles({
  label,
  lists,
  isOn,
  onToggle,
}: {
  /** グループの読み上げ名（例「『さくら』を使うリスト」） */
  label: string;
  lists: readonly Checklist[];
  isOn: (listId: string) => boolean;
  onToggle: (listId: string, on: boolean) => void;
}) {
  return (
    <div className="list-toggles" role="group" aria-label={label}>
      {lists.map((l) => {
        const on = isOn(l.id);
        return (
          <button
            key={l.id}
            type="button"
            className={`list-toggle${on ? ' list-toggle--on' : ''}`}
            aria-pressed={on}
            onClick={() => onToggle(l.id, !on)}
          >
            <span className="list-toggle__mark" aria-hidden="true">
              {on ? '✓' : ''}
            </span>
            {l.name}
          </button>
        );
      })}
    </div>
  );
}
