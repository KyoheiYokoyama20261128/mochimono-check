import { describe, expect, it } from 'vitest';
import { SerialExecutor } from './SerialExecutor';

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => (resolve = r));
  return { promise, resolve };
}

describe('SerialExecutor', () => {
  it('受け付けた順に1つずつ実行する（前の処理が終わるまで次を始めない）', async () => {
    const serial = new SerialExecutor();
    const log: string[] = [];
    const gate = deferred();
    const first = serial.run(async () => {
      log.push('1 start');
      await gate.promise;
      log.push('1 end');
      return 1;
    });
    const second = serial.run(async () => {
      log.push('2 start');
      return 2;
    });
    await Promise.resolve();
    expect(log).toEqual(['1 start']);
    gate.resolve();
    expect(await Promise.all([first, second])).toEqual([1, 2]);
    expect(log).toEqual(['1 start', '1 end', '2 start']);
  });

  it('失敗した処理の例外はその呼び出し元に返し、次の処理は実行される', async () => {
    const serial = new SerialExecutor();
    const failing = serial.run(async () => {
      throw new Error('boom');
    });
    const next = serial.run(async () => 'ok');
    await expect(failing).rejects.toThrow('boom');
    await expect(next).resolves.toBe('ok');
  });
});
