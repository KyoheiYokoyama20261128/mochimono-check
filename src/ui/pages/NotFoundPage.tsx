import { Link, isRouteErrorResponse, useRouteError } from 'react-router';
import { ErrorDetails } from '../components/ErrorDetails';
import { PageHeader } from '../components/PageHeader';
import { StatusMessage } from '../components/StatusMessage';
import { isReloadingForNewVersion } from '../staleVersion';

/** URL が違う・予期しないエラーのときの画面 */
export function NotFoundPage() {
  const error = useRouteError();
  // 新しい版の公開で画面のファイルが無く、読み込み直しているところ。エラーを一瞬だけ見せないよう何も出さない
  if (isReloadingForNewVersion()) return <div className="page" aria-busy="true" />;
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
          {!notFound && <ErrorDetails error={error} />}
        </StatusMessage>
      </main>
    </div>
  );
}
