# CLAUDE.md

このリポジトリで作業するときの方針。詳細な設計は `docs/design.md` を参照すること。

## プロジェクト概要
- 子どもの保育園などの持ち物チェックリスト Web アプリ（PWA）
- iPhone Safari の「ホーム画面に追加」で使う。公開先は GitHub Pages（`base: '/mochimono-check/'`）
- 第1段階: データは localStorage（実装済み）。第2段階: 夫婦で共有、Supabase に保存（詳細設計は `docs/design.md` 9章、設定手順は `docs/supabase-setup.md`）

## 技術スタック
- TypeScript（strict）+ Vite + React
- テスト: Vitest（`TZ=Asia/Tokyo` 固定）
- ルーティング: HashRouter（GitHub Pages 対策）
- PWA: vite-plugin-pwa
- 状態管理ライブラリは使わない（Context + フック + リポジトリの購読）

## コマンド（雛形作成後に有効）
- `npm run dev` 開発サーバー
- `npm test` テスト実行
- `npm run build` 本番ビルド
- `npm run lint` Lint

## アーキテクチャ（レイヤー）
依存の向き: `ui → application → domain ← infrastructure`

- `src/domain/` ドメイン層。`Checklist`（集約ルート）、`Item`、`LocalDate` など
  - 業務ルール（消し込み、リセット、準備OK判定、最終チェック日時、バリデーション）は**必ずここに書く**
  - React・localStorage・Supabase・`window` などに依存しない純粋な TypeScript
  - `new Date()` を直接呼ばない。現在時刻は `now: Date` を引数で受け取る
  - イミュータブル：操作メソッドは新しいインスタンスを返す
  - `ChecklistRepository` インターフェースもここに置く
- `src/application/` アプリケーション層。`ChecklistService`・`BackupService` が「取得 → ドメイン操作 → 保存」の段取りだけを行う。業務ルールは書かない
- `src/infrastructure/` リポジトリ実装（LocalStorage / InMemory / 将来 Supabase）、DTO・Mapper、`SystemClock` など
- `src/ui/` React コンポーネント。**ビジネスロジックを持たせない**。サービスを呼び、ドメインの問い合わせメソッド（`isItemChecked`, `isReady`, `lastCheckedAt` 等）で表示を決める
- `src/composition.ts` で依存を組み立てる。リポジトリ実装の差し替えはここだけで行う

## 重要な設計ルール
- **日付による自動リセットはしない**。最終チェック日時を表示し、利用者がリセットボタンを押したときだけチェックを外す
- 「チェック済み」は保存しない。`Item.checkedAt > Checklist.lastResetAt` で導出する（design.md 6章）。リセットは `lastResetAt` を更新するだけで、全持ち物は書き換えない
- 数量付きの持ち物（着替え×3 等）も1タップで全部チェック
- 「今日／昨日」の判定は端末ローカルのタイムゾーン
- ID は `crypto.randomUUID()`、日時は UTC の ISO 8601 文字列で保存
- リスト・持ち物ともに `createdAt` / `updatedAt` を持つ（共有時の競合判定用）
- 並び順は数値 `sortOrder`
- 保存形式を変えるときは `schemaVersion` を上げ、`migrations.ts` に移行処理を追加する（バックアップファイルも同じ形式・同じ移行処理）
- バックアップの読み込みは全置き換え。1件でも不正なら何も変更しない
- 第2段階はオンライン前提（Supabase が正、送信待ちキュー・論理削除なし）、世帯単位で全リスト共有、競合は後勝ち
- 第2段階のログインはメールの6桁コード（Supabase メール OTP）、世帯への招待は招待コード入力。iPhone のホーム画面版では Safari とストレージが別なので、メール内リンクでログインさせる方式は使わない（design.md 5.6）
- 第2段階で「誰がチェック／リセットしたか」（`checkedBy` / `lastResetBy`）を記録・表示する。操作者は `now` と同様に引数で注入する（design.md 5.4）。第1段階では記録しない
- リポジトリのメソッドは非同期（Promise）。UI は保存後に自分で再取得せず、`subscribe` の通知で更新する
- ビルド時に `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` が無ければローカルモード（第1段階と同じ動き）を保つ。テストは実際の Supabase に接続しない（偽物のゲートウェイを使う）
- `supabase/migrations/` の適用済みファイルは書き換えず、変更は新しいファイルで足す。テーブルには必ず RLS を付け、pgTAP（`supabase/tests/`）でテストする

## テスト方針
- ドメイン層のロジックには**必ずテストを書く**（新しいルール・メソッドを追加したら同時にテストも追加）
- 時刻が絡むテストは `now` を引数で注入して書く（タイマーのモックより優先）
- アプリケーション層は `InMemoryChecklistRepository` と固定の Clock / IdGenerator でテスト
- Mapper・LocalStorage 実装・バックアップは往復変換（保存→読み込みで同じになる）と壊れたデータの扱いをテスト
- テストファイルは対象と同じディレクトリに `*.test.ts`

## UI 方針
- スマホの片手操作前提。タップ領域は最小 48×48pt、持ち物の行は行全体をタップ可能に
- 主要ボタンは画面下部の固定バーに置く（`safe-area-inset-bottom` を考慮）
- チェック画面（使う）と編集画面（整える）を分ける
- チェック済みは色だけでなく取り消し線・アイコンでも示す
- チェックしても持ち物の位置は動かさない。並べ替えは↑↓ボタン
- 削除・リセット・バックアップ復元は確認ダイアログを出す
- UI の文言は日本語

## 進め方
- `docs/design.md` 7章「実装の順番」に沿って、小さく動く単位でコミットする
- 設計と食い違う変更をするときは、先に `docs/design.md` を更新する
- 未確定事項は `docs/design.md` 8.2「迷った点・確認したい点」を参照し、勝手に決めずに確認する
