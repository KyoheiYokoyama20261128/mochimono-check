/** ドメインの業務ルール違反を表すエラーの基底クラス */
export class DomainError extends Error {
  constructor(message: string) {
    super(message);
    this.name = new.target.name;
  }
}

/** 入力値（名前・数量など）が業務ルールに合わない。message は UI にそのまま出せる日本語 */
export class ValidationError extends DomainError {
  constructor(
    message: string,
    /** どの項目のエラーか（'name' | 'quantity' | 'id' など） */
    readonly field: string,
  ) {
    super(message);
  }
}

/** リスト内に指定の持ち物がない */
export class ItemNotFoundError extends DomainError {
  constructor(readonly itemId: string) {
    super(`持ち物が見つかりません（${itemId}）`);
  }
}

/** 指定のリストがない（アプリケーション層がリポジトリから取得できなかったとき） */
export class ChecklistNotFoundError extends DomainError {
  constructor(readonly checklistId: string) {
    super(`リストが見つかりません（${checklistId}）`);
  }
}

/** リセットのあとに別のリセットがあったため、リセットを元に戻せない（design.md 5.12） */
export class ResetUndoUnavailableError extends DomainError {
  constructor() {
    super('その後にリセットされたため、元に戻せませんでした');
  }
}
