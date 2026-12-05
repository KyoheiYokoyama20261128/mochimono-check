import { useState } from 'react';
import { ChevronRightIcon, HomeIcon, TicketIcon } from '../components/icons';
import { GateLead, GatePage } from './GatePage';

interface Props {
  email: string;
  /** 世帯から抜けた・外された直後なら、その知らせを出す（Q17） */
  notice?: 'left' | 'removed';
  onCreate: () => void;
  onJoin: () => void;
  onSignOut: () => Promise<void>;
}

/** H1 世帯の準備。新しく作るか、招待コードで参加するか */
export function HouseholdChoicePage({ email, notice, onCreate, onJoin, onSignOut }: Props) {
  const [busy, setBusy] = useState(false);
  const signOut = async () => {
    setBusy(true);
    await onSignOut();
  };
  return (
    <GatePage title="世帯の準備">
      {notice !== undefined && (
        <p className="notice" role="status">
          {notice === 'left' ? '世帯から抜けました。' : '世帯から外されました。'}
          家族と共有するときは、招待コードで参加し直してください。
        </p>
      )}
      <GateLead>家族とリストを共有するための「世帯」を用意します。</GateLead>
      <div className="choice-list">
        <button type="button" className="choice-card" onClick={onCreate} disabled={busy}>
          <HomeIcon className="choice-card__icon" />
          <span className="choice-card__main">
            <span className="choice-card__title">新しく世帯を作る</span>
            <span className="choice-card__text">はじめて使う人。あとで家族を招待できます</span>
          </span>
          <ChevronRightIcon className="choice-card__chevron" />
        </button>
        <button type="button" className="choice-card" onClick={onJoin} disabled={busy}>
          <TicketIcon className="choice-card__icon" />
          <span className="choice-card__main">
            <span className="choice-card__title">招待コードで参加する</span>
            <span className="choice-card__text">家族から招待コードを受け取った人</span>
          </span>
          <ChevronRightIcon className="choice-card__chevron" />
        </button>
      </div>
      <div className="gate-account">
        <p className="gate-muted">
          <span className="gate-email">{email}</span> でログインしています
        </p>
        <button type="button" className="text-button" onClick={() => void signOut()} disabled={busy}>
          ログアウト
        </button>
      </div>
    </GatePage>
  );
}
