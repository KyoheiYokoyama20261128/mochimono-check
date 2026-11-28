import { Link, isRouteErrorResponse, useRouteError } from 'react-router';
import { PageHeader } from '../components/PageHeader';
import { StatusMessage } from '../components/StatusMessage';

/** URL が違う・予期しないエラーのときの画面 */
export function NotFoundPage() {
  const error = useRouteError();
  const notFound = error === undefined || (isRouteErrorResponse(error) && error.status === 404);
  if (!notFound) console.error(error);
  return (
    <div className="page">
      <PageHeader title="持ち物チェック" />
      <main className="page__content">
        <StatusMessage>
          <p>{notFound ? 'ページが見つかりません。' : 'エラーが起きました。アプリを開き直してください。'}</p>
          <Link to="/" replace className="button button--secondary">
            リスト一覧へ
          </Link>
        </StatusMessage>
      </main>
    </div>
  );
}
