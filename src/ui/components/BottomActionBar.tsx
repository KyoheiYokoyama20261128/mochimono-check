import type { ReactNode } from 'react';

/** 画面下部に固定する主要ボタンのバー（片手で親指が届く位置。safe-area-inset-bottom を考慮） */
export function BottomActionBar({ children }: { children: ReactNode }) {
  return (
    <div className="bottom-bar" role="toolbar">
      <div className="bottom-bar__inner">{children}</div>
    </div>
  );
}
