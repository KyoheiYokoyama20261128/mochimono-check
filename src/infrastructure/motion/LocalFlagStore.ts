export type FlagStorageLike = Pick<Storage, 'getItem' | 'setItem'>;

/**
 * 端末ごとのオン・オフを localStorage に "true" / "false" で保存する（電車パレード・空模様の設定）。
 * 既定オン（defaultOn = true）なら "false" のときだけオフ（無い・それ以外・読めないときはオン）。
 * 既定オフ（defaultOn = false）なら "true" のときだけオン（スキップの案内・子どもモード。design.md 5.13・5.14）。
 * 書けなかったときは警告だけにし、この起動の間は選んだ値を使う（効果音の設定と同じ作り）
 */
export class LocalFlagStore {
  private readonly cached = new Map<string, boolean>();

  constructor(
    private readonly storage: FlagStorageLike | null,
    private readonly logger: Pick<Console, 'warn'> = console,
    private readonly defaultOn = true,
  ) {}

  get(key: string): boolean {
    let value = this.cached.get(key);
    if (value === undefined) {
      value = this.read(key);
      this.cached.set(key, value);
    }
    return value;
  }

  set(key: string, on: boolean): void {
    this.cached.set(key, on);
    try {
      this.storage?.setItem(key, on ? 'true' : 'false');
    } catch (e) {
      this.logger.warn('[mochimono-check] 設定を保存できませんでした', e);
    }
  }

  private read(key: string): boolean {
    try {
      const value = this.storage?.getItem(key);
      return this.defaultOn ? value !== 'false' : value === 'true';
    } catch {
      return this.defaultOn;
    }
  }
}
