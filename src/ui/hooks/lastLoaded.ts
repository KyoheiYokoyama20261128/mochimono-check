/**
 * 最後に読めた値を、読むもの（サービス）ごとに覚えておく（design-advice.md 5.2・5.5）。
 * 共有モードは画面を開くたびに通信で読み直すので、開いた直後は前の値を出し、読み直した値が届いたら差し替える。
 * 世帯が変わればサービスも作り直されるので、ほかの世帯の値は出ない（WeakMap なので古いサービスごと消える）
 */
export class LastLoaded<K extends object, V> {
  private readonly values = new WeakMap<K, { variant: string; value: V }>();
  /** 読み始めた回数。古い読み込みがあとから届いても、新しい値を上書きしない */
  private readonly started = new WeakMap<K, number>();

  /**
   * 最後に読めた値。まだ読めていない・読んだときと variant（読む条件。リストの一覧など）が違えば null
   */
  peek(key: K, variant = ''): V | null {
    const last = this.values.get(key);
    return last !== undefined && last.variant === variant ? last.value : null;
  }

  /** 読んで、最後に読めた値として覚える（いちばん新しく読み始めたものだけ）。読めなければ前の値のまま、エラーを返す */
  async load(key: K, read: () => Promise<V>, variant = ''): Promise<V> {
    const generation = (this.started.get(key) ?? 0) + 1;
    this.started.set(key, generation);
    const value = await read();
    if (this.started.get(key) === generation) this.values.set(key, { variant, value });
    return value;
  }
}
