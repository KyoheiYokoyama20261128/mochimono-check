import { describe, expect, it, vi } from 'vitest';
import { ADVICE_TEMPLATE } from '../../config/adviceTemplate';
import { AdviceTemplate } from '../../domain/advice/AdviceTemplate';
import { context, entry } from '../../domain/advice/testHelpers';
import { AdvisorError } from '../../domain/advice/WeatherAdvisor';
import { GeminiAdvisor } from './GeminiAdvisor';
import { RelayClient } from './RelayClient';

const template = AdviceTemplate.of(ADVICE_TEMPLATE);

function advisor(status: number, body: unknown) {
  const fetch = vi.fn(async () => new Response(JSON.stringify(body), { status }));
  return { fetch, advisor: new GeminiAdvisor(new RelayClient({ baseUrl: 'https://relay.example', fetch })) };
}

describe('GeminiAdvisor', () => {
  it('toExternalPayload を送り、欄の文と関連する項目を返す', async () => {
    const ctx = context({ entries: [entry('上履き'), entry('スイミングは休講')] });
    const { fetch, advisor: a } = advisor(200, { sections: { note: '上履きを持ち帰る日です' }, relatedEntries: [0, 7] });
    expect(await a.advise(ctx, template)).toEqual({ texts: { note: '上履きを持ち帰る日です' }, relatedEntryIndexes: [0] });
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://relay.example/v1/advice');
    expect(JSON.parse(String(init.body))).toEqual(ctx.toExternalPayload(template));
  });

  it.each([
    [429, {}, 'limit'],
    [400, {}, 'invalid'],
    [502, {}, 'unavailable'],
    [200, { sections: {} }, 'invalid'],
    [200, { sections: { note: 'あ'.repeat(101) } }, 'invalid'],
  ] as const)('HTTP %i %j は AdvisorError(%s)', async (status, body, reason) => {
    const { advisor: a } = advisor(status, body);
    const error = await a.advise(context(), template).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AdvisorError);
    expect(error).toMatchObject({ reason });
  });
});
