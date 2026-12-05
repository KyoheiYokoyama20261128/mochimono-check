import { Component, type ReactNode } from 'react';

interface State {
  failed: boolean;
}

/**
 * 画面の表示中に想定外の例外が出たときの受け皿。何も出ない（真っ暗・真っ白）画面にせず、
 * 知らせと「再読み込み」を出す。データは消さない
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  componentDidCatch(error: unknown): void {
    console.error('[mochimono-check] 画面の表示中にエラーが起きました', error);
  }

  render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="crash-screen" role="alert">
        <h1 className="crash-screen__title">うまく表示できませんでした</h1>
        <p className="crash-screen__text">データは消えていません。再読み込みしてください。直らないときは、アプリを開き直してください。</p>
        <button type="button" className="button button--primary button--block" onClick={() => window.location.reload()}>
          再読み込み
        </button>
      </main>
    );
  }
}
