import type { BackupSummary } from '../../application/backup/BackupContents';

/** 「リスト2件・資料3件・設定・スタンプ12こ」（ファイルに入っているものだけ。design.md 5.21） */
export function formatBackupSummary(s: BackupSummary): string {
  return [
    `リスト${s.checklistCount}件`,
    s.sourceCount !== null && `資料${s.sourceCount}件`,
    s.hasSettings && '設定',
    s.stampCount !== null && `スタンプ${s.stampCount}こ`,
  ]
    .filter((x) => x !== false)
    .join('・');
}

/** 復元の確認ダイアログの文。何が置き換わり、何を足し、何がそのままかを1行ずつ書く */
export function restoreConfirmMessage(fileName: string, s: BackupSummary, shared: boolean): string {
  const replaced = ['リスト', s.sourceCount !== null && '登録した資料', s.hasSettings && '設定'].filter((x) => x !== false).join('・');
  const kept = [s.sourceCount === null && '登録した資料', !s.hasSettings && '設定', s.stampCount === null && 'スタンプ']
    .filter((x) => x !== false)
    .join('・');
  return [
    `「${fileName}」には、${formatBackupSummary(s)}が入っています。`,
    shared ? `世帯の${replaced}が、すべてこの内容に置き換わります。` : `今の${replaced}は消えて、すべてこの内容に置き換わります。`,
    s.stampCount !== null && 'スタンプは消さずに、無い日の分だけ足します。',
    kept !== '' && `${kept}は今のままです。`,
    shared && 'パートナーの端末にも反映されます。',
  ]
    .filter((x) => x !== false)
    .join('\n');
}
