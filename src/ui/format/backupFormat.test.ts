import { describe, expect, it } from 'vitest';
import { formatBackupSummary, restoreConfirmMessage } from './backupFormat';

const full = { checklistCount: 2, sourceCount: 3, hasSettings: true, stampCount: 12 };
const listsOnly = { checklistCount: 2, sourceCount: null, hasSettings: false, stampCount: null };

describe('バックアップの文言（design.md 5.21）', () => {
  it('入っているものだけを書く', () => {
    expect(formatBackupSummary(full)).toBe('リスト2件・資料3件・設定・スタンプ12こ');
    expect(formatBackupSummary({ ...full, sourceCount: 0, stampCount: 0 })).toBe('リスト2件・資料0件・設定・スタンプ0こ');
    expect(formatBackupSummary(listsOnly)).toBe('リスト2件');
  });

  it('全部入りの確認文', () => {
    expect(restoreConfirmMessage('b.json', full, false)).toBe(
      '「b.json」には、リスト2件・資料3件・設定・スタンプ12こが入っています。\n今のリスト・登録した資料・設定は消えて、すべてこの内容に置き換わります。\nスタンプは消さずに、無い日の分だけ足します。',
    );
    expect(restoreConfirmMessage('b.json', full, true)).toBe(
      '「b.json」には、リスト2件・資料3件・設定・スタンプ12こが入っています。\n世帯のリスト・登録した資料・設定が、すべてこの内容に置き換わります。\nスタンプは消さずに、無い日の分だけ足します。\nパートナーの端末にも反映されます。',
    );
  });

  it('リストだけのファイルは、ほかは今のままと書く', () => {
    expect(restoreConfirmMessage('b.json', listsOnly, false)).toBe(
      '「b.json」には、リスト2件が入っています。\n今のリストは消えて、すべてこの内容に置き換わります。\n登録した資料・設定・スタンプは今のままです。',
    );
  });
});
