import { afterEach, describe, expect, it, vi } from 'vitest';
import { BrowserBackupFileGateway, type BrowserEnvironment } from './BackupFileGateway';

/** <a> / <input> の偽物 */
class FakeElement {
  href = '';
  download = '';
  type = '';
  accept = '';
  style: Record<string, string> = {};
  files: File[] | null = null;
  clicked = 0;
  removed = false;
  private listeners = new Map<string, () => void>();
  constructor(readonly tag: string) {}
  click() {
    this.clicked += 1;
  }
  remove() {
    this.removed = true;
  }
  addEventListener(type: string, listener: () => void) {
    this.listeners.set(type, listener);
  }
  fire(type: string) {
    this.listeners.get(type)?.();
  }
}

function setup(navigator: BrowserEnvironment['navigator']) {
  const created: FakeElement[] = [];
  const appended: FakeElement[] = [];
  const env = {
    navigator,
    document: {
      createElement: (tag: string) => {
        const el = new FakeElement(tag);
        created.push(el);
        return el;
      },
      body: { appendChild: (el: FakeElement) => appended.push(el) },
    },
    createObjectURL: vi.fn(() => 'blob:fake'),
    revokeObjectURL: vi.fn(),
  } as unknown as BrowserEnvironment;
  return { env, created, appended, gateway: new BrowserBackupFileGateway(env) };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('BrowserBackupFileGateway.save', () => {
  it('ファイルを共有できる環境では共有シートで渡す', async () => {
    const share = vi.fn(async (data: ShareData) => {
      expect(data.files?.[0]?.name).toBe('backup.json');
      expect(await data.files?.[0]?.text()).toBe('{"a":1}');
    });
    const canShare = vi.fn(() => true);
    const { gateway, created } = setup({ share, canShare });
    await expect(gateway.save('backup.json', '{"a":1}')).resolves.toBe('shared');
    expect(share).toHaveBeenCalledOnce();
    expect(created).toHaveLength(0);
  });

  it('共有シートを閉じたら cancelled（ダウンロードはしない）', async () => {
    const abort = Object.assign(new Error('aborted'), { name: 'AbortError' });
    const { gateway, created } = setup({ share: vi.fn().mockRejectedValue(abort), canShare: () => true });
    await expect(gateway.save('backup.json', '{}')).resolves.toBe('cancelled');
    expect(created).toHaveLength(0);
  });

  it('ファイルを共有できない環境では <a download> でダウンロードする', async () => {
    vi.useFakeTimers();
    const { gateway, created, env } = setup({ share: vi.fn(), canShare: () => false });
    await expect(gateway.save('backup.json', '{}')).resolves.toBe('downloaded');
    const a = created[0]!;
    expect(a.tag).toBe('a');
    expect(a.download).toBe('backup.json');
    expect(a.href).toBe('blob:fake');
    expect(a.clicked).toBe(1);
    expect(a.removed).toBe(true);
    vi.runAllTimers();
    expect(env.revokeObjectURL).toHaveBeenCalledWith('blob:fake');
  });

  it('Web Share API がなければダウンロードする', async () => {
    const { gateway } = setup({});
    await expect(gateway.save('backup.json', '{}')).resolves.toBe('downloaded');
  });

  it('共有が AbortError 以外で失敗したらダウンロードに切り替える', async () => {
    const { gateway, created } = setup({
      share: vi.fn().mockRejectedValue(Object.assign(new Error('x'), { name: 'NotAllowedError' })),
      canShare: () => true,
    });
    await expect(gateway.save('backup.json', '{}')).resolves.toBe('downloaded');
    expect(created[0]?.download).toBe('backup.json');
  });
});

describe('BrowserBackupFileGateway.pick', () => {
  it('選んだファイルの名前と中身を返す', async () => {
    const { gateway, created, appended } = setup({});
    const picked = gateway.pick();
    const input = created[0]!;
    expect(input.type).toBe('file');
    // iOS で JSON がグレーアウトしないよう、種類の制限はかけない
    expect(input.accept).toBe('');
    expect(appended).toContain(input);
    expect(input.clicked).toBe(1);
    input.files = [new File(['{"schemaVersion":1}'], 'b.json')];
    input.fire('change');
    await expect(picked).resolves.toEqual({ name: 'b.json', text: '{"schemaVersion":1}' });
    expect(input.removed).toBe(true);
  });

  it('キャンセルしたら null', async () => {
    const { gateway, created } = setup({});
    const picked = gateway.pick();
    created[0]!.fire('cancel');
    await expect(picked).resolves.toBeNull();
    expect(created[0]!.removed).toBe(true);
  });
});
