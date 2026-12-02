/** pdf.js の文字の断片（位置は PDF の座標。y は下から上） */
export interface PositionedText {
  str: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** この高さの割合以上 y が離れていたら別の行 */
const SAME_ROW_RATIO = 0.5;
/** 文字の高さの 0.6 倍以上離れていたら表の別の欄とみなしてタブ（表の欄の間は狭いことが多い） */
const TAB_GAP_RATIO = 0.6;
/** 少し離れていたら空白 */
const SPACE_GAP_RATIO = 0.25;

/**
 * 文字の断片を、位置から行ごとに並べ直す（表の形を保つため。design-advice.md 1.2）。
 * 上の行から、行の中は左から。離れた文字のあいだはタブで区切る
 */
export function layoutRows(items: readonly PositionedText[]): string {
  const parts = items.filter((i) => i.str.trim().length > 0 && Number.isFinite(i.x) && Number.isFinite(i.y));
  const sorted = [...parts].sort((a, b) => b.y - a.y || a.x - b.x);
  const rows: { y: number; height: number; items: PositionedText[] }[] = [];
  for (const item of sorted) {
    const h = item.height > 0 ? item.height : 10;
    const row = rows.find((r) => Math.abs(r.y - item.y) <= Math.max(r.height, h) * SAME_ROW_RATIO);
    if (row === undefined) rows.push({ y: item.y, height: h, items: [item] });
    else row.items.push(item);
  }
  rows.sort((a, b) => b.y - a.y);
  return rows
    .map((row) => {
      const cells = [...row.items].sort((a, b) => a.x - b.x);
      let line = '';
      let end: number | null = null;
      for (const c of cells) {
        if (end !== null) {
          const gap = c.x - end;
          const h = Math.max(row.height, c.height);
          if (gap >= h * TAB_GAP_RATIO) line += '\t';
          else if (gap >= h * SPACE_GAP_RATIO && !line.endsWith(' ')) line += ' ';
        }
        line += c.str;
        end = Math.max(end ?? -Infinity, c.x + c.width);
      }
      return line.replace(/[ \u3000]+$/u, '');
    })
    .join('\n');
}
