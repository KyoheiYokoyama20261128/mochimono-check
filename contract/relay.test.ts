import { describe, expect, it } from 'vitest';
import {
  base64Bytes,
  parseAdviceResponse,
  parseExtractResponse,
  parseItemsResponse,
  relayErrorDetail,
  validateAdviceRequest,
  validateExtractRequest,
  validateItemsRequest,
} from './relay';

describe('relayErrorDetail', () => {
  it('原因の印は英数字と _ の 40文字までだけ受け取る', () => {
    expect(relayErrorDetail({ error: { code: 'upstream_error', message: 'x', detail: 'gemini_404' } })).toBe('gemini_404');
    expect(relayErrorDetail({ error: { code: 'x', message: 'y' } })).toBeNull();
    expect(relayErrorDetail({ error: { detail: 'API key not valid' } })).toBeNull();
    expect(relayErrorDetail({ error: { detail: 'a'.repeat(41) } })).toBeNull();
    expect(relayErrorDetail(null)).toBeNull();
  });
});

const template = [{ id: 'note', label: 'ひとこと', instruction: 'x', maxLength: 20 }];

describe('parseAdviceResponse', () => {
  it('欄の文と関連する項目の番号を取り出す（範囲外・重複は捨てて並べ替える）', () => {
    expect(parseAdviceResponse({ sections: { note: ' 雨です。 ' }, relatedEntries: [2, 0, 2, 5, -1, 1.5, 'a'] }, template, 3)).toEqual({
      sections: { note: '雨です。' },
      relatedEntries: [0, 2],
    });
  });

  it.each([
    ['形が違う', null],
    ['欄がない', { sections: {} }],
    ['空', { sections: { note: ' ' } }],
    ['改行', { sections: { note: 'a\nb' } }],
    ['長すぎ', { sections: { note: 'あ'.repeat(21) } }],
  ])('%s は null', (_, v) => {
    expect(parseAdviceResponse(v, template, 0)).toBeNull();
  });

  it('relatedEntries が無ければ空', () => {
    expect(parseAdviceResponse({ sections: { note: 'a' } }, template, 3)?.relatedEntries).toEqual([]);
  });
});

describe('parseExtractResponse', () => {
  it('不正な行は捨て、月がなければ日も捨てる', () => {
    expect(
      parseExtractResponse({
        title: '12月',
        entries: [
          { month: 12, day: 3, heading: '行事', targets: ['さくら', 1], content: '発表会' },
          { month: 13, day: 3, content: 'お知らせ' },
          { heading: 'x' },
          'bad',
        ],
        notes: ' ',
      }),
    ).toEqual({
      title: '12月',
      entries: [
        { month: 12, day: 3, heading: '行事', targets: ['さくら'], content: '発表会' },
        { month: null, day: null, heading: '', targets: [], content: 'お知らせ' },
      ],
      notes: null,
    });
  });

  it('形が違えば null', () => {
    expect(parseExtractResponse({ entries: 'x' })).toBeNull();
  });
});

const adviceRequest = () => ({
  date: '2026-12-02',
  weekday: '水',
  dayLabel: 'tomorrow',
  listName: '保育園',
  isDayOff: false,
  template: [{ id: 'note', label: 'ひとこと', instruction: '短く', maxLength: 100 }],
  audienceKeywords: ['さくら'],
  weather: {
    summary: '晴れ',
    tempMax: 12,
    tempMin: 4,
    precipitationSum: 0,
    precipitationProbabilityMax: null,
    windSpeedMax: 3,
    morning: { temp: 5, precipitation: 0, summary: '晴れ' },
    evening: null,
  },
  entries: [{ heading: '', targets: ['幼児'], content: '上履き', sourceTitle: '園だより' }],
  notices: [{ heading: '避難訓練', content: '未定', sourceTitle: '園だより' }],
});

describe('validateAdviceRequest', () => {
  it('正しい本文はそのまま通す', () => {
    expect(validateAdviceRequest(adviceRequest())).toEqual(adviceRequest());
    const afterDayOff = { ...adviceRequest(), dayLabel: 'afterDayOff' as const };
    expect(validateAdviceRequest(afterDayOff)).toEqual(afterDayOff);
  });

  it('UV 指数・日の入りは無くても null でもよい（Q-A44。古いフロント）', () => {
    const r = adviceRequest();
    const withUv = { ...r, weather: { ...r.weather, uvIndexMax: 6.2, sunset: '16:29' } };
    expect(validateAdviceRequest(withUv)).toEqual(withUv);
    const nulls = { ...r, weather: { ...r.weather, uvIndexMax: null, sunset: null } };
    expect(validateAdviceRequest(nulls)).toEqual(nulls);
  });

  it.each<[string, (r: ReturnType<typeof adviceRequest>) => unknown]>([
    ['欄なし', (r) => ({ ...r, template: [] })],
    ['欄が多すぎ', (r) => ({ ...r, template: Array.from({ length: 6 }, (_, i) => ({ ...r.template[0], id: `s${i}` })) })],
    ['欄の id の形式', (r) => ({ ...r, template: [{ ...r.template[0], id: 'Note!' }] })],
    ['欄の id の重複', (r) => ({ ...r, template: [r.template[0], r.template[0]] })],
    ['maxLength が範囲外', (r) => ({ ...r, template: [{ ...r.template[0], maxLength: 121 }] })],
    ['項目が多すぎ', (r) => ({ ...r, entries: Array.from({ length: 31 }, () => r.entries[0]) })],
    ['内容が長すぎ', (r) => ({ ...r, entries: [{ ...r.entries[0], content: 'あ'.repeat(301) }] })],
    ['天気の数値が文字', (r) => ({ ...r, weather: { ...r.weather, tempMax: '12' } })],
    ['UV 指数が負', (r) => ({ ...r, weather: { ...r.weather, uvIndexMax: -1 } })],
    ['UV 指数が文字', (r) => ({ ...r, weather: { ...r.weather, uvIndexMax: '6' } })],
    ['日の入りが時刻でない', (r) => ({ ...r, weather: { ...r.weather, sunset: '2026-12-02T16:29' } })],
    ['dayLabel', (r) => ({ ...r, dayLabel: 'yesterday' })],
    ['リスト名が空', (r) => ({ ...r, listName: '' })],
  ])('%s は null', (_, change) => {
    expect(validateAdviceRequest(change(adviceRequest()))).toBeNull();
  });
});

describe('validateExtractRequest', () => {
  const base = { title: '12月の園だより', period: { from: '2026-12', to: '2026-12' } };

  it('文字か画像の少なくとも一方（文字のある PDF は両方）', () => {
    expect(validateExtractRequest({ ...base, text: '12/2 上履き', images: null })?.text).toBe('12/2 上履き');
    expect(validateExtractRequest({ ...base, text: null, images: [{ mimeType: 'image/jpeg', data: 'QUJD' }] })?.images).toHaveLength(1);
    expect(validateExtractRequest({ ...base, text: 'a', images: [{ mimeType: 'image/jpeg', data: 'QUJD' }] })).toMatchObject({ text: 'a', images: [{ data: 'QUJD' }] });
    expect(validateExtractRequest({ ...base, text: null, images: null })).toBeNull();
    expect(validateExtractRequest({ ...base, text: '', images: [{ mimeType: 'image/jpeg', data: 'QUJD' }] })).toBeNull();
    expect(validateExtractRequest({ ...base, text: 'a', images: [] })).toBeNull();
  });

  it('上限・形式', () => {
    expect(validateExtractRequest({ ...base, text: 'あ'.repeat(30001), images: null })).toBeNull();
    const img = { mimeType: 'image/jpeg', data: 'QUJD' };
    expect(validateExtractRequest({ ...base, text: null, images: Array.from({ length: 11 }, () => img) })).toBeNull();
    expect(validateExtractRequest({ ...base, text: null, images: [{ mimeType: 'image/gif', data: 'QUJD' }] })).toBeNull();
    expect(validateExtractRequest({ ...base, text: null, images: [{ mimeType: 'image/png', data: 'not base64!' }] })).toBeNull();
    expect(validateExtractRequest({ ...base, period: { from: '2027-01', to: '2026-12' }, text: 'a', images: null })).toBeNull();
    expect(validateExtractRequest({ ...base, title: 'あ'.repeat(41), text: 'a', images: null })).toBeNull();
  });

  it('base64Bytes は元のバイト数', () => {
    expect(base64Bytes('QUJD')).toBe(3);
    expect(base64Bytes('QUI=')).toBe(2);
    expect(base64Bytes('QQ==')).toBe(1);
  });
});

describe('parseItemsResponse', () => {
  it('名前の前後の空白を除き、数量が範囲外なら 1 にする', () => {
    expect(
      parseItemsResponse({
        items: [
          { name: ' お弁当 ', quantity: 1 },
          { name: '着替え', quantity: 2 },
          { name: '水筒', quantity: 0 },
          { name: 'タオル', quantity: 100 },
          { name: '帽子', quantity: 1.5 },
          { name: 'ハンカチ' },
        ],
      }),
    ).toEqual({
      items: [
        { name: 'お弁当', quantity: 1 },
        { name: '着替え', quantity: 2 },
        { name: '水筒', quantity: 1 },
        { name: 'タオル', quantity: 1 },
        { name: '帽子', quantity: 1 },
        { name: 'ハンカチ', quantity: 1 },
      ],
    });
  });

  it('空・改行・30文字を超える名前・形の違う行は捨て、同じ名前は最初の1つだけ', () => {
    expect(
      parseItemsResponse({
        items: [
          { name: ' ', quantity: 1 },
          { name: 'お弁当\nと水筒', quantity: 1 },
          { name: 'あ'.repeat(31), quantity: 1 },
          { name: 'あ'.repeat(30), quantity: 1 },
          { name: 1, quantity: 1 },
          'お弁当',
          { name: '水筒', quantity: 1 },
          { name: ' 水筒', quantity: 2 },
        ],
      }),
    ).toEqual({
      items: [
        { name: 'あ'.repeat(30), quantity: 1 },
        { name: '水筒', quantity: 1 },
      ],
    });
  });

  it('10件まで', () => {
    const items = Array.from({ length: 12 }, (_, i) => ({ name: `持ち物${i}`, quantity: 1 }));
    expect(parseItemsResponse({ items })?.items).toHaveLength(10);
  });

  it('持ち物が無ければ空。items が配列でなければ null', () => {
    expect(parseItemsResponse({ items: [] })).toEqual({ items: [] });
    expect(parseItemsResponse({})).toBeNull();
    expect(parseItemsResponse({ items: 'お弁当' })).toBeNull();
    expect(parseItemsResponse(null)).toBeNull();
  });
});

describe('validateItemsRequest', () => {
  it('見出しと内容だけを取り出す（ほかの値は捨てる）', () => {
    expect(validateItemsRequest({ heading: '遠足', content: 'お弁当を持たせてください', id: 'x' })).toEqual({
      heading: '遠足',
      content: 'お弁当を持たせてください',
    });
    expect(validateItemsRequest({ heading: '', content: 'お弁当' })).toEqual({ heading: '', content: 'お弁当' });
  });

  it.each([
    ['形が違う', null],
    ['見出しがない', { content: 'お弁当' }],
    ['内容が空', { heading: '', content: '' }],
    ['内容が空白だけ', { heading: '', content: '  ' }],
    ['見出しが長すぎ', { heading: 'あ'.repeat(31), content: 'お弁当' }],
    ['内容が長すぎ', { heading: '', content: 'あ'.repeat(301) }],
  ])('%s は null', (_, v) => {
    expect(validateItemsRequest(v)).toBeNull();
  });

  it('上限ちょうどは通す', () => {
    expect(validateItemsRequest({ heading: 'あ'.repeat(30), content: 'あ'.repeat(300) })).not.toBeNull();
  });
});
