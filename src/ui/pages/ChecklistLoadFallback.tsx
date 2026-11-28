import { Link } from 'react-router';
import type { Checklist } from '../../domain/checklist/Checklist';
import { PageHeader } from '../components/PageHeader';
import { StatusMessage } from '../components/StatusMessage';
import { errorMessage } from '../format/errorMessage';
import type { LoadState } from '../hooks/useChecklists';

/** リストの読み込み中・見つからない・読み込み失敗のときの画面 */
export function ChecklistLoadFallback({ state }: { state: LoadState<Checklist | null> }) {
  if (state.status === 'loading') {
    return <div className="page" aria-busy="true" />;
  }
  return (
    <div className="page">
      <PageHeader title="持ち物チェック" back={{ parent: '/', label: '一覧' }} />
      <main className="page__content">
        <StatusMessage>
          <p>{state.status === 'error' ? errorMessage(state.error) : 'このリストは見つかりません。削除された可能性があります。'}</p>
          <Link to="/" replace className="button button--secondary">
            リスト一覧へ
          </Link>
        </StatusMessage>
      </main>
    </div>
  );
}
