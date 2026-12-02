/// <reference types="node" />
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { pdfReadMode, type PdfReadMode } from '../../domain/info/importRules';
import { pageTextsOf, pdfAssetOptions, type PdfDocument } from './PdfJsReader';

/**
 * 実物の資料（tests/fixtures/*.pdf。コミットしない）を使う通しのテスト（design-advice.md 6.4）。
 * 同じ名前の *.expected.json（{ mode, pages, contains }）があるものだけ確かめる。無ければスキップ
 */
const FIXTURES = join(process.cwd(), 'tests', 'fixtures');
const cases = existsSync(FIXTURES)
  ? readdirSync(FIXTURES)
      .filter((f) => f.endsWith('.pdf') && existsSync(join(FIXTURES, f.replace(/\.pdf$/u, '.expected.json'))))
      .sort()
  : [];

interface Expected {
  mode: PdfReadMode;
  pages: number;
  contains?: string[];
}

describe.skipIf(cases.length === 0)('PdfJsReader（実物の資料）', () => {
  it.each(cases)('%s', async (file) => {
    // Node では legacy 版を使う（ブラウザでは PdfJsReader が通常版を動的 import する）
    const lib = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const expected = JSON.parse(readFileSync(join(FIXTURES, file.replace(/\.pdf$/u, '.expected.json')), 'utf8')) as Expected;
    const assets = `${join(process.cwd(), 'node_modules', 'pdfjs-dist')}/`;
    const doc = (await lib.getDocument({ data: new Uint8Array(readFileSync(join(FIXTURES, file))), ...pdfAssetOptions(assets) })
      .promise) as unknown as PdfDocument;
    try {
      const texts = await pageTextsOf(doc);
      expect(texts).toHaveLength(expected.pages);
      expect(pdfReadMode(texts)).toBe(expected.mode);
      for (const s of expected.contains ?? []) expect(texts.join('\n')).toContain(s);
    } finally {
      await doc.loadingTask.destroy();
    }
  }, 30_000);
});
