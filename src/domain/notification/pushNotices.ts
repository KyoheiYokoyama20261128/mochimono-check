import type { Checklist } from '../checklist/Checklist';

/**
 * 端末に送る通知の中身（design.md 5.17）。中継サーバーが暗号化して送り、Service Worker が出す。
 * 文に入れるのはリスト名・持ち物の名前・表示名だけ（登録情報の中身は入れない）
 */
export interface PushNotice {
  title: string;
  body: string;
  /** 押したときに開く場所（一覧 `/` か、リストのチェック画面 `/lists/<id>`） */
  path: string;
  /** 同じ種類・リストの通知を1つにまとめる印 */
  tag: string;
}

/** 通知の種類（重複を防ぐ印にも使う） */
export type NoticeKind = 'notReady' | 'upcoming' | 'partnerReady';

const listPath = (checklistId: string) => `/lists/${checklistId}`;

/** 相手が準備OKにした（その人のほかのメンバーの端末に送る） */
export function partnerReadyNotice(memberName: string, checklist: Pick<Checklist, 'id' | 'name'>): PushNotice {
  return {
    title: `「${checklist.name}」準備OK`,
    body: `${memberName}が準備OKにしました`,
    path: listPath(checklist.id),
    tag: `partnerReady:${checklist.id}`,
  };
}

/** 設定の［この端末に試しに送る］ */
export function testNotice(): PushNotice {
  return { title: '通知のテスト', body: 'この端末に通知が届きます。', path: '/', tag: 'test' };
}
