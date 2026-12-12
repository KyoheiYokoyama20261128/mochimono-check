/**
 * 通知（プッシュ通知。design.md 5.17・Q28）で、中継サーバー（worker/）・フロント（src/）・
 * Service Worker（public/push-sw.js）の間でやりとりする形。型と純粋な検証関数だけ（ブラウザ・Workers の API は使わない）。
 */

/** 本文の上限（ready・test。どちらも小さい） */
export const PUSH_LIMITS = {
  bodyMaxBytes: 4 * 1024,
  /** 購読の endpoint の長さの上限（push_subscriptions と同じ） */
  endpointMaxLength: 2048,
} as const;

/** POST /v1/push/config の応答。publicKey は VAPID の公開鍵（P-256 の 65 バイト、base64url・= なし） */
export interface PushConfigResponse {
  publicKey: string;
}

/** POST /v1/push/ready の本文（相手が準備OKにした。リスト名・表示名は中継サーバーがデータベースから読む） */
export interface PushReadyRequest {
  checklistId: string;
}

/** POST /v1/push/test の本文（この端末に試しに送る） */
export interface PushTestRequest {
  endpoint: string;
}

/** ready・test の応答（送った端末の数） */
export interface PushSendResponse {
  sent: number;
}

/**
 * 端末に送る通知の中身（暗号化して送る。Service Worker が通知に出す）。
 * path はアプリの中の場所（`/` か `/lists/<id>`）。tag は同じ種類・リストの通知を1つにまとめる印
 */
export interface PushMessage {
  title: string;
  body: string;
  path: string;
  tag: string;
}

/** 公開鍵の形（65 バイト = base64url で 87 文字） */
const PUBLIC_KEY = /^[A-Za-z0-9_-]{87}$/u;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;
/** 通知を押したときに開く場所の形（一覧かリストのチェック画面だけ） */
const MESSAGE_PATH = /^\/(lists\/[0-9A-Za-z-]{1,64})?$/u;

/**
 * 既知のプッシュサービス（Apple・Google・Mozilla・Microsoft）の https の URL か。
 * 中継サーバーは、ここに当てはまる送り先にだけ送る（データベースの private.is_push_endpoint と同じ規則）
 */
export const PUSH_ENDPOINT = /^https:\/\/([a-z0-9-]+\.)*(push\.apple\.com|fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)\/\S*$/u;

export function isPushEndpoint(value: unknown): value is string {
  return typeof value === 'string' && value.length <= PUSH_LIMITS.endpointMaxLength && PUSH_ENDPOINT.test(value);
}

/** 通知を押したときに開く場所として正しいか（一覧かリストのチェック画面） */
export function isPushPath(value: unknown): value is string {
  return typeof value === 'string' && MESSAGE_PATH.test(value);
}

/** Service Worker がアプリに送る「この場所を開く」（通知を押したとき） */
export const PUSH_NAVIGATE_MESSAGE = 'mochimono:navigate';

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function parsePushConfigResponse(value: unknown): PushConfigResponse | null {
  if (!isRecord(value) || typeof value.publicKey !== 'string' || !PUBLIC_KEY.test(value.publicKey)) return null;
  return { publicKey: value.publicKey };
}

export function validatePushReadyRequest(value: unknown): PushReadyRequest | null {
  if (!isRecord(value) || typeof value.checklistId !== 'string' || !UUID.test(value.checklistId)) return null;
  return { checklistId: value.checklistId.toLowerCase() };
}

export function validatePushTestRequest(value: unknown): PushTestRequest | null {
  if (!isRecord(value) || !isPushEndpoint(value.endpoint)) return null;
  return { endpoint: value.endpoint };
}

export function parsePushSendResponse(value: unknown): PushSendResponse | null {
  if (!isRecord(value) || typeof value.sent !== 'number' || !Number.isInteger(value.sent) || value.sent < 0) return null;
  return { sent: value.sent };
}

/** 通知の中身として正しいか（Service Worker と同じ確かめ方。題名は必須・場所は一覧かリスト） */
export function isPushMessage(value: unknown): value is PushMessage {
  return (
    isRecord(value) &&
    typeof value.title === 'string' &&
    value.title.length > 0 &&
    typeof value.body === 'string' &&
    isPushPath(value.path) &&
    typeof value.tag === 'string'
  );
}
