/** 書き出しの結果。'cancelled' は共有シートを利用者が閉じた */
export type BackupSaveResult = 'shared' | 'downloaded' | 'cancelled';

/** バックアップファイルの保存・選択（ブラウザ依存部分。ドメイン・アプリケーション層からは使わない） */
export interface BackupFileGateway {
  /** iOS などでは共有シート（「ファイルに保存」・AirDrop 等）、使えなければダウンロード */
  save(fileName: string, json: string): Promise<BackupSaveResult>;
  /**
   * ファイル選択を開き、選ばれたファイルの名前と中身を返す。キャンセルされたら null。
   * ボタンのクリック処理の中で同期的に呼ぶこと（ユーザー操作の中でないと開けないブラウザがある）。
   */
  pick(): Promise<{ name: string; text: string } | null>;
}

/** 使うブラウザ API（テストでは偽物を渡す） */
export interface BrowserEnvironment {
  navigator: Partial<Pick<Navigator, 'share' | 'canShare'>>;
  document: Pick<Document, 'createElement' | 'body'>;
  createObjectURL: (blob: Blob) => string;
  revokeObjectURL: (url: string) => void;
}

const JSON_TYPE = 'application/json';

function defaultEnvironment(): BrowserEnvironment {
  return {
    navigator: window.navigator,
    document: window.document,
    createObjectURL: (blob) => URL.createObjectURL(blob),
    revokeObjectURL: (url) => URL.revokeObjectURL(url),
  };
}

function isAbortError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { name?: unknown }).name === 'AbortError';
}

export class BrowserBackupFileGateway implements BackupFileGateway {
  private readonly getEnv: () => BrowserEnvironment;

  /** env を省略したときは使う時点で window から取る（Node のテストで組み立てても落ちないように） */
  constructor(env?: BrowserEnvironment) {
    this.getEnv = env ? () => env : defaultEnvironment;
  }

  async save(fileName: string, json: string): Promise<BackupSaveResult> {
    const env = this.getEnv();
    const { share, canShare } = env.navigator;
    if (typeof share === 'function' && typeof canShare === 'function') {
      const file = new File([json], fileName, { type: JSON_TYPE });
      const data = { files: [file], title: fileName };
      if (canShare.call(env.navigator, data)) {
        try {
          await share.call(env.navigator, data);
          return 'shared';
        } catch (error) {
          if (isAbortError(error)) return 'cancelled';
          // 共有シートが使えなかった（NotAllowedError など）ときはダウンロードに切り替える
        }
      }
    }
    this.download(env, fileName, json);
    return 'downloaded';
  }

  pick(): Promise<{ name: string; text: string } | null> {
    const env = this.getEnv();
    return new Promise((resolve, reject) => {
      const input = env.document.createElement('input');
      input.type = 'file';
      // accept は指定しない。iOS の「ファイル」では application/json や .json を指定すると
      // JSON ファイルがグレーアウトして選べないため。中身は読み込み時に BackupService が検証する
      input.style.display = 'none';
      const cleanup = () => input.remove();
      input.addEventListener('change', () => {
        const file = input.files?.[0];
        cleanup();
        if (file === undefined) {
          resolve(null);
          return;
        }
        file.text().then((text) => resolve({ name: file.name, text }), reject);
      });
      input.addEventListener('cancel', () => {
        cleanup();
        resolve(null);
      });
      // iOS Safari は DOM にない input だと開けないことがあるので一時的に追加する
      env.document.body.appendChild(input);
      input.click();
    });
  }

  private download(env: BrowserEnvironment, fileName: string, json: string): void {
    const url = env.createObjectURL(new Blob([json], { type: JSON_TYPE }));
    const a = env.document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.style.display = 'none';
    env.document.body.appendChild(a);
    a.click();
    a.remove();
    // すぐに解放するとダウンロードが始まらないブラウザがあるので少し待つ
    setTimeout(() => env.revokeObjectURL(url), 10_000);
  }
}
