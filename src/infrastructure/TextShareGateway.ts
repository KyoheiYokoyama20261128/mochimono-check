/** 共有シートの結果。'unsupported' なら UI はコピーだけを出す */
export type TextShareResult = 'shared' | 'cancelled' | 'unsupported';

/** 招待コードのコピー・共有（ブラウザ依存部分。design.md 9.9） */
export interface TextShareGateway {
  /** クリップボードにコピーする。できなければエラーを投げる */
  copy(text: string): Promise<void>;
  /** 共有シート（LINE などで送る）。使えなければ 'unsupported' */
  share(text: string): Promise<TextShareResult>;
  /** 共有シートが使えるか（ボタンを出すかの判定） */
  canShare(): boolean;
}

export type ShareNavigator = Partial<Pick<Navigator, 'share' | 'clipboard'>>;

export class BrowserTextShareGateway implements TextShareGateway {
  constructor(private readonly nav: ShareNavigator = navigator) {}

  async copy(text: string): Promise<void> {
    if (this.nav.clipboard === undefined) throw new Error('クリップボードを使えません');
    await this.nav.clipboard.writeText(text);
  }

  canShare(): boolean {
    return typeof this.nav.share === 'function';
  }

  async share(text: string): Promise<TextShareResult> {
    if (typeof this.nav.share !== 'function') return 'unsupported';
    try {
      await this.nav.share({ text });
      return 'shared';
    } catch (e) {
      if (e instanceof Error && e.name === 'AbortError') return 'cancelled';
      throw e;
    }
  }
}
