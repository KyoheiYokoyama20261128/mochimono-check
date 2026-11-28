import type { ReactNode } from 'react';
import { useGoBack } from '../navigation';
import { BackIcon } from './icons';

interface Props {
  title: string;
  /** 戻り先（親画面のパス）とボタンの文言。省略時は戻るボタンなし */
  back?: { parent: string; label: string };
  /** 右上の操作（設定ボタンなど） */
  action?: ReactNode;
}

/** 画面上部のヘッダー（ステータスバーの下に入り込まないよう safe-area を考慮） */
export function PageHeader({ title, back, action }: Props) {
  return (
    <header className="page-header">
      <div className="page-header__side">{back && <BackButton {...back} />}</div>
      <h1 className="page-header__title">{title}</h1>
      <div className="page-header__side page-header__side--end">{action}</div>
    </header>
  );
}

function BackButton({ parent, label }: { parent: string; label: string }) {
  const goBack = useGoBack(parent);
  return (
    <button type="button" className="header-button" onClick={goBack}>
      <BackIcon />
      <span>{label}</span>
    </button>
  );
}
