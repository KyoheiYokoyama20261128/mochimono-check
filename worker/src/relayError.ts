import type { RelayErrorCode } from '../../contract/relay';

/** 応答の決まったエラー（code と、原因の短い印 detail。中身は入れない） */
export class RelayError extends Error {
  constructor(
    readonly code: RelayErrorCode,
    /** 応答に付ける原因の印（not_configured など） */
    readonly detail?: string,
  ) {
    super(code);
  }
}
