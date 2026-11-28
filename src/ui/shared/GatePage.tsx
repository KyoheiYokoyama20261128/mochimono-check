import type { ReactNode } from 'react';
import { BottomActionBar } from '../components/BottomActionBar';
import { PageHeader, type PageHeaderBack } from '../components/PageHeader';

interface Props {
  title: string;
  /** 前の手順に戻る（ゲートはルーターの外なので onBack） */
  back?: Extract<PageHeaderBack, { onBack: () => void }>;
  /** 画面下部の固定バーに置く主要ボタン */
  actions?: ReactNode;
  children: ReactNode;
}

/** ゲート（ログイン・世帯の準備など。ルーターの外）の画面の枠。第1段階と同じ部品で作る（design.md 9.12） */
export function GatePage({ title, back, actions, children }: Props) {
  return (
    <div className={`page ${actions ? 'page--with-bar' : ''}`}>
      <PageHeader title={title} back={back} />
      <main className="page__content">{children}</main>
      {actions && <BottomActionBar>{actions}</BottomActionBar>}
    </div>
  );
}

/** 画面の説明文（ゲートの各画面の先頭） */
export function GateLead({ children }: { children: ReactNode }) {
  return <p className="gate-lead">{children}</p>;
}

/** フォーム全体のエラー（入力欄に付かないもの） */
export function FormError({ message }: { message: string | null }) {
  if (message === null) return null;
  return (
    <p className="form-error form-error--block" role="alert">
      {message}
    </p>
  );
}
