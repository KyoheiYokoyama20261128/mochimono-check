import { describe, expect, it } from 'vitest';
import { Checklist } from '../../domain/checklist/Checklist';
import { LocalDate } from '../../domain/shared/LocalDate';
import { checklistShareText, shareLabel } from './checklistShareText';

const now = new Date('2026-12-05T12:00:00Z');

describe('checklistShareText（design.md 5.8）', () => {
  it('1行目にリスト名、続けて持ち物を1行ずつ（数量が2以上なら ×n）', () => {
    expect(checklistShareText('保育園', ['着替え ×3', '連絡帳', 'タオル ×2'])).toBe(
      '保育園の持ち物\n・着替え ×3\n・連絡帳\n・タオル ×2',
    );
  });

  it('1件だけ', () => {
    expect(checklistShareText('スイミング', ['水着'])).toBe('スイミングの持ち物\n・水着');
  });

  it('shareLabel を並び順どおりに渡すと、チェックの状態に関係なく同じ文面になる', () => {
    const list = Checklist.create({ id: 'c1', name: '保育園', now })
      .addItem({ id: 'a', name: '着替え', quantity: 3 }, now)
      .addItem({ id: 'b', name: '帽子' }, now)
      .moveItem('b', 0, now);
    const text = (c: Checklist) => checklistShareText(c.name, c.items.map(shareLabel));
    expect(text(list)).toBe('保育園の持ち物\n・帽子\n・着替え ×3');
    expect(text(list.toggleItem('a', now))).toBe(text(list));
  });

  it('曜日付きの持ち物は「（月曜）」「（平日）」「（月・木）」を付ける（5.9）', () => {
    const list = Checklist.create({ id: 'c1', name: '保育園', now })
      .addItem({ id: 'a', name: 'シーツ', weekdays: [1] }, now)
      .addItem({ id: 'b', name: '体操服', quantity: 2, weekdays: [1, 4] }, now)
      .addItem({ id: 'c', name: '連絡帳', weekdays: [1, 2, 3, 4, 5] }, now)
      .addItem({ id: 'd', name: '帽子' }, now);
    expect(checklistShareText(list.name, list.items.map(shareLabel))).toBe(
      '保育園の持ち物\n・シーツ（月曜）\n・体操服 ×2（月・木）\n・連絡帳（平日）\n・帽子',
    );
  });

  it('今回だけの持ち物は「（12/10だけ）」を付け、currentItems で終わったものを除ける（5.10）', () => {
    const list = Checklist.create({ id: 'c1', name: '保育園', now })
      .addItem({ id: 'a', name: '着替え', quantity: 3 }, now)
      .addItem({ id: 'b', name: 'お弁当', onlyOn: LocalDate.of(2026, 12, 10) }, now)
      .addItem({ id: 'c', name: '絵の具', onlyOn: LocalDate.of(2026, 12, 4) }, now);
    const items = list.currentItems(LocalDate.of(2026, 12, 5));
    expect(checklistShareText(list.name, items.map(shareLabel))).toBe(
      '保育園の持ち物\n・着替え ×3\n・お弁当（12/10だけ）',
    );
  });
});
