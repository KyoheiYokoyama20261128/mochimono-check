/** 保存データ・バックアップファイルの形式が不正 */
export class CorruptDataError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = new.target.name;
  }
}

/** 対応していない schemaVersion（新しいアプリで作られたデータなど） */
export class UnsupportedSchemaVersionError extends CorruptDataError {
  constructor(readonly schemaVersion: unknown) {
    super(`対応していないデータ形式です（schemaVersion: ${String(schemaVersion)}）`);
  }
}
