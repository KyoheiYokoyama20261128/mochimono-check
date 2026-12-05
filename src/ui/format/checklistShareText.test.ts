import { describe, expect, it } from 'vitest';
import { Checklist } from '../../domain/checklist/Checklist';
import { checklistShareText } from './checklistShareText';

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

  it('Item.label を並び順どおりに渡すと、チェックの状態に関係なく同じ文面になる', () => {
    const list = Checklist.create({ id: 'c1', name: '保育園', now })
      .addItem({ id: 'a', name: '着替え', quantity: 3 }, now)
      .addItem({ id: 'b', name: '帽子' }, now)
      .moveItem('b', 0, now);
    const text = (c: Checklist) => checklistShareText(c.name, c.items.map((i) => i.label));
    expect(text(list)).toBe('保育園の持ち物\n・帽子\n・着替え ×3');
    expect(text(list.toggleItem('a', now))).toBe(text(list));
  });
});
