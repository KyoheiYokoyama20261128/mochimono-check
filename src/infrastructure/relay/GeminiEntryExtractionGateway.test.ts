import { describe, expect, it } from 'vitest';
import { ExtractionError } from '../../application/info/importErrors';
import { DEC, FY2026 } from '../../domain/info/infoTestHelpers';
import { GeminiEntryExtractionGateway, toExtractRequest } from './GeminiEntryExtractionGateway';
import { RelayClient } from './RelayClient';

const respond = (status: number, body: unknown) =>
  new RelayClient({ baseUrl: 'https://relay.example', fetch: async () => new Response(JSON.stringify(body), { status }) });

describe('GeminiEntryExtractionGateway', () => {
  it('送る形（年月は YYYY-MM）', () => {
    expect(toExtractRequest({ title: '年間予定', period: FY2026, text: 'x', images: null })).toEqual({
      title: '年間予定',
      period: { from: '2026-04', to: '2027-03' },
      text: 'x',
      images: null,
    });
  });

  it('応答を検証して返す（不正な行は捨てる）', async () => {
    const gateway = new GeminiEntryExtractionGateway(
      respond(200, { title: 't', entries: [{ month: 12, day: 2, heading: '', targets: [], content: 'a' }, { month: 13 }], notes: '' }),
    );
    expect(await gateway.extract({ title: '', period: DEC, text: 'x', images: null })).toEqual({
      title: 't',
      entries: [{ month: 12, day: 2, heading: '', targets: [], content: 'a' }],
      notes: null,
    });
  });

  it.each([
    [429, 'limit', '今日はこれ以上読み取れません'],
    [413, 'tooLarge', '分けて登録してください'],
    [502, 'unavailable', '時間をおいて'],
    [400, 'invalid', '資料を確かめて'],
  ] as const)('HTTP %i は ExtractionError(%s)', async (status, reason, message) => {
    const gateway = new GeminiEntryExtractionGateway(respond(status, {}));
    const error = await gateway.extract({ title: '', period: DEC, text: 'x', images: null }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ExtractionError);
    expect(error).toMatchObject({ reason });
    expect((error as Error).message).toContain(message);
  });

  it('失敗の文の後ろに原因の印を付ける（上限・大きすぎには付けない）', async () => {
    const gateway = new GeminiEntryExtractionGateway(respond(502, { error: { code: 'upstream_error', message: 'x', detail: 'gemini_404' } }));
    const error = await gateway.extract({ title: '', period: DEC, text: 'x', images: null }).catch((e: unknown) => e);
    expect((error as Error).message).toBe('読み取りに失敗しました。時間をおいてもう一度お試しください（原因: gemini_404）');
    const limit = await new GeminiEntryExtractionGateway(respond(429, {})).extract({ title: '', period: DEC, text: 'x', images: null }).catch((e: unknown) => e);
    expect((limit as Error).message).toBe('今日はこれ以上読み取れません。明日もう一度お試しください');
  });

  it('応答の形が違えば unavailable', async () => {
    const gateway = new GeminiEntryExtractionGateway(respond(200, { title: 't' }));
    await expect(gateway.extract({ title: '', period: DEC, text: 'x', images: null })).rejects.toMatchObject({ reason: 'unavailable' });
  });
});
