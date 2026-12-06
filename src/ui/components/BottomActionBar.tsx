import type { ReactNode } from 'react';

/**
 * 画面下部に固定する主要ボタンのバー（片手で親指が届く位置。safe-area-inset-bottom を考慮）。
 * 読み上げのランドマーク（「操作」の領域）にして、VoiceOver のローターから飛べるようにする（2026-12-06 点検）
 */
export function BottomActionBar({ children }: { children: ReactNode }) {
  return (
    <div className="bottom-bar" role="region" aria-label="操作">
      <div className="bottom-bar__inner" role="toolbar">
        {children}
      </div>
    </div>
  );
}
