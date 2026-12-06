import { useState } from 'react';
import { errorDetailLines } from '../format/errorDetails';

/**
 * 想定外のエラーの画面に、たたんで出す「詳しい内容」（design.md 4.4）。開くとエラーの文・画面・版・日時が出る。
 * スクリーンショットや文字の選択で伝えてもらうためのもので、どこにも送らない
 */
export function ErrorDetails({ error }: { error: unknown }) {
  // 表示した時刻（＝エラーが起きた時刻）で止めておく
  const [at] = useState(() => new Date());
  const lines = errorDetailLines({ error, screen: window.location.hash, buildId: __APP_BUILD_ID__, at });
  return (
    <details className="error-details">
      <summary className="error-details__summary">詳しい内容</summary>
      <dl className="error-details__list">
        {lines.map((line) => (
          <div key={line.label} className="error-details__row">
            <dt>{line.label}</dt>
            <dd>{line.value}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}
