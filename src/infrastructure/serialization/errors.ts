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

/** schemaVersion がアプリの対応より新しい（新しいバージョンのアプリで保存されたデータ）。壊れたデータとは区別する */
export class NewerSchemaVersionError extends UnsupportedSchemaVersionError {
  constructor(override readonly schemaVersion: number) {
    super(schemaVersion);
  }
}
