import { describe, expect, it, vi } from 'vitest';
import { ItemSuggestionError } from '../../application/info/ItemSuggestionService';
import { GeminiItemSuggestionGateway, ITEMS_TIMEOUT_MS, toItemsRequest } from './GeminiItemSuggestionGateway';
import { RelayClient } from './RelayClient';

function relay(status: number, body: unknown) {
  const fetch = vi.fn<typeof globalThis.fetch>(async () => new Response(JSON.stringify(body), { status }));
  return { client: new RelayClient({ baseUrl: 'https://relay.example', fetch }), fetch };
}

const ENSOKU = { heading: '遠足', content: 'お弁当・水筒を持たせてください' };

describe('GeminiItemSuggestionGateway（design-advice.md 3.4a・Q-A43）', () => {
  it('送る形は見出しと内容だけ（ほかの値は渡されても送らない）', () => {
    const entry = { ...ENSOKU, id: 'e1', sourceTitle: '12月の園だより', date: '2026-12-10', targets: ['さくら'], createdBy: 'm1' };
    expect(toItemsRequest(entry)).toEqual(ENSOKU);
  });

  it('/v1/items に送り、応答を検証して返す（不正な行は捨てる）', async () => {
    const { client, fetch } = relay(200, {
      items: [
        { name: 'お弁当', quantity: 1 },
        { name: '', quantity: 1 },
        { name: '着替え', quantity: 2 },
      ],
    });
    const gateway = new GeminiItemSuggestionGateway(client);
    expect(await gateway.suggest({ ...ENSOKU, id: 'e1' } as typeof ENSOKU)).toEqual([
      { name: 'お弁当', quantity: 1 },
      { name: '着替え', quantity: 2 },
    ]);
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe('https://relay.example/v1/items');
    expect(JSON.parse(String(init?.body))).toEqual(ENSOKU);
    expect(ITEMS_TIMEOUT_MS).toBe(15_000);
  });

  it('応答の形が違えば ItemSuggestionError(unavailable)', async () => {
    const gateway = new GeminiItemSuggestionGateway(relay(200, { names: ['お弁当'] }).client);
    const error = await gateway.suggest(ENSOKU).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ItemSuggestionError);
    expect(error).toMatchObject({ reason: 'unavailable', detail: 'bad_response' });
  });

  it.each([
    [429, 'limit', '今日は AI で持ち物を探せる回数を使い切りました'],
    [502, 'unavailable', 'AI で持ち物を探せませんでした（原因: gemini_503）'],
    [400, 'unavailable', 'AI で持ち物を探せませんでした（原因: gemini_503）'],
  ] as const)('HTTP %i は ItemSuggestionError(%s)', async (status, reason, message) => {
    const body = { error: { code: 'x', message: 'x', detail: 'gemini_503' } };
    const error = await new GeminiItemSuggestionGateway(relay(status, body).client).suggest(ENSOKU).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ItemSuggestionError);
    expect(error).toMatchObject({ reason, message });
  });

  it('中止は AbortError のまま投げる', async () => {
    const controller = new AbortController();
    controller.abort();
    const error = await new GeminiItemSuggestionGateway(relay(200, { items: [] }).client)
      .suggest(ENSOKU, controller.signal)
      .catch((e: unknown) => e);
    expect(error).not.toBeInstanceOf(ItemSuggestionError);
    expect((error as Error).name).toBe('AbortError');
  });
});
