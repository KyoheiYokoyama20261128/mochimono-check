// 登録情報の画面（開いたときに読み込む。src/App.tsx）
import { InfoImportPage } from './InfoImportPage';

export { InfoImportPage } from './InfoImportPage';
export { InfoSourcePage } from './InfoSourcePage';
export { InfoSourcesPage } from './InfoSourcesPage';

/** 資料の差し替え（#/info/:id/replace） */
export function InfoReplacePage() {
  return <InfoImportPage replace />;
}
