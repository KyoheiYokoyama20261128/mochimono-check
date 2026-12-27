/**
 * 非同期の処理を受け付けた順に1つずつ実行する。
 * ChecklistService と BackupService で1つを共有し（composition root で注入）、
 * 設定は AdviceSettingsService と BackupService で別の1つを共有する（design.md 5.21）。
 * 「取得 → 保存」の間に別の変更（復元を含む）が割り込んで上書きしないようにする。
 */
export class SerialExecutor {
  private tail: Promise<unknown> = Promise.resolve();

  /** 前の処理が終わって（成功・失敗どちらでも）から task を実行する。結果・例外はそのまま返す */
  run<T>(task: () => Promise<T>): Promise<T> {
    const result = this.tail.then(task);
    this.tail = result.catch(() => undefined);
    return result;
  }
}
