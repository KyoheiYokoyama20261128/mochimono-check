/**
 * message をそのまま画面に出してよいエラーの基底（design.md 9.8）。
 * インフラ層の実装（Supabase リポジトリ・ゲートウェイ）が投げ、UI の errorMessage がそのまま表示する。
 */
export class UserFacingError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = new.target.name;
  }
}

/** 通信できない（オフライン）。operation で文言を変える */
export class OfflineError extends UserFacingError {
  constructor(
    readonly operation: 'read' | 'write',
    options?: { cause?: unknown },
  ) {
    super(
      operation === 'write' ? 'オフラインのため保存できませんでした' : 'オフラインのため読み込めませんでした',
      options,
    );
  }
}

/** サーバーの想定外のエラー（5xx・権限など） */
export class RemoteServiceError extends UserFacingError {
  constructor(options?: { cause?: unknown }) {
    super('通信でエラーが起きました。時間をおいてもう一度お試しください', options);
  }
}
