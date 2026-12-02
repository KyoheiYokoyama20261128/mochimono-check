import type { PreparedImage } from '../../application/info/ImagePreparer';
import { FileReadError } from '../../application/info/importErrors';
import type { PdfReader } from '../../application/info/PdfReader';
import { canvasToJpeg, fitSize, IMAGE_LONG_SIDE_MAX, whiteCanvas } from '../image/canvasJpeg';
import { layoutRows, type PositionedText } from './textLayout';

type PdfJs = typeof import('pdfjs-dist');
export type PdfDocument = Awaited<ReturnType<PdfJs['getDocument']>['promise']>;

let loading: Promise<PdfJs> | null = null;

/** pdf.js は大きいので、読み取りのときだけ読み込む（design-advice.md 1.3） */
function loadPdfJs(): Promise<PdfJs> {
  loading ??= Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')])
    .then(([lib, worker]) => {
      lib.GlobalWorkerOptions.workerSrc = worker.default;
      return lib;
    })
    .catch((e: unknown) => {
      loading = null;
      throw e;
    });
  return loading;
}

/** 文書の全ページの文字（行ごとに並べ直す）。fixture のテストからも使う */
export async function pageTextsOf(doc: PdfDocument): Promise<string[]> {
  const texts: string[] = [];
  for (let n = 1; n <= doc.numPages; n += 1) {
    const page = await doc.getPage(n);
    const content = await page.getTextContent();
    const items: PositionedText[] = [];
    for (const item of content.items) {
      if (!('str' in item)) continue;
      const [a, b, c, d, x, y] = item.transform as number[];
      items.push({
        str: item.str,
        x: x ?? 0,
        y: y ?? 0,
        width: item.width,
        height: item.height > 0 ? item.height : Math.hypot(c ?? 0, d ?? 0) || Math.hypot(a ?? 0, b ?? 0),
      });
    }
    texts.push(layoutRows(items));
    page.cleanup();
  }
  return texts;
}

/** getDocument に渡す補助ファイルの場所（cmaps 等） */
export function pdfAssetOptions(assetsBase: string) {
  return {
    cMapUrl: `${assetsBase}cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${assetsBase}standard_fonts/`,
    wasmUrl: `${assetsBase}wasm/`,
    iccUrl: `${assetsBase}iccs/`,
  };
}

/**
 * pdfjs-dist で PDF のページの文字・画像を取り出す。
 * assetsBase には補助ファイル（cmaps 等。vite.config.ts の pdfjsAssets）の置き場所を渡す
 */
export class PdfJsReader implements PdfReader {
  constructor(private readonly assetsBase: string) {}

  async readPageTexts(pdf: ArrayBuffer): Promise<string[]> {
    return this.withDocument(pdf, pageTextsOf);
  }

  async renderPages(pdf: ArrayBuffer, maxPages: number, signal?: AbortSignal): Promise<PreparedImage[]> {
    return this.withDocument(pdf, async (doc) => {
      const images: PreparedImage[] = [];
      for (let n = 1; n <= Math.min(doc.numPages, maxPages); n += 1) {
        signal?.throwIfAborted();
        const page = await doc.getPage(n);
        const base = page.getViewport({ scale: 1 });
        const scale = Math.min(3, IMAGE_LONG_SIDE_MAX / Math.max(base.width, base.height));
        const viewport = page.getViewport({ scale });
        const size = fitSize(viewport.width, viewport.height);
        const { canvas, ctx } = whiteCanvas(size.width, size.height);
        await page.render({ canvas, canvasContext: ctx, viewport }).promise;
        images.push(canvasToJpeg(canvas));
        canvas.width = 0;
        canvas.height = 0;
        page.cleanup();
      }
      return images;
    });
  }

  private async withDocument<T>(pdf: ArrayBuffer, run: (doc: PdfDocument) => Promise<T>): Promise<T> {
    const lib = await loadPdfJs();
    let task: ReturnType<PdfJs['getDocument']> | null = null;
    let doc: PdfDocument;
    try {
      task = lib.getDocument({
        // pdf.js は渡した領域を worker に移すので、写しを渡す（同じファイルを2回読むため）
        data: new Uint8Array(pdf.slice(0)),
        enableXfa: false,
        ...pdfAssetOptions(this.assetsBase),
      });
      doc = await task.promise;
    } catch (e) {
      await task?.destroy();
      throw new FileReadError('pdf', { cause: e });
    }
    try {
      return await run(doc);
    } finally {
      await doc.loadingTask.destroy();
    }
  }
}
