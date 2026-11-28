import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import type { Checklist } from '../../domain/checklist/Checklist';
import { BottomActionBar } from '../components/BottomActionBar';
import { CreateChecklistSheet } from '../components/CreateChecklistSheet';
import { CheckCircleIcon, ChevronRightIcon, GearIcon, PlusIcon } from '../components/icons';
import { LastCheckedLabel } from '../components/LastCheckedLabel';
import { PageHeader } from '../components/PageHeader';
import { StatusMessage } from '../components/StatusMessage';
import { errorMessage } from '../format/errorMessage';
import { useChecklists } from '../hooks/useChecklists';
import { useNow } from '../hooks/useNow';
import { FORWARD, type NavState } from '../navigation';

/** S1 リスト一覧 */
export function ListIndexPage() {
  const state = useChecklists();
  const now = useNow();
  const navigate = useNavigate();
  const [creating, setCreating] = useState(false);
  const restoredCount = (useLocation().state as NavState | null)?.restoredCount;

  const created = (checklist: Checklist) => {
    setCreating(false);
    // 空のリストのチェック画面を見せても意味がないので、持ち物の編集へ（完了でチェック画面に置き換わる）
    void navigate(`/lists/${checklist.id}/edit`, { state: { replaceWithParent: true } satisfies NavState });
  };

  return (
    <div className="page page--with-bar">
      <PageHeader
        title="持ち物チェック"
        action={
          <Link to="/settings" state={FORWARD} className="header-button header-button--icon" aria-label="アプリの設定">
            <GearIcon />
          </Link>
        }
      />
      <main className="page__content">
        {restoredCount !== undefined && (
          <p className="notice" role="status">
            バックアップから{restoredCount}件のリストを復元しました
          </p>
        )}
        {state.status === 'loading' && <div aria-busy="true" />}
        {state.status === 'error' && (
          <StatusMessage>
            <p>{errorMessage(state.error)}</p>
          </StatusMessage>
        )}
        {state.status === 'ready' &&
          (state.data.length === 0 ? (
            <div className="empty-state">
              <p className="empty-state__title">リストがまだありません</p>
              <p>「保育園」「旅行」など、持ち物のリストを作りましょう</p>
            </div>
          ) : (
            <ul className="card-list" aria-label="リスト">
              {state.data.map((checklist) => (
                <li key={checklist.id}>
                  <ChecklistCard checklist={checklist} now={now} />
                </li>
              ))}
            </ul>
          ))}
      </main>

      <BottomActionBar>
        <button type="button" className="button button--primary" onClick={() => setCreating(true)}>
          <PlusIcon />
          リストを作成
        </button>
      </BottomActionBar>

      <CreateChecklistSheet open={creating} onClose={() => setCreating(false)} onCreated={created} />
    </div>
  );
}

function ChecklistCard({ checklist, now }: { checklist: Checklist; now: Date }) {
  const total = checklist.items.length;
  const ready = checklist.isReady();
  return (
    <Link to={`/lists/${checklist.id}`} state={FORWARD} className={`list-card ${ready ? 'list-card--ready' : ''}`}>
      <div className="list-card__main">
        <div className="list-card__top">
          <span className="list-card__name">{checklist.name}</span>
          {ready && (
            <span className="badge">
              <CheckCircleIcon width={16} height={16} />
              準備OK
            </span>
          )}
        </div>
        <div className="list-card__meta">
          <span className="list-card__progress">
            {total === 0 ? '持ち物なし' : `${checklist.checkedCount()} / ${total}`}
          </span>
          {total > 0 && <LastCheckedLabel at={checklist.lastCheckedAt()} now={now} compact />}
        </div>
      </div>
      <ChevronRightIcon className="list-card__chevron" />
    </Link>
  );
}
