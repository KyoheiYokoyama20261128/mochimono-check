import { describe, expect, it, vi } from 'vitest';
import { ADVICE_TEMPLATE } from '../../config/adviceTemplate';
import { AdviceTemplate } from '../../domain/advice/AdviceTemplate';
import { RuleBasedAdvisor } from '../../domain/advice/RuleBasedAdvisor';
import { context } from '../../domain/advice/testHelpers';
import { AdvisorError, type WeatherAdvisor } from '../../domain/advice/WeatherAdvisor';
import { FallbackAdvisor } from './FallbackAdvisor';

const template = AdviceTemplate.of(ADVICE_TEMPLATE);
const quiet = { warn: vi.fn() };
const primary = (impl: WeatherAdvisor['advise']): WeatherAdvisor => ({ advise: vi.fn(impl) });

describe('FallbackAdvisor', () => {
  it('主が成功すれば gemini', async () => {
    const p = primary(async () => ({ texts: { note: 'AIのひとこと' }, relatedEntryIndexes: [] }));
    const r = await new FallbackAdvisor(p, new RuleBasedAdvisor(), quiet).advise(context(), template, true);
    expect(r).toEqual({ output: { texts: { note: 'AIのひとこと' }, relatedEntryIndexes: [] }, source: 'gemini', fallbackReason: null });
  });

  it('主が無い・useAi が false ならルール（理由なし）で、主は呼ばない', async () => {
    expect((await new FallbackAdvisor(null, new RuleBasedAdvisor()).advise(context(), template, true)).source).toBe('rule');
    const p = primary(async () => ({ texts: { note: 'x' }, relatedEntryIndexes: [] }));
    const r = await new FallbackAdvisor(p, new RuleBasedAdvisor()).advise(context(), template, false);
    expect(r.source).toBe('rule');
    expect(r.fallbackReason).toBeNull();
    expect(p.advise).not.toHaveBeenCalled();
  });

  it.each([
    ['上限', () => Promise.reject(new AdvisorError('limit')), 'limit'],
    ['例外', () => Promise.reject(new Error('timeout')), 'unavailable'],
    ['欄が足りない', async () => ({ texts: {}, relatedEntryIndexes: [] }), 'invalid'],
    ['長すぎる', async () => ({ texts: { note: 'あ'.repeat(101) }, relatedEntryIndexes: [] }), 'invalid'],
  ])('%s → ルールと理由', async (_, impl, reason) => {
    const r = await new FallbackAdvisor(primary(impl as WeatherAdvisor['advise']), new RuleBasedAdvisor(), quiet).advise(
      context(),
      template,
      true,
    );
    expect(r.source).toBe('rule');
    expect(r.fallbackReason).toBe(reason);
    expect(r.output.texts.note).toContain('最高15℃');
  });
});
