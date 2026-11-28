import { useState } from 'react';
import { Navigate } from 'react-router';
import type { Invite } from '../../application/household/HouseholdGateway';
import type { SharedServices } from '../../composition';
import { formatInviteCode } from '../../domain/household/InviteCode';
import { BottomActionBar } from '../components/BottomActionBar';
import { CopyIcon, ShareIcon, TicketIcon } from '../components/icons';
import { PageHeader } from '../components/PageHeader';
import { errorMessage } from '../format/errorMessage';
import { formatInviteExpiry, inviteShareText } from '../format/inviteText';
import { useNow } from '../hooks/useNow';
import { useServices } from '../ServiceContext';

type Notice = { kind: 'ok' | 'error'; text: string } | null;

/** S6 招待コード（共有モードのみ。ローカルモードではアプリの設定へ） */
export function InvitePage() {
  const { shared } = useServices();
  if (shared === undefined) return <Navigate to="/settings" replace />;
  return <InviteView shared={shared} />;
}

/** アプリの URL（招待の文面に入れる） */
function appUrl(): string {
  return new URL(import.meta.env.BASE_URL, window.location.origin).href;
}

function InviteView({ shared }: { shared: SharedServices }) {
  const { household, share } = shared;
  const now = useNow();
  const [invite, setInvite] = useState<Invite | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);

  // 開いただけでは発行しない（発行すると前のコードが使えなくなるため。design.md 9.12）
  const issue = async () => {
    setBusy(true);
    setNotice(null);
    try {
      setInvite(await household.issueInvite());
    } catch (e) {
      setNotice({ kind: 'error', text: errorMessage(e) });
    }
    setBusy(false);
  };

  const canShare = share.canShare();
  const displayCode = invite === null ? '' : formatInviteCode(invite.code);

  const copy = async () => {
    setNotice(null);
    try {
      await share.copy(displayCode);
      setNotice({ kind: 'ok', text: 'コードをコピーしました' });
    } catch {
      setNotice({ kind: 'error', text: 'コピーできませんでした。コードを長押ししてコピーしてください' });
    }
  };

  const send = async () => {
    setNotice(null);
    try {
      const result = await share.share(inviteShareText(displayCode, appUrl()));
      if (result === 'unsupported') await copy();
    } catch {
      setNotice({ kind: 'error', text: '送れませんでした。コピーして送ってください' });
    }
  };

  return (
    <div className="page page--with-bar">
      <PageHeader title="招待コード" back={{ parent: '/settings', label: '設定' }} />
      <main className="page__content">
        <p className="gate-lead">
          家族に招待コードを伝えると、同じリストを使えるようになります。受け取った人は、ログインしたあと「招待コードで参加する」から入力します。
        </p>

        {invite === null ? (
          <div className="invite-empty">
            <TicketIcon className="invite-empty__icon" width={40} height={40} />
            <p>コードはまだ発行していません</p>
          </div>
        ) : (
          <section className="invite-code-card" aria-label="招待コード">
            <p className="invite-code" aria-label={`招待コード ${displayCode.split('').join(' ')}`}>
              {displayCode}
            </p>
            <p className="invite-expiry">
              有効期限：<time dateTime={invite.expiresAt.toISOString()}>{formatInviteExpiry(invite.expiresAt, now)}</time>
              まで・1回だけ使えます
            </p>
          </section>
        )}

        {notice && (
          <p className={notice.kind === 'ok' ? 'notice' : 'form-error form-error--block'} role={notice.kind === 'ok' ? 'status' : 'alert'}>
            {notice.text}
          </p>
        )}

        {invite !== null && (
          <div className="gate-links">
            <button type="button" className="button button--secondary" onClick={() => void issue()} disabled={busy}>
              新しいコードを発行
            </button>
            <p className="gate-muted">新しく発行すると、前のコードは使えなくなります。</p>
          </div>
        )}
      </main>

      <BottomActionBar>
        {invite === null ? (
          <button type="button" className="button button--primary" onClick={() => void issue()} disabled={busy}>
            コードを発行する
          </button>
        ) : (
          <>
            <button
              type="button"
              className={`button button--secondary ${canShare ? 'bottom-bar__narrow' : ''}`}
              onClick={() => void copy()}
            >
              <CopyIcon />
              コピー
            </button>
            {canShare && (
              <button type="button" className="button button--primary" onClick={() => void send()}>
                <ShareIcon />
                LINE などで送る
              </button>
            )}
          </>
        )}
      </BottomActionBar>
    </div>
  );
}
