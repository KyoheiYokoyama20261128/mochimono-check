/**
 * 保存領域の永続化をブラウザに頼む（容量不足などで消されにくくする。効果は環境依存）。
 * 対応していない・拒否されたときは何もしない。
 */
export async function requestPersistentStorage(storage: StorageManager | undefined): Promise<boolean> {
  try {
    if (storage === undefined || typeof storage.persist !== 'function') return false;
    if (typeof storage.persisted === 'function' && (await storage.persisted())) return true;
    return await storage.persist();
  } catch {
    return false;
  }
}
