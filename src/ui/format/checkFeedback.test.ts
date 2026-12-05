import { describe, expect, it } from 'vitest';
import { Checklist } from '../../domain/checklist/Checklist';
import { LocalDate } from '../../domain/shared/LocalDate';
import { checkFeedback } from './checkFeedback';

const t0 = new Date('2026-11-29T07:00:00.000Z');
const at = (minutes: number) => new Date(t0.getTime() + minutes * 60_000);
/** 対象日（2026-11-30 は月曜） */
const DAY = LocalDate.of(2026, 11, 30);

/** 「着替え ×3」「連絡帳」「水筒」のリスト */
function list(): Checklist {
  return Checklist.create({ id: 'c1', name: '保育園', now: t0 })
    .addItem({ id: 'clothes', name: '着替え', quantity: 3 }, t0)
    .addItem({ id: 'note', name: '連絡帳' }, t0)
    .addItem({ id: 'bottle', name: '水筒' }, t0);
}

describe('checkFeedback', () => {
  it('チェックが付いたら check', () => {
    const before = list();
    const after = before.toggleItem('note', at(1));
    expect(checkFeedback(before, after, 'note', DAY)).toBe('check');
  });

  it('数量付きの持ち物も1タップで check', () => {
    const before = list();
    const after = before.toggleItem('clothes', at(1));
    expect(checkFeedback(before, after, 'clothes', DAY)).toBe('check');
  });

  it('最後の1つで準備OKになったら ready（check の代わり）', () => {
    const before = list().toggleItem('clothes', at(1)).toggleItem('note', at(2));
    const after = before.toggleItem('bottle', at(3));
    expect(after.isReady(DAY)).toBe(true);
    expect(checkFeedback(before, after, 'bottle', DAY)).toBe('ready');
  });

  it('最後の1つが数量付きでも ready', () => {
    const before = list().toggleItem('note', at(1)).toggleItem('bottle', at(2));
    expect(checkFeedback(before, before.toggleItem('clothes', at(3)), 'clothes', DAY)).toBe('ready');
  });

  it('持ち物が1つだけのリストは最初のチェックで ready', () => {
    const before = Checklist.create({ id: 'c2', name: '公園', now: t0 }).addItem({ id: 'hat', name: '帽子' }, t0);
    expect(checkFeedback(before, before.toggleItem('hat', at(1)), 'hat', DAY)).toBe('ready');
  });

  it('外したら null（準備OKから外しても）', () => {
    const ready = list().toggleItem('clothes', at(1)).toggleItem('note', at(2)).toggleItem('bottle', at(3));
    expect(checkFeedback(ready, ready.toggleItem('note', at(4)), 'note', DAY)).toBeNull();
    const one = list().toggleItem('note', at(1));
    expect(checkFeedback(one, one.toggleItem('note', at(2)), 'note', DAY)).toBeNull();
  });

  it('画面が古く before がすでに準備OKなら、チェックが付いても check（ready は false → true のときだけ）', () => {
    // 画面では準備OKに見えていたが、相手がリセットしていた（まだ届いていない）。自分のタップでチェックが付き直す
    const hatList = Checklist.create({ id: 'c2', name: '公園', now: t0 }).addItem({ id: 'hat', name: '帽子' }, t0);
    const staleReady = hatList.toggleItem('hat', at(1));
    const fresh = staleReady.reset(at(2));
    const after = fresh.toggleItem('hat', at(3));
    expect(checkFeedback(staleReady, after, 'hat', DAY)).toBe('check');
  });

  it('画面が古くても、保存後の after で外れていれば null', () => {
    // 画面では未チェックだが、相手がすでにチェックしていたので toggle で外れた
    const stale = list();
    const fresh = stale.toggleItem('note', at(1), 'partner');
    const after = fresh.toggleItem('note', at(2));
    expect(checkFeedback(stale, after, 'note', DAY)).toBeNull();
  });

  it('画面が古くても、after で準備OKになり before が準備OKでなければ ready', () => {
    // 相手が連絡帳と水筒をチェックしていた（画面にはまだ届いていない）。自分は着替えをチェック
    const stale = list();
    const fresh = stale.toggleItem('note', at(1), 'partner').toggleItem('bottle', at(2), 'partner');
    expect(checkFeedback(stale, fresh.toggleItem('clothes', at(3)), 'clothes', DAY)).toBe('ready');
  });

  it('曜日ごとの持ち物（5.9）: 対象日に使わない持ち物は未チェックでも準備OKになる。使わない持ち物のチェックでは ready にならない', () => {
    const TUE = LocalDate.of(2026, 12, 1);
    // 「シーツ」は月曜だけ
    const weekly = list().addItem({ id: 'sheets', name: 'シーツ', weekdays: [1] }, t0);
    const before = weekly.toggleItem('clothes', at(1)).toggleItem('note', at(2));
    expect(checkFeedback(before, before.toggleItem('bottle', at(3)), 'bottle', TUE)).toBe('ready');
    expect(checkFeedback(before, before.toggleItem('bottle', at(3)), 'bottle', DAY)).toBe('check');
    const allNeeded = before.toggleItem('bottle', at(3));
    expect(checkFeedback(allNeeded, allNeeded.toggleItem('sheets', at(4)), 'sheets', TUE)).toBe('check');
    expect(checkFeedback(allNeeded, allNeeded.toggleItem('sheets', at(4)), 'sheets', DAY)).toBe('ready');
  });

  it('after に持ち物が無ければ null', () => {
    const before = list();
    const after = before.removeItem('note', at(1));
    expect(checkFeedback(before, after, 'note', DAY)).toBeNull();
  });
});
