import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import type { SharedServices } from '../../composition';
import type { Member } from '../../domain/household/Member';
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

/** 「世帯」: メンバー一覧（代表はほかのメンバーを外せる。Q18）、表示名を変える（D4）、招待コードを発行（S6）、世帯から抜ける（Q17） */
export function HouseholdSection({ shared }: { shared: SharedServices }) {
  const { household, session } = shared;
  const sessionState = useSharedSessionState(session);
  const me = sessionState.status === 'ready' ? sessionState.membership.member : shared.membership.member;
  const { members, ownerId, reload } = useMembers();
  const [renaming, setRenaming] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const [removing, setRemoving] = useState<Member | null>(null);
  const [leaving, setLeaving] = useState(false);
  const navigate = useNavigate();

  const remove = async (member: Member) => {
    await household.removeMember(member.id);
    reload();
    setRemoving(null);
    setNotice({ kind: 'ok', text: `「${member.displayName}」を世帯から外しました` });
  };

  const leave = async () => {
    await session.leaveHousehold();
    // 世帯の準備の画面に変わる。次に世帯に入ったときは一覧から始める
    void navigate('/', { replace: true });
  };

  const rename = async (name: string) => {
    const member = await household.renameMe(name);
    session.updateMembership(member);
    reload();
    setRenaming(false);
    setNotice({ kind: 'ok', text: `表示名を「${member.displayName}」に変えました` });
  };

  // 読み込み前（オフラインで起動直後など）は自分だけ出す
  const list = members ?? [me];
  // 外せるのは代表だけ（Q18）。代表が分からない間は出さない
  const iAmOwner = ownerId === me.id;
  const owner = list.find((m) => m.id === ownerId);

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
            {m.id === ownerId && <span className="member-list__owner">代表</span>}
            {m.id === me.id ? (
              <span className="member-list__you">あなた</span>
            ) : (
              iAmOwner && (
                <button
                  type="button"
                  className="button button--danger-outline member-list__remove"
                  onClick={() => {
                    setNotice(null);
                    setRemoving(m);
                  }}
                >
                  外す
                </button>
              )
            )}
          </li>
        ))}
      </ul>
      {owner !== undefined && list.length > 1 && (
        <p className="card__text">
          {iAmOwner
            ? 'あなたは世帯の代表（世帯を作った人）なので、ほかのメンバーを外せます。'
            : `メンバーを外せるのは、世帯の代表（世帯を作った人）の「${owner.displayName}」だけです。`}
        </p>
      )}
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
      <button
        type="button"
        className="button button--danger-outline"
        onClick={() => {
          setNotice(null);
          setLeaving(true);
        }}
      >
        世帯から抜ける
      </button>

      <ConfirmDialog
        open={removing !== null}
        title={`「${removing?.displayName ?? ''}」を世帯から外しますか？`}
        message="外した人は、この世帯のリストや登録した情報を見られなくなります。もう一度一緒に使うときは、招待コードで参加してもらいます。これまでのチェックなどの記録には、その人の名前が出なくなります。"
        confirmLabel="外す"
        danger
        onConfirm={() => (removing === null ? undefined : remove(removing))}
        onCancel={() => setRemoving(null)}
      />
      <ConfirmDialog
        open={leaving}
        title="世帯から抜けますか？"
        message="抜けると、この世帯のリストや登録した情報を見られなくなります（ほかのメンバーには残ります）。もう一度使うときは、招待コードで参加し直します。"
        confirmLabel="抜ける"
        danger
        onConfirm={leave}
        onCancel={() => setLeaving(false)}
      />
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
    // この端末の通知の購読をやめる（ログアウトした端末に世帯の通知が届かないように。design.md 5.17）。
    // 届かなくても長くは待たない（残った記録は送るときに消える）
    await Promise.race([shared.push.disable().catch(() => {}), new Promise((resolve) => setTimeout(resolve, 3000))]);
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
