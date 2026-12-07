import { describe, expect, it, vi } from 'vitest';
import { ItemSuggestionError, ItemSuggestionService, type ItemSuggestionGateway } from './ItemSuggestionService';

const ENSOKU = { heading: '遠足', content: 'お弁当・水筒を持たせてください' };

function fakeGateway(answer: () => Promise<readonly { name: string; quantity: number }[]>) {
  const suggest = vi.fn<ItemSuggestionGateway['suggest']>(answer);
  return { gateway: { suggest } satisfies ItemSuggestionGateway, suggest };
}

describe('ItemSuggestionService（design-advice.md 1.2・Q-A43）', () => {
  it('gateway の答えをドメインでそろえて返す（表記ゆれ・長すぎ・数量）', async () => {
    const { gateway, suggest } = fakeGateway(async () => [
      { name: ' お弁当 ', quantity: 1 },
      { name: 'すいとう', quantity: 0 },
      { name: 'スイトウ', quantity: 1 },
      { name: 'あ'.repeat(31), quantity: 1 },
    ]);
    const service = new ItemSuggestionService(gateway);
    expect(service.available).toBe(true);
    const signal = new AbortController().signal;
    expect(await service.suggest(ENSOKU, signal)).toEqual([
      { name: 'お弁当', quantity: 1 },
      { name: 'すいとう', quantity: 1 },
    ]);
    expect(suggest).toHaveBeenCalledWith(ENSOKU, signal);
  });

  it('同じ見出し・内容は2回目に gateway を呼ばない（見出しが違えば呼ぶ）', async () => {
    const { gateway, suggest } = fakeGateway(async () => [{ name: 'お弁当', quantity: 1 }]);
    const service = new ItemSuggestionService(gateway);
    const first = await service.suggest(ENSOKU);
    expect(await service.suggest({ ...ENSOKU })).toBe(first);
    expect(suggest).toHaveBeenCalledTimes(1);
    await service.suggest({ ...ENSOKU, heading: '' });
    expect(suggest).toHaveBeenCalledTimes(2);
  });

  it('覚えるのは直近の件数まで（古いものから捨てる。使ったものは新しくなる）', async () => {
    const { gateway, suggest } = fakeGateway(async () => []);
    const service = new ItemSuggestionService(gateway, 2);
    const a = { heading: '', content: 'a' };
    const b = { heading: '', content: 'b' };
    const c = { heading: '', content: 'c' };
    await service.suggest(a);
    await service.suggest(b);
    await service.suggest(a); // a が新しくなる
    await service.suggest(c); // b が捨てられる
    expect(suggest).toHaveBeenCalledTimes(3);
    await service.suggest(a);
    expect(suggest).toHaveBeenCalledTimes(3);
    await service.suggest(b);
    expect(suggest).toHaveBeenCalledTimes(4);
  });

  it('失敗は覚えない（次はもう一度 gateway を呼ぶ）', async () => {
    let fail = true;
    const { gateway, suggest } = fakeGateway(async () => {
      if (fail) throw new ItemSuggestionError('unavailable', undefined, 'gemini_503');
      return [{ name: 'お弁当', quantity: 1 }];
    });
    const service = new ItemSuggestionService(gateway);
    await expect(service.suggest(ENSOKU)).rejects.toThrow('AI で持ち物を探せませんでした（原因: gemini_503）');
    fail = false;
    expect(await service.suggest(ENSOKU)).toEqual([{ name: 'お弁当', quantity: 1 }]);
    expect(suggest).toHaveBeenCalledTimes(2);
  });

  it('gateway が無ければ available が false で、suggest は失敗する', async () => {
    const service = new ItemSuggestionService(null);
    expect(service.available).toBe(false);
    await expect(service.suggest(ENSOKU)).rejects.toBeInstanceOf(ItemSuggestionError);
  });

  it('上限の文言', () => {
    expect(new ItemSuggestionError('limit').message).toBe('今日は AI で持ち物を探せる回数を使い切りました');
    expect(new ItemSuggestionError('unavailable').message).toBe('AI で持ち物を探せませんでした');
  });
});
