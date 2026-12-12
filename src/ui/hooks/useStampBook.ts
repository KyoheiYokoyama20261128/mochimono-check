import { useEffect, useState } from 'react';
import type { StampService } from '../../application/stamps/StampService';
import type { StampBook } from '../../domain/stamps/StampBook';
import { useServices } from '../ServiceContext';
import { LastLoaded } from './lastLoaded';

/** 最後に読めたスタンプ帳（サービスごと。開いた直後は前の値を出す） */
const lastBook = new LastLoaded<StampService, StampBook>();

/**
 * スタンプ帳（相手が押したスタンプも受ける。design.md 5.15）。まだ一度も読めていないときは null。
 * 読めなくてもチェック画面は止めない（おまけの機能なので、エラーは出さない）
 */
export function useStampBook(): StampBook | null {
  const { stamps } = useServices();
  const [book, setBook] = useState<StampBook | null>(() => lastBook.peek(stamps));

  useEffect(() => {
    let alive = true;
    const load = () => {
      lastBook.load(stamps, () => stamps.load()).then(
        (b) => {
          if (alive) setBook(b);
        },
        () => {
          // 読めないときは前の値のまま
        },
      );
    };
    load();
    const off = stamps.subscribe(load);
    return () => {
      alive = false;
      off();
    };
  }, [stamps]);

  return book;
}
