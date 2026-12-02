import type { ExtractResponsePayload } from '../../../contract/relay';
import { ValidationError } from '../../domain/checklist/errors';
import { blankEntryDraft, draftsFromEntries, draftsFromExtracted, validateDrafts, type EntryDraft } from '../../domain/info/entryDrafts';
import {
  charLength,
  IMPORT_IMAGES_MAX,
  IMPORT_PDF_MAX_BYTES,
  IMPORT_TEXT_MAX_LENGTH,
  joinPageTexts,
  orderForReview,
  pdfReadMode,
} from '../../domain/info/importRules';
import { INFO_TITLE_MAX_LENGTH, type InfoMethod } from '../../domain/info/InfoSource';
import type { InfoRepository } from '../../domain/info/InfoRepository';
import { InfoSourceEntry, type InfoEntryInput } from '../../domain/info/InfoSourceEntry';
import { YearMonth, YearMonthRange } from '../../domain/info/YearMonth';
import type { Clock } from '../../domain/shared/Clock';
import type { IdGenerator } from '../../domain/shared/IdGenerator';
import { LocalDate } from '../../domain/shared/LocalDate';
import type { CurrentMemberProvider } from '../CurrentMemberProvider';
import { UserFacingError } from '../errors';
import type { EntryExtractionGateway, ExtractionInput } from './EntryExtractionGateway';
import type { ImagePreparer, PreparedImage } from './ImagePreparer';
import { ImportTooLargeError } from './importErrors';
import type { PdfReader } from './PdfReader';

/** 確認画面（S9）で直す下書き一式 */
export interface ImportDraft {
  /** 既存の資料の修正・差し替えならその id。新規は null */
  sourceId: string | null;
  title: string;
  method: InfoMethod;
  fileName: string | null;
  period: YearMonthRange;
  entries: EntryDraft[];
  /** 読み取りで AI が書いた注意。無ければ null */
  notes: string | null;
}

/** 下書きを作るときの指定 */
export interface ImportHint {
  period: YearMonthRange;
  title?: string;
  /** 差し替えるときの資料の id */
  replacingSourceId?: string | null;
}

/** 資料が見つからない（相手が削除した） */
export class InfoSourceNotFoundError extends UserFacingError {
  constructor(readonly sourceId: string) {
    super('この資料は削除されました');
  }
}

export interface InfoImportServiceDeps {
  repository: InfoRepository;
  clock: Clock;
  ids: IdGenerator;
  member: CurrentMemberProvider;
  /** 資料の読み取り（中継サーバーの無いビルドでは null。手入力だけ） */
  reading?: {
    extraction: EntryExtractionGateway;
    pdf: PdfReader;
    images: ImagePreparer;
  } | null;
}

/** 読み取れた項目が無いときの注意 */
export const NO_ENTRIES_NOTE = '項目を読み取れませんでした。手で入力するか、別の方法で登録してください';

/**
 * 登録情報の登録（design-advice.md 1.2）。読み取り（ステップ 5）→ 下書き → 確認 → 保存。
 * 読み取り結果を直接は保存せず、必ず確認画面で直した下書きを save する
 */
export class InfoImportService {
  constructor(private readonly deps: InfoImportServiceDeps) {}

  /** 資料の読み取りが使える（中継サーバーがある） */
  get canRead(): boolean {
    return this.reading() !== null;
  }

  /**
   * PDF: 文字があれば文字とページ画像（10ページまで。表のマスの位置を確かめるため）を、無ければページ画像を読み取る
   * （1ページ平均 50文字が境目。design-advice.md Q-A28）。文字のある PDF でページ画像が作れなければ文字だけで読む。
   * 画像だけのときはページが 10 を超えたら、文字は 30,000文字を超えたら ImportTooLargeError
   */
  async readPdf(pdf: ArrayBuffer, fileName: string, hint: ImportHint, signal?: AbortSignal): Promise<ImportDraft> {
    const reading = this.requireReading();
    if (pdf.byteLength > IMPORT_PDF_MAX_BYTES) throw new ImportTooLargeError('file');
    const pageTexts = await reading.pdf.readPageTexts(pdf);
    signal?.throwIfAborted();
    let input: ExtractionInput;
    const mode = pdfReadMode(pageTexts);
    if (mode === 'text') {
      input = this.textInput(joinPageTexts(pageTexts), hint);
    } else if (mode === 'textAndImages') {
      const textInput = this.textInput(joinPageTexts(pageTexts), hint);
      input = { ...textInput, images: await this.renderPagesOrNull(reading.pdf, pdf, signal) };
    } else {
      if (pageTexts.length > IMPORT_IMAGES_MAX) throw new ImportTooLargeError('images');
      const images = await reading.pdf.renderPages(pdf, IMPORT_IMAGES_MAX, signal);
      input = { title: hint.title?.trim() ?? '', period: hint.period, text: null, images };
    }
    signal?.throwIfAborted();
    const result = await reading.extraction.extract(input, signal);
    return this.toDraft(result, 'pdf', fileName, hint);
  }

  /** 写真・画像（複数可。10枚まで）。1枚ずつ縮小して JPEG にしてから送る */
  async readImages(images: readonly Blob[], hint: ImportHint, signal?: AbortSignal): Promise<ImportDraft> {
    const reading = this.requireReading();
    if (images.length === 0) throw new ValidationError('画像を選んでください', 'images');
    if (images.length > IMPORT_IMAGES_MAX) throw new ImportTooLargeError('images');
    const prepared = [];
    for (const image of images) {
      prepared.push(await reading.images.prepare(image));
      signal?.throwIfAborted();
    }
    const result = await reading.extraction.extract({ title: hint.title?.trim() ?? '', period: hint.period, text: null, images: prepared }, signal);
    const fileName = images.length === 1 && images[0] instanceof File ? images[0].name : null;
    return this.toDraft(result, 'image', fileName, hint);
  }

  /** 貼り付けたテキスト（30,000文字まで） */
  async readText(text: string, hint: ImportHint, signal?: AbortSignal): Promise<ImportDraft> {
    const reading = this.requireReading();
    const result = await reading.extraction.extract(this.textInput(text.trim(), hint), signal);
    return this.toDraft(result, 'text', null, hint);
  }

  /** 対象期間の既定（来月の1か月） */
  defaultPeriod(): YearMonthRange {
    return YearMonthRange.month(YearMonth.fromDate(this.today()).plusMonths(1));
  }

  /** 手入力用の下書き（空の行が1つ） */
  blankDraft(hint: ImportHint): ImportDraft {
    return {
      sourceId: hint.replacingSourceId ?? null,
      title: hint.title ?? '',
      method: 'manual',
      fileName: null,
      period: hint.period,
      entries: [blankEntryDraft(this.newKey())],
      notes: null,
    };
  }

  /** 保存済みの資料を直すための下書き。無ければ InfoSourceNotFoundError */
  async draftOf(sourceId: string): Promise<ImportDraft> {
    const library = await this.deps.repository.load();
    const item = library.find(sourceId);
    if (item === null) throw new InfoSourceNotFoundError(sourceId);
    const s = item.source;
    return {
      sourceId,
      title: s.title,
      method: s.method,
      fileName: s.fileName,
      period: s.period,
      entries: draftsFromEntries(library.entriesOf(sourceId), () => this.newKey()),
      notes: null,
    };
  }

  /** 行の key（画面の中だけで使う） */
  newKey(): string {
    return this.deps.ids.generate();
  }

  /**
   * 確認画面で直した内容を保存する（新規、または既存の資料の修正・差し替え）。
   * 修正中に相手が資料を消していたら、同じ id で作り直す（保存は明示的な操作なので後勝ち）
   */
  async save(draft: ImportDraft): Promise<InfoSourceEntry> {
    const fields = { title: draft.title, method: draft.method, fileName: draft.fileName, period: draft.period };
    const valid = validateDrafts(draft.entries, draft.period);
    const used = new Set<string>();
    const inputs: InfoEntryInput[] = valid.map((f, i) => {
      const existing = draft.entries[i]?.entryId ?? null;
      // 同じ保存済みの id を2行で使わない（行を複製した場合など）
      const id = existing !== null && !used.has(existing) ? existing : this.deps.ids.generate();
      used.add(id);
      return { ...f, id };
    });
    const actor = this.deps.member.currentMemberId();
    const now = this.deps.clock.now();
    let entry: InfoSourceEntry;
    if (draft.sourceId === null) {
      entry = InfoSourceEntry.create(this.deps.ids.generate(), fields, inputs, actor, now);
    } else {
      const current = (await this.deps.repository.load()).find(draft.sourceId);
      entry =
        current === null
          ? InfoSourceEntry.create(draft.sourceId, fields, inputs, actor, now)
          : current.revise(fields, inputs, actor, now);
    }
    await this.deps.repository.saveSource(entry);
    return entry;
  }

  private reading() {
    return this.deps.reading ?? null;
  }

  private requireReading() {
    const reading = this.reading();
    if (reading === null) throw new UserFacingError('資料の読み取りは使えません。手入力で登録してください');
    return reading;
  }

  /** 文字に添えるページ画像。描画に失敗したら null（文字だけで読む）。中止は投げ直す */
  private async renderPagesOrNull(reader: PdfReader, pdf: ArrayBuffer, signal?: AbortSignal): Promise<PreparedImage[] | null> {
    try {
      const images = await reader.renderPages(pdf, IMPORT_IMAGES_MAX, signal);
      return images.length > 0 ? images : null;
    } catch (e) {
      signal?.throwIfAborted();
      if (e instanceof DOMException && e.name === 'AbortError') throw e;
      return null;
    }
  }

  private textInput(text: string, hint: ImportHint): ExtractionInput {
    if (text.length === 0) throw new ValidationError('文字がありません', 'text');
    if (charLength(text) > IMPORT_TEXT_MAX_LENGTH) throw new ImportTooLargeError('text');
    return { title: hint.title?.trim() ?? '', period: hint.period, text, images: null };
  }

  /**
   * 読み取り結果を確認画面の下書きにする（保存はしない）。年は対象期間から決め、注意のある行を上に。
   * 題名は入力があればそれ、無ければ AI の候補
   */
  private toDraft(result: ExtractResponsePayload, method: InfoMethod, fileName: string | null, hint: ImportHint): ImportDraft {
    const entries = orderForReview(draftsFromExtracted(result.entries, hint.period, () => this.newKey()));
    const given = hint.title?.trim() ?? '';
    const title = given.length > 0 ? given : [...result.title.trim()].slice(0, INFO_TITLE_MAX_LENGTH).join('');
    const notes = entries.length === 0 ? [result.notes, NO_ENTRIES_NOTE].filter((n) => n !== null).join('\n') : result.notes;
    return {
      sourceId: hint.replacingSourceId ?? null,
      title,
      method,
      fileName,
      period: hint.period,
      entries: entries.length > 0 ? entries : [blankEntryDraft(this.newKey())],
      notes,
    };
  }

  private today(): LocalDate {
    return LocalDate.fromDate(this.deps.clock.now());
  }
}

