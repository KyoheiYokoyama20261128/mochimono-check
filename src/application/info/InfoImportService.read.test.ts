import { describe, expect, it } from 'vitest';
import type { ExtractResponsePayload } from '../../../contract/relay';
import { DATE_WARNING } from '../../domain/info/entryDrafts';
import { d, DEC, FY2026, sourceEntry } from '../../domain/info/infoTestHelpers';
import { InMemoryInfoRepository } from '../../infrastructure/repository/InMemoryInfoRepository';
import { FixedClock, SequentialIdGenerator } from '../../testing/fakes';
import { NO_CURRENT_MEMBER } from '../CurrentMemberProvider';
import type { EntryExtractionGateway, ExtractionInput } from './EntryExtractionGateway';
import type { ImagePreparer, PreparedImage } from './ImagePreparer';
import { ImportTooLargeError } from './importErrors';
import { InfoImportService, NO_ENTRIES_NOTE } from './InfoImportService';
import type { PdfReader } from './PdfReader';

class FakeExtraction implements EntryExtractionGateway {
  readonly calls: ExtractionInput[] = [];
  constructor(private readonly result: ExtractResponsePayload) {}
  async extract(input: ExtractionInput): Promise<ExtractResponsePayload> {
    this.calls.push(input);
    return this.result;
  }
}

class FakePdf implements PdfReader {
  rendered = 0;
  renderError: Error | null = null;
  constructor(private readonly pages: string[]) {}
  async readPageTexts(): Promise<string[]> {
    return this.pages;
  }
  async renderPages(_pdf: ArrayBuffer, maxPages: number): Promise<PreparedImage[]> {
    this.rendered += 1;
    if (this.renderError !== null) throw this.renderError;
    return this.pages.slice(0, maxPages).map((_, i) => ({ mimeType: 'image/jpeg', data: `page${i}` }));
  }
}

class FakeImages implements ImagePreparer {
  async prepare(image: Blob): Promise<PreparedImage> {
    return { mimeType: 'image/jpeg', data: `img${image.size}` };
  }
}

const EXTRACTED: ExtractResponsePayload = {
  title: '12月の園だより（AI）',
  entries: [
    { month: 12, day: 2, heading: '', targets: ['幼児'], content: '上履きを持ち帰ります' },
    { month: 12, day: 31, heading: '', targets: [], content: '大みそか' },
    { month: 1, day: 5, heading: '', targets: [], content: '期間外の日付' },
    { month: 12, day: null, heading: '避難訓練', targets: [], content: '日にちは未定です' },
  ],
  notes: '2ページ目は読めませんでした',
};

function setup(opts: { pages?: string[]; result?: ExtractResponsePayload; reading?: boolean } = {}) {
  const repository = new InMemoryInfoRepository();
  const extraction = new FakeExtraction(opts.result ?? EXTRACTED);
  const pdf = new FakePdf(opts.pages ?? ['あ'.repeat(60)]);
  const service = new InfoImportService({
    repository,
    clock: new FixedClock(new Date('2026-11-30T03:00:00Z')),
    ids: new SequentialIdGenerator(),
    member: NO_CURRENT_MEMBER,
    reading: opts.reading === false ? null : { extraction, pdf, images: new FakeImages() },
  });
  return { repository, extraction, pdf, service };
}

const PDF = new ArrayBuffer(8);

describe('InfoImportService の読み取り', () => {
  it('文字のある PDF は文字とページ画像で送り、年は対象期間から決め、注意のある行を上に', async () => {
    const { extraction, pdf, service } = setup({ pages: ['あ'.repeat(60), 'い'.repeat(60)] });
    const draft = await service.readPdf(PDF, '園だより.pdf', { period: DEC });
    expect(pdf.rendered).toBe(1);
    expect(extraction.calls[0]).toMatchObject({ title: '', images: [{ data: 'page0' }, { data: 'page1' }] });
    expect(extraction.calls[0]?.text).toContain('--- 2ページ ---');
    expect(draft).toMatchObject({ sourceId: null, method: 'pdf', fileName: '園だより.pdf', title: '12月の園だより（AI）', notes: '2ページ目は読めませんでした' });
    expect(draft.entries.map((e) => [e.date?.toString() ?? e.month?.toString() ?? null, e.content, e.warning])).toEqual([
      [null, '期間外の日付', DATE_WARNING],
      ['2026-12-02', '上履きを持ち帰ります', null],
      ['2026-12-31', '大みそか', null],
      ['2026-12', '日にちは未定です', null],
    ]);
  });

  it('年度の資料は 1月を翌年にする', async () => {
    const { service } = setup();
    const draft = await service.readPdf(PDF, 'a.pdf', { period: FY2026 });
    expect(draft.entries.find((e) => e.content === '期間外の日付')?.date?.toString()).toBe('2027-01-05');
  });

  it('文字のある PDF が 10ページを超えたら文字だけで送る', async () => {
    const { extraction, pdf, service } = setup({ pages: Array.from({ length: 11 }, () => 'あ'.repeat(60)) });
    await service.readPdf(PDF, 'long.pdf', { period: DEC });
    expect(pdf.rendered).toBe(0);
    expect(extraction.calls[0]).toMatchObject({ images: null });
    expect(extraction.calls[0]?.text).toContain('--- 11ページ ---');
  });

  it('文字のある PDF でページ画像が作れなければ文字だけで送る', async () => {
    const { extraction, pdf, service } = setup();
    pdf.renderError = new Error('canvas が使えません');
    await service.readPdf(PDF, 'a.pdf', { period: DEC });
    expect(pdf.rendered).toBe(1);
    expect(extraction.calls[0]).toMatchObject({ images: null });
    expect(extraction.calls[0]?.text).toBe('あ'.repeat(60));
  });

  it('文字のある PDF のページ画像を作っている間に中止したら送らない', async () => {
    const { extraction, pdf, service } = setup();
    pdf.renderError = new DOMException('中止', 'AbortError');
    await expect(service.readPdf(PDF, 'a.pdf', { period: DEC })).rejects.toMatchObject({ name: 'AbortError' });
    expect(extraction.calls).toHaveLength(0);
  });

  it('文字の少ない PDF はページ画像で送る。10ページを超えたら送らない', async () => {
    const scan = setup({ pages: ['', '1', ''] });
    await scan.service.readPdf(PDF, 'scan.pdf', { period: DEC, title: ' 入力した題名 ' });
    expect(scan.pdf.rendered).toBe(1);
    expect(scan.extraction.calls[0]).toMatchObject({ title: '入力した題名', text: null });
    expect(scan.extraction.calls[0]?.images).toHaveLength(3);

    await expect(scan.service.readPdf(new ArrayBuffer(20 * 1024 * 1024 + 1), 'huge.pdf', { period: DEC })).rejects.toThrow('20MBまで');

    const big = setup({ pages: Array.from({ length: 11 }, () => '') });
    await expect(big.service.readPdf(PDF, 'big.pdf', { period: DEC })).rejects.toBeInstanceOf(ImportTooLargeError);
    expect(big.extraction.calls).toHaveLength(0);
  });

  it('文字が 30,000文字を超えたら送らない', async () => {
    const { extraction, service } = setup();
    await expect(service.readText('あ'.repeat(30001), { period: DEC })).rejects.toBeInstanceOf(ImportTooLargeError);
    await expect(service.readText('   ', { period: DEC })).rejects.toThrow('文字がありません');
    expect(extraction.calls).toHaveLength(0);
    const draft = await service.readText('  12/2 上履き  ', { period: DEC, title: '手紙' });
    expect(extraction.calls[0]?.text).toBe('12/2 上履き');
    expect(draft).toMatchObject({ method: 'text', title: '手紙', fileName: null });
  });

  it('画像は1枚ずつ縮小して送る。10枚まで', async () => {
    const { extraction, service } = setup();
    const draft = await service.readImages([new File(['abc'], 'photo.jpg'), new Blob(['de'])], { period: DEC });
    expect(extraction.calls[0]?.images).toEqual([
      { mimeType: 'image/jpeg', data: 'img3' },
      { mimeType: 'image/jpeg', data: 'img2' },
    ]);
    expect(draft).toMatchObject({ method: 'image', fileName: null });
    const one = await service.readImages([new File(['abc'], 'photo.jpg')], { period: DEC });
    expect(one.fileName).toBe('photo.jpg');
    await expect(service.readImages(Array.from({ length: 11 }, () => new Blob(['x'])), { period: DEC })).rejects.toBeInstanceOf(ImportTooLargeError);
    await expect(service.readImages([], { period: DEC })).rejects.toThrow('画像を選んでください');
  });

  it('読み取れた項目が無ければ空の行1つと注意', async () => {
    const { service } = setup({ result: { title: '', entries: [], notes: null } });
    const draft = await service.readText('なにか', { period: DEC });
    expect(draft.entries).toHaveLength(1);
    expect(draft.notes).toBe(NO_ENTRIES_NOTE);
    expect(draft.title).toBe('');
  });

  it('差し替え: 読み直した結果で保存しても id・作成者は保たれ、項目は入れ替わる', async () => {
    const { repository, service } = setup();
    await repository.saveSource(sourceEntry('s1', [{ id: 'old', content: '古い内容', date: d('2026-12-01') }], { actor: 'm1' }));
    const draft = await service.readText('新しい資料', { period: DEC, title: '12月の園だより', replacingSourceId: 's1' });
    expect(draft.sourceId).toBe('s1');
    // 保存するまでは元の資料は変わらない
    expect((await repository.load()).entriesOf('s1').map((e) => e.content)).toEqual(['古い内容']);
    const valid = draft.entries.filter((e) => e.warning === null);
    const saved = await service.save({ ...draft, entries: valid });
    expect(saved.id).toBe('s1');
    expect(saved.source.createdBy).toBe('m1');
    expect(saved.source.method).toBe('text');
    expect((await repository.load()).entriesOf('s1').map((e) => e.content)).toEqual(['上履きを持ち帰ります', '大みそか', '日にちは未定です']);
  });

  it('中継サーバーが無ければ読み取りは使えない', async () => {
    const { service } = setup({ reading: false });
    expect(service.canRead).toBe(false);
    await expect(service.readText('a', { period: DEC })).rejects.toThrow('手入力');
  });

  it('中止したら送らない', async () => {
    const { extraction, service } = setup({ pages: [''] });
    const controller = new AbortController();
    controller.abort();
    await expect(service.readPdf(PDF, 'a.pdf', { period: DEC }, controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
    expect(extraction.calls).toHaveLength(0);
  });
});
