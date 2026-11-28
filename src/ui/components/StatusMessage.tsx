import type { ReactNode } from 'react';

/** 読み込み中・見つからない・エラーなどのページ全体のメッセージ */
export function StatusMessage({ children }: { children: ReactNode }) {
  return <div className="status-message">{children}</div>;
}
