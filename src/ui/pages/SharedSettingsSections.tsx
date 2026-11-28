import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import type { SharedServices } from '../../composition';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { DisplayNameSheet } from '../components/DisplayNameSheet';
import { CloudUploadIcon, PencilIcon, TicketIcon } from '../components/icons';
import { errorMessage } from '../format/errorMessage';
import { uploadResultMessage } from '../format/uploadResultMessage';
import { useMembers } from '../hooks/useMemberNames';
import { useSharedSessionState } from '../hooks/useSharedSessionState';
import { FORWARD } from '../navigation';

/*
 * アプリの設定（S5）の共有モードだけの項目（design.md 9.12）。
 * 世帯（メンバー・表示名・招待コード）、この端末のリストを共有に移す、アカウント（ログアウト）
 */

type Notice = { kind: 'ok' | 'error'; text: string } | null;

function NoticeText({ notice }: { notice: Notice }) {
  if (notice === null) return null;
  return (
    <p className={notice.kind === 'ok' ? 'notice' : 'form-error form-error--block'} role={notice.kind === 'ok' ? 'status' : 'alert'}>
      {notice.text}
    </p>
  );
}

/** 「世帯」: メンバー一覧、表示名を変える（D4）、招待コードを発行（S6） */
export function HouseholdSection({ shared }: { shared: SharedServices }) {
  const { household, session } = shared;
  const sessionState = useSharedSessionState(session);
  const me = sessionState.status === 'ready' ? sessionState.membership.member : shared.membership.member;
  const { members, reload } = useMembers();
  const [renaming, setRenaming] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);

  const rename = async (name: string) => {
    const member = await household.renameMe(name);
    session.updateMembership(member);
    reload();
    setRenaming(false);
    setNotice({ kind: 'ok', text: `表示名を「${member.displayName}」に変えました` });
  };

  // 読み込み前（オフラインで起動直後など）は自分だけ出す
  const list = members ?? [me];

  return (
    <section className="card" aria-labelledby="household-title">
      <h2 id="household-title" className="card__title">
        世帯
      </h2>
      <p className="card__text">この世帯のメンバーで、すべてのリストを共有しています。</p>
      <ul className="member-list" aria-label="メンバー">
        {list.map((m) => (
          <li key={m.id} className="member-list__item">
            <span className="member-list__name">{m.id === me.id ? me.displayName : m.displayName}</span>
            {m.id === me.id && <span className="member-list__you">あなた</span>}
          </li>
        ))}
      </ul>
      <NoticeText notice={notice} />
      <button
        type="button"
        className="button button--secondary"
        onClick={() => {
          setNotice(null);
          setRenaming(true);
        }}
      >
        <PencilIcon />
        表示名を変える
      </button>
      <Link to="/settings/invite" state={FORWARD} className="button button--secondary">
        <TicketIcon />
        招待コードを発行
      </Link>

      <DisplayNameSheet
        open={renaming}
        currentName={me.displayName}
        onClose={() => setRenaming(false)}
        onSubmit={rename}
      />
    </section>
  );
}

/** 「この端末のリストを共有に移す（n件）」。ローカルにリストがあるときだけ出す（9.11） */
export function LocalUploadSection({ shared }: { shared: SharedServices }) {
  const { household } = shared;
  const [count, setCount] = useState(0);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);

  useEffect(() => {
    let active = true;
    void household.localChecklistCount().then((n) => {
      if (active) setCount(n);
    });
    return () => {
      active = false;
    };
  }, [household]);

  if (count === 0) return null;

  const upload = async () => {
    setBusy(true);
    setNotice(null);
    try {
      setNotice({ kind: 'ok', text: uploadResultMessage(await household.uploadLocalChecklists()) });
    } catch (e) {
      setNotice({ kind: 'error', text: errorMessage(e) });
    }
    setBusy(false);
  };

  return (
    <section className="card" aria-labelledby="local-upload-title">
      <h2 id="local-upload-title" className="card__title">
        この端末のリストを共有に移す（{count}件）
      </h2>
      <p className="card__text">
        この端末に保存されているリストを、世帯のリストに追加します。すでに移したリストは重複しません。移したあとも、この端末のデータは消えません。
      </p>
      <NoticeText notice={notice} />
      <button type="button" className="button button--secondary" onClick={() => void upload()} disabled={busy}>
        <CloudUploadIcon />
        共有に移す
      </button>
    </section>
  );
}

/** 「アカウント」: メールアドレスとログアウト（確認ダイアログ） */
export function AccountSection({ shared }: { shared: SharedServices }) {
  const sessionState = useSharedSessionState(shared.session);
  const navigate = useNavigate();
  const [confirming, setConfirming] = useState(false);
  const email = sessionState.status === 'ready' ? sessionState.email : null;

  const signOut = async () => {
    // 次にログインしたときは一覧から始める
    void navigate('/', { replace: true });
    await shared.auth.signOut();
  };

  return (
    <section className="card" aria-labelledby="account-title">
      <h2 id="account-title" className="card__title">
        アカウント
      </h2>
      {email && (
        <p className="card__text">
          <span className="gate-email">{email}</span> でログインしています
        </p>
      )}
      <button type="button" className="button button--secondary" onClick={() => setConfirming(true)}>
        ログアウト
      </button>
      <ConfirmDialog
        open={confirming}
        title="ログアウトしますか？"
        message="もう一度使うときは、メールに届くコードでログインします。"
        confirmLabel="ログアウト"
        onConfirm={signOut}
        onCancel={() => setConfirming(false)}
      />
    </section>
  );
}
