# 持ち物チェックリスト 設計書

- 作成日: 2026-11-28
- 更新: 2026-11-28 確認事項 Q1・Q2・Q7 の回答を反映（自動の毎日リセットを廃止し手動リセット＋最終チェック日時表示に変更、数量は1タップで全部、バックアップ機能を追加）
- 更新: 2026-11-28 確認事項 Q13・Q14 の回答を反映（第2段階で「誰がチェック／リセットしたか」を表示、バックアップ復元は全置き換えで確定）
- 更新: 2026-11-28 確認事項 Q3〜Q6・Q8〜Q12 の回答を反映（第2段階はオンライン前提・世帯単位で全リスト共有・後勝ち、将来の複製機能を考慮）
- 更新: 2026-11-28 第1段階の実装に合わせて修正（BackupService の Serializer、持ち物削除の位置、updatedAt の更新範囲）
- 更新: 2026-11-28 端末の時計がリセット時刻より遅れていてもチェックできるよう、チェック時刻を「リセット時刻＋1ミリ秒」以上にするルールを追加（6.1）
- 更新: 2026-11-28 ChecklistService と BackupService の変更操作を共通の `SerialExecutor` で1つずつ実行するように変更（2.3）
- 更新: 2026-11-28 保存データがアプリより新しい形式のときは読み書きせずエラー表示、壊れたデータを読み飛ばしたときは一覧画面で知らせるように変更（3章・5.2）
- 更新: 2026-11-28 持ち物の削除を、編集シート内のボタンから「行の右端のゴミ箱→確認ダイアログ」に変更（4.1）。アプリアイコンをイラストに変更
- 更新: 2026-11-28 確認事項 Q15 の回答を反映（第2段階のログインはメールの6桁コード方式、世帯への招待も招待コード入力にする。5.6）
- 対象: 第1段階（ローカル保存・1端末）。第2段階（夫婦共有・サーバー保存）を見越した設計とする。

---

## 0. 概要

### 目的
子どもの保育園の持ち物の忘れ物を防ぐ。保育園以外（旅行、公園など）にも使える汎用の持ち物チェックリスト。

### 前提
- iPhone の Safari で「ホーム画面に追加」して使う PWA
- 公開先は GitHub Pages（`https://<user>.github.io/mochimono-check/`）
- 技術: TypeScript + Vite + React、テストは Vitest
- 片手操作前提（親指で届く範囲に主要操作を置く）

### リセットの考え方（Q1 回答より）
日付で自動的にチェックを外すことはしない。画面に**最終チェック日時**（例「昨日 21:30」）を表示し、利用者がそれとチェック状況を見て判断し、**リセットボタンを押したときだけ**チェックが外れる。

> 当初要件の「リセット方式をリストごとに選ぶ（毎日／手動）」は、この回答により「手動のみ＋最終チェック日時の表示」に置き換えた。前夜に翌日の準備をしても0時で消えない、という利点がある。

### レイヤー構成（全体像）

```
┌─────────────────────────────────────────┐
│ UI層 (React)                             │  表示・入力の受け渡しだけ
│   pages / components / hooks             │
└───────────────┬─────────────────────────┘
                │ 呼び出し
┌───────────────▼─────────────────────────┐
│ アプリケーション層                        │  ユースケース単位の手続き
│   ChecklistService / BackupService       │  （取得→ドメイン操作→保存の段取りのみ）
└───────┬───────────────────────┬─────────┘
        │ 使う                   │ 使う（インターフェース経由）
┌───────▼─────────┐   ┌─────────▼─────────────────────┐
│ ドメイン層       │   │ ChecklistRepository (interface) │ ← ドメイン層に定義
│ Checklist, Item │   └─────────▲─────────────────────┘
│ LocalDate ...   │             │ implements
│ 業務ルールはここ │   ┌─────────┴─────────────────────┐
└─────────────────┘   │ インフラ層                     │
                      │  LocalStorageChecklistRepository│ 第1段階
                      │  SupabaseChecklistRepository    │ 第2段階
                      └─────────────────────────────────┘
```

依存の向きは「UI → アプリケーション → ドメイン ← インフラ」。ドメイン層は React・localStorage・Supabase のどれにも依存しない。

---

## 1. ディレクトリ構成

```
mochimono-check/
├── CLAUDE.md
├── README.md
├── docs/
│   └── design.md                 # 本書
├── index.html
├── package.json
├── tsconfig.json
├── vite.config.ts                # base: '/mochimono-check/'、PWAプラグイン設定
├── vitest.config.ts              # （vite.config.ts に統合してもよい）
├── public/
│   ├── icons/                    # PWA用アイコン (192, 512, apple-touch-icon 180)
│   └── favicon.svg
├── .github/
│   └── workflows/
│       └── deploy.yml            # main への push で test → build → GitHub Pages
└── src/
    ├── main.tsx                  # エントリ。composition root を呼んで <App> を描画
    ├── App.tsx                   # ルーティング
    ├── composition.ts            # 依存の組み立て（どのRepository実装を使うかはここだけで決める）
    │
    ├── domain/                   # ドメイン層（純粋なTS。React/ブラウザAPIに依存しない）
    │   ├── checklist/
    │   │   ├── Checklist.ts
    │   │   ├── Checklist.test.ts
    │   │   ├── Item.ts
    │   │   ├── Item.test.ts
    │   │   ├── ChecklistRepository.ts   # リポジトリのインターフェース
    │   │   └── errors.ts                # DomainError など
    │   └── shared/
    │       ├── Clock.ts                 # 現在時刻の抽象（テストで固定できるように）
    │       ├── LocalDate.ts             # 「端末ローカルの日付」を扱う値オブジェクト
    │       ├── LocalDate.test.ts
    │       └── IdGenerator.ts           # ID採番の抽象
    │
    ├── application/              # アプリケーション層（ユースケース）
    │   ├── ChecklistService.ts
    │   ├── ChecklistService.test.ts     # InMemoryRepository を使ったテスト
    │   ├── BackupService.ts             # バックアップの書き出し・読み込み
    │   ├── ChecklistSerializer.ts       # JSON⇔ドメインの変換インターフェース（実装は infrastructure）
    │   └── BackupService.test.ts
    │
    ├── infrastructure/           # インフラ層（外部I/O）
    │   ├── repository/
    │   │   ├── LocalStorageChecklistRepository.ts
    │   │   ├── LocalStorageChecklistRepository.test.ts
    │   │   ├── InMemoryChecklistRepository.ts   # テスト・開発用
    │   │   └── (第2段階) SupabaseChecklistRepository.ts
    │   ├── serialization/
    │   │   ├── ChecklistDto.ts          # 保存形式の型（スキーマ v1）
    │   │   ├── ChecklistMapper.ts       # DTO ⇔ ドメインの変換（localStorage とバックアップで共用）
    │   │   ├── ChecklistMapper.test.ts
    │   │   └── migrations.ts            # schemaVersion の移行
    │   ├── backup/
    │   │   └── BackupFileGateway.ts     # ファイル保存（共有シート/ダウンロード）・ファイル選択
    │   ├── SystemClock.ts
    │   └── UuidGenerator.ts             # crypto.randomUUID()
    │
    └── ui/                       # UI層（React）
        ├── pages/
        │   ├── ListIndexPage.tsx        # リスト一覧
        │   ├── ChecklistPage.tsx        # チェック画面
        │   ├── ChecklistEditPage.tsx    # 持ち物の編集
        │   ├── ChecklistSettingsPage.tsx# リスト設定（名前・削除）
        │   └── AppSettingsPage.tsx      # アプリ設定（バックアップ）
        ├── components/
        │   ├── ItemRow.tsx
        │   ├── ReadyBanner.tsx          # 「準備OK」表示
        │   ├── LastCheckedLabel.tsx     # 「最終チェック：昨日 21:30」表示
        │   ├── BottomActionBar.tsx      # 画面下部の主要ボタン群
        │   ├── ItemEditorSheet.tsx      # 持ち物の追加・編集シート
        │   ├── ConfirmDialog.tsx
        │   └── QuantityStepper.tsx
        ├── format/
        │   └── formatRelativeDateTime.ts# 「今日 7:30」「昨日 21:10」「11/25 8:00」の整形（表示専用）
        ├── hooks/
        │   ├── useChecklists.ts         # 一覧の購読
        │   ├── useChecklist.ts          # 1リストの購読
        │   └── useNow.ts                # 日付変化・アプリ復帰を検知して「今日/昨日」表示を更新
        ├── ServiceContext.tsx           # サービスを Context で配布
        └── styles/
```

- テストは対象ファイルと同じ場所に `*.test.ts` で置く。
- `domain/` から `application/` `infrastructure/` `ui/` を import することは禁止（ESLint の `no-restricted-imports` で機械的に縛る）。
- `domain/` では引数なしの `new Date()`・`Date.now()`（`no-restricted-syntax`）と `window` `localStorage` `document` `navigator` `crypto`（`no-restricted-globals`）も ESLint で禁止する。現在時刻は `now`、ID は `IdGenerator` で外から渡す。

---

## 2. ドメインモデル

### 2.1 設計方針

- **イミュータブル**：`Checklist` の操作メソッドは自身を変更せず、新しい `Checklist` を返す。React の状態更新（参照比較）と相性がよく、テストもしやすい。
- **集約**：`Checklist` を集約ルートとし、`Item` は必ず `Checklist` 経由で操作する（並び順や「準備OK」判定はリスト全体の整合性が必要なため）。
- **時刻は引数で渡す**：`now: Date` をメソッド引数で受け取る。ドメイン層は `new Date()` を直接呼ばない。
- **「チェック済み」は保存値ではなく導出値**：Item は「いつチェックしたか（`checkedAt`）」だけを持ち、「今チェック済みか」はリストの最終リセット時刻（`lastResetAt`）との比較で決める（詳細は 6章）。

### 2.2 クラス一覧

#### `Checklist`（集約ルート）

責務: 1つの持ち物リスト。持ち物の追加・編集・削除・並べ替え、消し込み、リセット、「準備OK」判定、最終チェック日時の算出の業務ルールを持つ。

| プロパティ | 型 | 説明 |
|---|---|---|
| `id` | `ChecklistId`（string） | UUID |
| `name` | `string` | リスト名（1〜30文字、前後空白除去） |
| `items` | `readonly Item[]` | 並び順どおりの配列 |
| `lastResetAt` | `Date \| null` | 最後にリセットした時刻 |
| `createdAt` | `Date` | 作成日時 |
| `updatedAt` | `Date` | リスト自体（名前・リセット・並び順・持ち物の追加/削除）の更新日時 |

| メソッド | 説明 |
|---|---|
| `static create(params: { id, name, now }): Checklist` | 新規作成。名前をバリデーション |
| `static restore(snapshot): Checklist` | 保存データからの復元（バリデーションのみ、時刻は更新しない） |
| `rename(name, now): Checklist` | 名前変更 |
| `addItem(params: { id, name, quantity }, now): Checklist` | 末尾に持ち物を追加 |
| `updateItem(itemId, changes: { name?, quantity? }, now): Checklist` | 持ち物の名前・数量を変更 |
| `removeItem(itemId, now): Checklist` | 持ち物を削除 |
| `moveItem(itemId, toIndex, now): Checklist` | 並べ替え（指定位置へ移動） |
| `toggleItem(itemId, now): Checklist` | 消し込み／解除の切り替え |
| `isItemChecked(itemId): boolean` | 現在チェック済みか（6章のルール） |
| `checkedCount(): number` | チェック済みの数 |
| `isReady(): boolean` | 全部消し込み済みか（持ち物0件のときは `false`） |
| `lastCheckedAt(): Date \| null` | 最終チェック日時。チェック済みの持ち物の `checkedAt` の最大値。1件もなければ `null` |
| `reset(now): Checklist` | 全チェックを外す（`lastResetAt = now`） |
| `toSnapshot(): ChecklistSnapshot` | 永続化用のプレーンオブジェクトを返す |

存在しない `itemId` を指定したときは `ItemNotFoundError`（`DomainError` のサブクラス）を投げる。

> 自動リセットを廃止したため、判定系メソッド（`isItemChecked` / `isReady` 等）は `now` を必要としない。

#### `Item`（エンティティ）

責務: 持ち物1件。名前・数量のバリデーションと、チェック時刻の保持。

| プロパティ | 型 | 説明 |
|---|---|---|
| `id` | `ItemId`（string） | UUID |
| `name` | `string` | 1〜30文字、前後空白除去 |
| `quantity` | `number` | 1〜99 の整数。1のときは UI で「×1」を表示しない |
| `sortOrder` | `number` | 並び順（小さいほど上）。5.2参照 |
| `checkedAt` | `Date \| null` | 最後にチェックした時刻。未チェックなら `null` |
| `createdAt` | `Date` | |
| `updatedAt` | `Date` | この持ち物の更新日時（チェック操作でも更新） |

| メソッド | 説明 |
|---|---|
| `static create(params, now): Item` | |
| `withName(name, now): Item` / `withQuantity(q, now): Item` | 値を変えた新インスタンス |
| `check(now): Item` / `uncheck(now): Item` | `checkedAt` を設定／`null` に |
| `get label(): string` | 「着替え ×3」のような表示文字列（数量1なら名前のみ） |

- 数量のある持ち物（着替え×3 など）も**1タップで全部チェック済み**とする（Q2 回答）。
- 「今チェック済みか」は Item 単体では決められない（リストの `lastResetAt` が必要）ため、`Checklist` 側の責務とする。

#### `LocalDate`（値オブジェクト）

責務: 端末のタイムゾーンでの「年月日」。`LocalDate.fromDate(date)`、`equals`、`daysBetween` を持つ。最終チェック日時を「今日／昨日／日付」で表示する際の判定に使う（表示文字列の整形自体は UI 層の `formatRelativeDateTime`）。

#### `Clock` / `IdGenerator`（インターフェース）

```ts
export interface Clock { now(): Date }
export interface IdGenerator { generate(): string }
```

アプリケーション層が使う。本番は `SystemClock` / `UuidGenerator`、テストでは固定値の実装を渡す。

### 2.3 アプリケーション層

#### `ChecklistService`

UI からはこのクラスを呼ぶ。中身は「取得 → ドメインのメソッドを呼ぶ → 保存」の段取りのみで、業務ルールは書かない。

```ts
export class ChecklistService {
  constructor(
    private readonly repo: ChecklistRepository,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
    private readonly serial: SerialExecutor = new SerialExecutor(), // BackupService と共有する
  ) {}

  listAll(): Promise<Checklist[]>;
  get(id: ChecklistId): Promise<Checklist | null>;
  createChecklist(name: string): Promise<Checklist>;
  renameChecklist(id: ChecklistId, name: string): Promise<Checklist>;
  deleteChecklist(id: ChecklistId): Promise<void>;
  addItem(id: ChecklistId, name: string, quantity: number): Promise<Checklist>;
  updateItem(id: ChecklistId, itemId: ItemId, changes: { name?: string; quantity?: number }): Promise<Checklist>;
  removeItem(id: ChecklistId, itemId: ItemId): Promise<Checklist>;
  moveItem(id: ChecklistId, itemId: ItemId, toIndex: number): Promise<Checklist>;
  toggleItem(id: ChecklistId, itemId: ItemId): Promise<Checklist>;
  reset(id: ChecklistId): Promise<Checklist>;
  subscribe(listener: () => void): () => void; // リポジトリの変更通知を中継
}
```

#### `BackupService`（Q7 回答で追加）

```ts
export class BackupService {
  constructor(
    private readonly repo: ChecklistRepository,
    private readonly clock: Clock,
    private readonly serializer: ChecklistSerializer, // JSONの解析・移行・検証（実装: infrastructure の JsonChecklistSerializer）
    private readonly serial: SerialExecutor = new SerialExecutor(), // ChecklistService と共有する
  ) {}

  /** 全リストを保存形式（5章）と同じJSON文字列にする */
  exportAll(): Promise<{ fileName: string; json: string }>;

  /** JSON文字列を検証し、全リストを置き換える。検証に失敗したら何も変更せずエラー */
  importReplacingAll(json: string): Promise<{ checklistCount: number }>;
}
```

- ファイル名: `mochimono-check-backup-YYYYMMDD-HHmm.json`
- 変更操作の直列化: `ChecklistService` の変更系メソッド（取得→操作→保存）と `importReplacingAll` の `replaceAll` は、composition root で作った**1つの `SerialExecutor`（`application/SerialExecutor.ts`）を共有**し、受け付けた順に1つずつ実行する。実行中の消し込みが復元の後に保存されて、復元した内容を上書きするのを防ぐ。
- JSON の形式は localStorage の保存形式（5.2）と同一とし、`ChecklistMapper` と `migrations` を共用する。古いバージョンのバックアップも読み込める。
- アプリケーション層はインフラ層を import できないため、JSON の解析・移行・検証は `ChecklistSerializer` インターフェース越しに行う（実装は `ChecklistMapper` と `migrations` を使う `JsonChecklistSerializer`）。
- ファイルの保存・選択というブラウザ依存部分は `infrastructure/backup/BackupFileGateway.ts` に分離する。
  - 書き出し: iOS では Web Share API（`navigator.share({ files })`）で共有シートを出し、「ファイルに保存」や AirDrop・LINE 等で送れるようにする。使えない環境では `<a download>` でダウンロード。
  - 読み込み: `<input type="file" accept="application/json">`。
- バックアップは、Safari 本体 ⇔ ホーム画面版の引っ越し、機種変更、そして**第2段階で Supabase へ移行するときの取り込み元**としても使える。

> 判断: 要件では「ドメイン / リポジトリ / UI」の3層だが、UI がリポジトリとドメインを直接組み合わせると「取得→操作→保存」の手続きがコンポーネントに散らばる。それを避けるため薄いアプリケーション層を1枚挟む（8章参照）。

---

## 3. リポジトリのインターフェース定義

`src/domain/checklist/ChecklistRepository.ts`

```ts
import type { Checklist, ChecklistId } from './Checklist';

export interface ChecklistRepository {
  /** すべてのリストを取得（並び順は作成日時の昇順） */
  findAll(): Promise<Checklist[]>;

  /** 1件取得。存在しなければ null */
  findById(id: ChecklistId): Promise<Checklist | null>;

  /** 新規・更新どちらもこれで保存（upsert）。持ち物も含めて集約単位で保存する */
  save(checklist: Checklist): Promise<void>;

  /** 削除。存在しなくてもエラーにしない */
  delete(id: ChecklistId): Promise<void>;

  /** 全リストを置き換える（バックアップの読み込み用）。途中で失敗したら元の状態を保つ */
  replaceAll(checklists: Checklist[]): Promise<void>;

  /**
   * 変更通知の購読。戻り値は購読解除関数。
   * 第1段階: 同じ端末の別タブ（storage イベント）と自分自身の save/delete で通知
   * 第2段階: Supabase Realtime でパートナー端末の変更も通知
   */
  subscribe(listener: (event: ChecklistChangeEvent) => void): () => void;

  /**
   * 読み込み時に壊れたデータを読み飛ばしていたら、その報告を1回だけ返す（以後は null）。
   * 第2段階の Supabase 実装では常に null でよい。
   */
  takeSkippedDataReport(): Promise<SkippedDataReport | null>;
}

export type ChecklistChangeEvent =
  | { type: 'saved'; id: ChecklistId }
  | { type: 'deleted'; id: ChecklistId }
  | { type: 'replacedAll' };

/** 壊れていて読み飛ばしたデータがあった。backedUp は元のデータを退避できたか */
export interface SkippedDataReport {
  backedUp: boolean;
}

/** 保存データがこのアプリより新しい形式（新しいバージョンのアプリで保存された）。読み書きはすべてこのエラーになる */
export class NewerDataVersionError extends Error {}
```

### 設計上のポイント
- **最初から `Promise` を返す**。localStorage は同期APIだが、Supabase は非同期。今から非同期にしておけば、差し替え時に UI・アプリケーション層を書き換えずに済む。
- **集約単位で保存**（`save(checklist)`）。第1段階はリスト全体を JSON で書き込むだけ。第2段階の Supabase 実装では、内部で `updatedAt` を比較して変更のあった行（リスト行・持ち物行）だけを upsert する。インターフェースは変えない。
- **`subscribe` を第1段階から用意**しておく。UI は「保存したら自分で再取得」ではなく「通知を受けたら再取得」で作る。これで共有時に相手の消し込みが自然に反映される。
- **読み込みの異常はリポジトリが型で伝える**。新しい形式のデータは `NewerDataVersionError`（読み書きとも拒否）、読み飛ばした壊れたデータは `takeSkippedDataReport()`。`ChecklistService` が同名のメソッドで中継し、UI はそれを見て文言を出す（5.2）。
- 実装:
  - `LocalStorageChecklistRepository`: キー `mochimono-check:v1` に全リストを1つの JSON として保存（5章）。読み込み時にマイグレーションを適用。`replaceAll` は1キーへの1回の書き込みなので原子的。
  - `InMemoryChecklistRepository`: テスト用。Map で保持。
  - `SupabaseChecklistRepository`（第2段階）: テーブル `checklists` / `items`、Row Level Security で「同じ世帯のユーザーのみ」読み書き可能にする。`replaceAll` は世帯内データの置き換え（初回移行用）。

---

## 4. 画面一覧と画面遷移

### 4.1 画面一覧

| # | 画面 | URL（ハッシュ） | 主な内容 |
|---|---|---|---|
| S1 | リスト一覧 | `#/` | リストのカード一覧（名前、進捗「3/7」、準備OKバッジ、最終チェック日時）。画面下部に「＋ リストを作成」。右上に「⚙」（アプリ設定） |
| S2 | チェック画面 | `#/lists/:id` | 上部に進捗と**最終チェック日時**。持ち物の行（行全体がタップ領域）。全部済むと「準備OK」バナー。下部に「リセット」「編集」 |
| S3 | 持ち物編集 | `#/lists/:id/edit` | 持ち物の追加・名前/数量の編集（行の名前部分をタップ）・並べ替え（↑↓）・削除（行の右端のゴミ箱→確認ダイアログ）。下部に「完了」「＋ 持ち物を追加」 |
| S4 | リスト設定 | `#/lists/:id/settings` | リスト名変更、リストの削除 |
| S5 | アプリ設定 | `#/settings` | バックアップを書き出す／バックアップから復元する |
| D1 | リスト作成シート | （S1上のシート） | 名前を入力 |
| D2 | 持ち物編集シート | （S3上のシート） | 名前、数量（ステッパー）を入力 |
| D3 | 確認ダイアログ | （各画面上） | 削除・リセット・復元の確認 |

### 4.2 画面遷移

```
          ┌──────────────── 戻る ────────────────┐
          ▼                                       │
   [S1 リスト一覧] ──カードをタップ──▶ [S2 チェック画面] ──「編集」──▶ [S3 持ち物編集]
    │  │    ▲                             │   ▲                             │
    │ 「＋作成」│作成完了→S3へ            「⚙」  └──────── 完了/戻る ───────────┘
    │  ▼    │                             ▼
    │ (D1 作成シート)                 [S4 リスト設定] ──削除確定──▶ [S1]
   「⚙」
    ▼
   [S5 アプリ設定] ──復元確定──▶ [S1]
```

- 新規作成後は、そのリストの S3（持ち物編集）へ遷移する（空のリストでチェック画面を見せても意味がないため）。
- S2 は「使う」画面、S3/S4 は「整える」画面として分ける。チェック中の誤操作（うっかり削除・並べ替え）を防ぐため。

### 4.3 最終チェック日時の表示
- 表示値は `Checklist.lastCheckedAt()`（チェック済みの持ち物のうち最も新しいチェック時刻）。
- 表示形式（`formatRelativeDateTime`）:
  - 今日 → 「今日 7:30」
  - 昨日 → 「昨日 21:10」
  - それ以前 → 「11/25 8:00」（年が違えば「2025/11/25」）
  - チェックなし → 「まだチェックしていません」
- 今日以外のチェックが残っているときは、表示を少し目立たせ（例: 注意色＋アイコン）、リセットを判断しやすくする。ただし**自動では外さない**。
- アプリを開いたまま日付が変わったり、ホーム画面から復帰したときに「今日→昨日」の表示が変わるよう、`useNow` で `now` を更新して再描画する。

### 4.4 UI方針（片手操作）
- タップ領域は最小 48×48pt、持ち物の行は高さ 56pt 以上、行全体をタップ対象にする。
- 主要ボタン（作成・追加・リセット・編集）は**画面下部の固定バー**に置く。`env(safe-area-inset-bottom)` を考慮。
- リセットは確認ダイアログを出す（誤タップで全部外れるのを防ぐ）。
- 戻るボタンは左上に置くが、iOS の端スワイプでも戻れるよう履歴（ハッシュ）を正しく積む。
- チェック済みの行は取り消し線＋薄い色＋チェックアイコン。色だけに頼らない。
- 「準備OK」は画面上部に大きく表示し、軽いアニメーション（`prefers-reduced-motion` に配慮）。
- チェックしても持ち物の**位置は動かさない**（Q3。誤タップ防止）。
- 持ち物・リストの削除は確認ダイアログを出す（Q4）。
- 並べ替えは編集画面の「↑」「↓」ボタン（Q5）。先頭の↑・末尾の↓は無効表示。ドラッグ＆ドロップは使い勝手を見て将来検討（`moveItem(itemId, toIndex)` はどちらの操作にも使える）。
- ルーティングは GitHub Pages で 404 を避けるため **HashRouter**（`react-router` の `createHashRouter`）を使う。

### 4.5 PWA
- `vite-plugin-pwa` で manifest と Service Worker（オフラインキャッシュ）を生成。
- `display: standalone`、`start_url` / `scope` は `/mochimono-check/`。
- iOS 用に `apple-touch-icon`（180×180）、`apple-mobile-web-app-capable` 等の meta を `index.html` に記述。
- 起動時に `navigator.storage.persist()` を呼んで、データ削除されにくくする（効果は環境依存）。
- **注意**: iPhone ではホーム画面に追加したアプリの localStorage は Safari 本体とは別領域。Safari で作ったデータを引き継ぐにはバックアップの書き出し→読み込みを使う。

---

## 5. 保存データの形式

### 5.1 方針
- **ID は UUID（v4, `crypto.randomUUID()`）**：連番だと2台の端末で同時に作成したとき衝突する。UUID なら端末側で採番しても衝突しない。Supabase の `uuid` 型にもそのまま入る。
- **日時は ISO 8601 の UTC 文字列**（例 `"2026-11-28T07:30:00.000Z"`）。端末やサーバーのタイムゾーンに依存しない。
- **`createdAt` / `updatedAt` をリストと持ち物の両方に持つ**：第2段階で「どちらの変更が新しいか」を行単位で判断できる（最終更新優先）。
- **チェック状態は持ち物ごとの `checkedAt`、リセットはリストの `lastResetAt`**：リセット時に全持ち物を書き換えないため、夫婦の片方がリセットし、もう片方が同時に消し込んでも競合が起きにくい（6章）。`checkedAt` は最終チェック日時の表示にもそのまま使える。
- **並び順は `sortOrder: number`**：配列の位置ではなく数値で持つ。サーバーでは行ごとに保存するため配列順が使えない。
- **`schemaVersion`** を持ち、形式変更時は `migrations.ts` で移行する。バックアップファイルも同じ形式・同じ移行処理を使う。

### 5.2 localStorage（第1段階）／バックアップファイル

localStorage のキー: `mochimono-check:v1`
値（JSON）。バックアップファイルは同じ内容に `exportedAt` を加えたもの:

```json
{
  "schemaVersion": 1,
  "exportedAt": "2026-11-28T12:00:00.000Z",
  "checklists": [
    {
      "id": "6f1c2a8e-3b4d-4c5e-9f00-1a2b3c4d5e6f",
      "name": "保育園",
      "lastResetAt": "2026-11-28T06:50:00.000Z",
      "createdAt": "2026-11-28T07:00:00.000Z",
      "updatedAt": "2026-11-28T07:05:00.000Z",
      "items": [
        {
          "id": "0b9e...",
          "name": "着替え",
          "quantity": 3,
          "sortOrder": 1000,
          "checkedAt": "2026-11-28T12:10:00.000Z",
          "createdAt": "2026-11-28T07:01:00.000Z",
          "updatedAt": "2026-11-28T12:10:00.000Z"
        },
        {
          "id": "4a7d...",
          "name": "連絡帳",
          "quantity": 1,
          "sortOrder": 2000,
          "checkedAt": null,
          "createdAt": "2026-11-28T07:02:00.000Z",
          "updatedAt": "2026-11-28T07:02:00.000Z"
        }
      ]
    }
  ]
}
```

TypeScript の型（`ChecklistDto.ts`）:

```ts
export interface StorageRootV1 {
  schemaVersion: 1;
  exportedAt?: string; // バックアップファイルのみ
  checklists: ChecklistDtoV1[];
}
export interface ChecklistDtoV1 {
  id: string;
  name: string;
  lastResetAt: string | null;
  createdAt: string;
  updatedAt: string;
  items: ItemDtoV1[];
}
export interface ItemDtoV1 {
  id: string;
  name: string;
  quantity: number;
  sortOrder: number;
  checkedAt: string | null;
  createdAt: string;
  updatedAt: string;
}
```

- localStorage 読み込み時に形式チェックを行い、壊れたデータは読み飛ばして `console.warn`（アプリ全体を落とさない）。壊れた生データは `mochimono-check:corrupted:<timestamp>` に退避し、退避できたら本体を読めたリストだけで書き直す（退避できなければ本体は書き換えない）。
  - 読み飛ばしたことは利用者にも知らせる。リポジトリが `takeSkippedDataReport()` で1回だけ報告し、リスト一覧（S1）に「読み込めないデータがありました（バックアップ済み）」と表示する（退避できなかったときは「（バックアップ済み）」を付けない）。報告は1回の起動につき1回まで。
- **`schemaVersion` がアプリの対応より新しい**（新しいバージョンのアプリで保存した後、古いキャッシュのアプリが起動した等）ときは、壊れたデータとは扱わない。退避も書き直しもせず、読み込み・保存・削除・全置き換えをすべて `NewerDataVersionError` で拒否する（古いアプリで新しいデータを上書きしないため）。画面には「新しいバージョンのデータです。アプリを再読み込みしてください」と「再読み込み」ボタンを出す。
  - `schemaVersion` が整数でない・1未満などは従来どおり壊れたデータとして扱う。
- バックアップ読み込み時は**1件でも不正なら全体を拒否**し、何も変更しない（中途半端な復元を避ける）。
- `sortOrder` は 1000 刻みで採番し、移動時は前後の中間値を入れる。間隔が詰まったら（差が 1 未満）リスト内で振り直す。

### 5.3 Supabase（第2段階・参考）

```
households       (id uuid pk, created_at)
household_members(household_id fk, user_id fk → auth.users, pk(household_id, user_id))
checklists       (id uuid pk, household_id fk, name text,
                  last_reset_at timestamptz null, last_reset_by uuid null,
                  created_at, updated_at)
items            (id uuid pk, checklist_id fk, name text, quantity int, sort_order double precision,
                  checked_at timestamptz null, checked_by uuid null,
                  created_at, updated_at)
```

- 第1段階のJSONとフィールドが1対1対応するので、バックアップファイルからのアップロード（移行）も Mapper だけで済む。
- 夫婦でチェック状況を確認できるよう、第2段階では `checked_by`（誰がチェックしたか）・`last_reset_by`（誰がリセットしたか）を追加し、表示する（Q13 回答、5.4参照）。
- **共有の単位は世帯（household）**（Q9）。世帯のメンバー全員が、その世帯の全リストを読み書きできる。Row Level Security で「自分が所属する世帯のデータのみ」に制限する。招待は招待コードの入力で行う（ログイン方法と招待は 5.6）。
- **オンライン前提**（Q8）。Supabase のデータを正とし、操作はその場でサーバーに書き込む。送信待ちキューや論理削除（`deleted_at`）は持たず、削除は物理削除。
  - 通信できないときは操作をエラーにして「オフラインのため保存できませんでした」と表示する。直前に取得した内容は表示し続けてよい（読み取りのみ）。
- **競合は後勝ち**（Q10）。行（リスト・持ち物）単位で最後に書き込んだ内容が残る。チェックとリセットは別の項目（`checked_at` と `last_reset_at`）を書くので、互いを打ち消さない。相手の変更は Supabase Realtime で受け取り、`subscribe` 経由で画面に反映する。

### 5.4 「誰がチェック／リセットしたか」の扱い（第2段階、Q13 回答）

第1段階は1人で使うため記録しない。第2段階で次のように拡張する。

- **データ**: `schemaVersion: 2` で `Item.checkedBy: MemberId | null`、`Checklist.lastResetBy: MemberId | null` を追加。v1 → v2 の移行では両方 `null`（「不明」扱い）。
- **ドメイン**:
  - `Member`（値オブジェクト: `id`, `displayName` 例「パパ」「ママ」）を追加。
  - `toggleItem(itemId, now, by: MemberId)` / `reset(now, by: MemberId)` のように操作者を引数で受け取る（`now` と同じく外から注入）。チェックを外したときは `checkedBy = null`。
  - `lastChecked(): { at: Date; by: MemberId | null } | null`（`lastCheckedAt()` を拡張）、`lastReset(): { at; by } | null` を提供。
- **アプリケーション層**: `ChecklistService` が「今ログインしているメンバー」を取得する `CurrentMemberProvider`（インターフェース）を受け取り、ドメインに渡す。UI は操作者を意識しない。
- **表示**:
  - チェック画面上部: 「最終チェック：今日 7:30（パパ）」「リセット：今日 6:50（ママ）」
  - 各持ち物の行: チェック済みなら小さく「7:30 パパ」（今日以外なら「昨日 21:10 ママ」）
  - 記録がない（`null`）場合は名前を省略して日時のみ表示。
- 第1段階の UI コンポーネント（`LastCheckedLabel` など）は、名前を任意の引数として受け取れる形にしておき、第2段階で中身を差し替えずに済むようにする。

### 5.5 リストの複製（将来、Q11 回答）

「旅行」リストを旅行ごとに使い回すなどのために、将来リストの複製機能を入れる。今の設計で次のように実現できる（第1段階では作らない）。

- ドメイン: `Checklist.duplicate(params: { newId, newName, itemIds: () => ItemId }, now): Checklist`
  - 持ち物の名前・数量・並び順をコピーし、**ID は全部新しく採番**、チェック状態はすべて未チェック（`checkedAt = null`、`lastResetAt = null`）、`createdAt/updatedAt = now`。
  - ID 採番はドメインで行わず、関数として外から渡す（`now` と同じ考え方）。
- アプリケーション: `ChecklistService.duplicateChecklist(id, newName)`。
- UI: リスト設定（S4）に「このリストを複製」ボタン。既定の名前は「旅行のコピー」。
- データ形式の変更は不要。

### 5.6 ログインと世帯への招待（第2段階、Q15 回答）

#### ログイン：メールの6桁コード方式
Supabase Auth のメール OTP（ワンタイムコード）を使う。パスワードは使わない。

1. アプリでメールアドレスを入力し「コードを送る」（`supabase.auth.signInWithOtp({ email, options: { shouldCreateUser: true } })`）
2. メールに届いた6桁のコードを、**同じアプリの画面で**入力する（`supabase.auth.verifyOtp({ email, token, type: 'email' })`）
3. ログイン完了。セッションは端末に保存され、期限前に自動更新されるため、**次回以降の起動ではログイン操作は不要**

- **マジックリンク（メール内のリンクをタップ）方式を採らない理由**：iPhone ではホーム画面に追加したアプリと Safari 本体は保存領域が別で、メール内のリンクは Safari 本体で開く。そのため Safari 側だけがログイン状態になり、ホーム画面版はログインできない。コード入力ならホーム画面版の中で完結する。
- Supabase のメールテンプレートは、リンクではなく `{{ .Token }}`（6桁コード）を本文に表示するように変更する。
- 再ログインが必要になるのは、ログアウト・ホーム画面アイコンの削除/再追加・機種変更・Web サイトデータの削除のとき。
- コード入力欄は `inputMode="numeric"`・`autoComplete="one-time-code"` とし、iOS のキーボード上にメールから拾ったコードが候補表示されるようにする。
- コードの有効期限・再送の間隔・試行回数の制限は Supabase の設定に従う。画面には「コードを再送する」ボタンを置く。

#### 世帯への招待：招待コード方式
招待もリンクにすると同じく Safari 本体で開いてしまうため、**招待コードを入力する方式**にする。

1. 世帯を作った人（例：パパ）が設定画面で「招待コードを発行」→ 短いコード（例：`K7Q-4MZ`、有効期限24時間・1回限り）を表示
2. コードを LINE などで相手に伝える
3. 相手（例：ママ）はログイン後、「招待コードで参加」にコードを入力 → 同じ世帯のメンバーになる

- 招待コードはサーバー側（Supabase の関数/RPC）で発行・検証し、`household_invites`（`code`, `household_id`, `expires_at`, `used_at`）テーブルで管理する。
- 初回ログイン時に世帯に属していなければ「新しく世帯を作る」か「招待コードで参加」を選ぶ画面を出す。
- メンバーの表示名（「パパ」「ママ」など、5.4 の `Member.displayName`）は参加時に入力する。

#### 第1段階データの引き継ぎ
最初に世帯を作った人の端末にある localStorage のリストを、世帯のデータとしてアップロードする（「この端末のリストを共有に移す」）。データ形式は 5.2 と 5.3 が1対1対応しているため、Mapper の変換だけで済む。

---

## 6. チェック状態とリセットの判定方法

### 6.1 方式：「チェック済み」を時刻から導出する

チェック状態を `true/false` で保存せず、次のルールで**表示のたびに計算する**。

```
isChecked(item) =
      item.checkedAt != null
  AND (lastResetAt == null OR item.checkedAt > lastResetAt)
```

```ts
// domain/checklist/Checklist.ts 内（private）
function isCheckValid(checkedAt: Date | null, lastResetAt: Date | null): boolean {
  if (checkedAt === null) return false;
  if (lastResetAt !== null && checkedAt.getTime() <= lastResetAt.getTime()) return false;
  return true;
}
```

- **リセット**: リセットボタンで `lastResetAt = now` を入れるだけ。それ以前の `checkedAt` は全部無効になる。
- **日付による自動リセットはしない**（Q1 回答）。利用者は最終チェック日時（4.3）を見て、必要ならリセットボタンを押す。
- `toggleItem(itemId, now)`: `isChecked` が true なら `uncheck`（`checkedAt = null`）、false なら `check`（`checkedAt = max(now, lastResetAt + 1ミリ秒)`）。
  - 通常は `checkedAt = now`。ただし端末の時計が遅れている（第2段階ではパートナー端末の時計が進んでいてリセット時刻が未来になっている）と `now <= lastResetAt` となり、`checkedAt = now` ではチェックしても未チェックのままになる。それを防ぐため、チェック時刻を `lastResetAt` の1ミリ秒後に繰り上げる。持ち物の `updatedAt` も同じ時刻にする。
- `lastCheckedAt()`: `isChecked` が true の持ち物の `checkedAt` の最大値。リセット直後は `null`（「まだチェックしていません」）。

### 6.2 この方式を選んだ理由
1. **共有時に競合しにくい**：リセットは `lastResetAt` 1項目の更新で済み、全持ち物を書き換えない。片方がリセットした直後にもう片方がチェックしても、そのチェックは `checkedAt > lastResetAt` なので正しく残る。
2. **最終チェック日時がそのまま得られる**：`checkedAt` を持っているので追加の記録が要らない。
3. **将来の拡張が容易**：自動リセット（毎日・区切り時刻指定など）を後から足したくなったら、`isCheckValid` に「今日のチェックか」の条件を足すだけで済み、データ形式は変わらない。

### 6.3 「今日／昨日」の判定
- 最終チェック日時の表示（4.3）で使う。**端末のローカルタイムゾーン**の日付で比較する（`LocalDate`）。
- `checkedAt` は UTC で保存し、比較・表示のときにローカル日時へ変換する。

### 6.4 テストすべきケース（抜粋）
- 未チェック → toggle でチェック済み、もう一度 toggle で未チェック
- 何日経ってもチェック済みのまま（自動では外れない）
- `reset` 後は全件未チェック、`lastCheckedAt()` は `null`
- reset 後に再チェック → チェック済み（`checkedAt > lastResetAt`）
- reset と同時刻のチェックは無効（境界は `<=`）
- `now <= lastResetAt`（時計の遅れ）でも toggle でチェック済みになり、`checkedAt = lastResetAt + 1ミリ秒`
- `lastCheckedAt()`: 複数チェック済みなら最新の時刻、チェックを外した持ち物は対象外
- `isReady`: 0件なら false、全件チェックで true、1件でも未チェックなら false、持ち物を追加すると false に戻る
- 数量3の持ち物も1タップでチェック済み
- `LocalDate`: 23:59 と翌 0:00 は別の日、`daysBetween` が正しい
- `formatRelativeDateTime`: 今日／昨日／それ以前／年違い（UI層だが表示ロジックとしてテストする）
- `BackupService`: 書き出し→読み込みで同じ内容に戻る、不正なJSON・不正な項目で何も変更されない、旧バージョンが移行される
- タイムゾーン: テストは `TZ=Asia/Tokyo` で実行（`vitest` の設定で固定）

---

## 7. 実装の順番

各ステップで「動く／テストが通る」状態にしてコミットする。

| # | 内容 | 完了条件 |
|---|---|---|
| 1 | **プロジェクト雛形**：Vite + React + TS、Vitest、ESLint/Prettier、`base` 設定 | `npm run dev` で空画面、`npm test` が通る |
| 2 | **GitHub Pages デプロイ**：Actions で test → build → deploy | 公開URLで空画面が見える（早めに公開経路を確認しておく） |
| 3 | **ドメイン: LocalDate / Item / Checklist**（作成・追加・編集・削除・並べ替え・トグル・リセット・isReady・lastCheckedAt）＋テスト | ドメインのテストが全部通る（UIなし） |
| 4 | **リポジトリ: インターフェース + InMemory 実装**、**ChecklistService**＋テスト | サービス経由で一連の操作がテストで確認できる |
| 5 | **UI: チェック画面 S2**（InMemory＋固定のサンプルデータ）＋最終チェック日時表示＋リセット | スマホでタップして消し込み・準備OK表示・リセットができる |
| 6 | **永続化: DTO/Mapper/LocalStorage 実装**＋テスト、composition で差し替え | リロードしてもチェックが残る |
| 7 | **UI: リスト一覧 S1 + 作成シート D1** | 複数リストを作って行き来できる |
| 8 | **UI: 持ち物編集 S3 + D2**（追加・編集・削除・並べ替え） | 自分で保育園リストを作れる |
| 9 | **UI: リスト設定 S4**（名前変更・削除） | 第1段階のリスト・持ち物の機能要件をすべて満たす |
| 10 | **日付またぎの再描画（useNow）** | 0時またぎ・アプリ復帰で「今日→昨日」表示が更新される |
| 11 | **バックアップ: BackupService＋テスト、アプリ設定 S5** | 書き出したファイルから復元できる（iPhone の共有シートで保存できる） |
| 12 | **PWA 対応**（manifest、アイコン、Service Worker、iOS meta） | iPhone でホーム画面に追加し、オフラインでも起動できる |
| 13 | **仕上げ**：タップ領域・safe-area・アクセシビリティ・空状態の表示 | 実機で片手操作の確認 |

ステップ 5 で早めに「タップで消し込める」体験を作り、実機で触り心地を確認してから編集系を作る。

---

## 8. 設計上の判断と、迷った点・確認したい点

### 8.1 設計上の判断

| 判断 | 理由 | 代替案 |
|---|---|---|
| 日付による自動リセットを廃止し、最終チェック日時を表示して手動リセット | Q1 回答。前夜に準備しても0時で消えない。利用者が状況を見て判断できる | リストごとに毎日／手動を選ぶ（当初要件） |
| チェック状態を `checkedAt` と `lastResetAt` から導出する | 共有時に競合しにくい・最終チェック日時が自然に得られる・自動リセットを後から足せる（6.2） | `checked: boolean` を保存し、リセットで全件書き換える |
| チェック時刻は `max(now, lastResetAt + 1ミリ秒)` | 端末間・端末の時計のずれで `now <= lastResetAt` になっても、タップしたらチェックが付くようにする（6.1） | `checkedAt = now` のまま（時計がずれるとタップしても何も起きない） |
| 数量付きの持ち物も1タップで全部チェック | Q2 回答。操作が単純 | 1個ずつ数える（0/3→1/3…） |
| バックアップは保存形式と同じJSONで、読み込みは全置き換え | Q14 回答（シンプルな方）。形式・移行処理を共用でき、結果が予測しやすい | IDごとに `updatedAt` で新しい方を残すマージ |
| 誰がチェック／リセットしたかは第2段階で記録・表示 | Q13 回答。第1段階は利用者が1人なので不要。操作者は `now` と同様に引数で注入する（5.4） | 第1段階から端末名などを記録する |
| ドメインはイミュータブル | React の再描画判定と相性がよい。意図しない共有変更を防ぐ | ミュータブルなクラス＋明示的な通知 |
| 薄いアプリケーション層（ChecklistService / BackupService）を追加 | 「取得→操作→保存」を UI から追い出す。UIの責務を表示に限定 | UI のカスタムフックで直接リポジトリを使う |
| リポジトリは最初から非同期・購読付き | Supabase 差し替え時に上位層を変更しない | 第1段階は同期APIにして後で変える |
| 変更操作は共有の `SerialExecutor` で1つずつ実行 | リポジトリが非同期なので「取得→保存」の間に別の操作（復元を含む）が割り込むと上書きが起きる。サービスをまたいで順番を保証する | サービスごとにキューを持つ（復元と消し込みの順序が保証されない）、リポジトリ側でロック |
| ID は UUID、日時は UTC ISO 文字列 | 複数端末での採番衝突回避、タイムゾーン非依存 | 連番、ローカル時刻 |
| 並び順は数値 `sortOrder`（中間値挿入） | サーバーでは行単位保存になる。移動時に1行の更新で済む | 配列順のみ／毎回全件振り直し |
| localStorage は全データを1キーに保存 | 書き込みが原子的で、マイグレーションも1回で済む。データ量は小さい | リストごとにキーを分ける |
| 新しい `schemaVersion` のデータは読み書きせずエラー表示 | 古いアプリが「壊れている」と判断して空で書き直すと、新しいアプリで保存したデータが一覧から消えたように見え、次の保存で失われる | 壊れたデータとして退避し空から始める（当初の実装） |
| HashRouter | GitHub Pages は SPA のサブパスで 404 になるため | 404.html でリダイレクトする手法 |
| 持ち物0件のリストは「準備OK」にしない | 空のまま「準備OK」と出ると誤解を招く | 0件でも準備OK |
| チェック画面と編集画面を分ける | 使う場面での誤操作防止、片手での操作をシンプルに | 1画面でインライン編集 |
| 状態管理ライブラリは使わない | 規模が小さい。Context + フック + リポジトリ購読で足りる | Zustand / Redux |
| チェックしても位置固定、並べ替えは↑↓ボタン | Q3・Q5。誤タップ防止、実装が確実 | チェック済みを下へ移動、ドラッグ＆ドロップ |
| 削除・リセット・復元は確認ダイアログ | Q4・Q6。取り消し機能を持たずに済み、シンプル | 「元に戻す」トースト |
| 第2段階はオンライン前提・世帯単位で全リスト共有・後勝ち | Q8〜Q10。送信待ちキューや論理削除が不要になり、設計が軽い | オフライン同期、リストごとの共有設定、項目単位のマージ |
| 第2段階のログインはメールの6桁コード、招待は招待コード入力 | Q15。iPhone ではメール内のリンクが Safari 本体で開き、ホーム画面版にログイン状態が渡らないため。コード入力ならアプリ内で完結する（5.6） | マジックリンク、Apple でサインイン |
| 複製は将来機能として、ID採番を外から渡す `duplicate` を想定 | Q11。データ形式の変更なしで追加できる | テンプレートを別エンティティとして持つ |

### 8.2 迷った点・確認したい点

#### 回答済み
- **Q1. 毎日リセットの区切り時刻** → 自動リセットはせず、**最終チェック日時を画面に表示**し、それとチェック状況を見て**リセットボタンで手動リセット**する。
- **Q2. 数量の消し込み単位** → 「着替え×3」も**1タップで全部チェック**。
- **Q7. バックアップ機能** → **第1段階で入れる**（JSONの書き出し／読み込み）。最終的には夫婦でチェック状況を確認したい（第2段階の共有）。
- **Q13. 誰がチェックしたかの表示** → **表示する**（第2段階）。リストの最終チェック・最終リセットと、各持ち物のチェック者を表示（5.4）。
- **Q14. バックアップ復元の方式** → **シンプルな「全部置き換え」**。復元前に確認ダイアログで「今のデータは消えます」と明示する。

- **Q3. チェック済みの持ち物の並び** → **位置固定**（チェックしても動かさない）。
- **Q4. 削除の取り消し** → **確認ダイアログ**。
- **Q5. 並べ替えの操作方法** → ひとまず **↑↓ボタン**。
- **Q6. リセットの確認** → **確認ダイアログを出す**。
- **Q8. 共有時のオフライン対応** → **オンライン前提**。Supabase を正とし、送信待ちキュー・論理削除は持たない（5.3）。
- **Q9. 共有の単位** → **世帯単位で全リスト共有**（5.3）。
- **Q10. 同時編集の競合ルール** → **後勝ち**（5.3）。
- **Q11. テンプレート・複製** → **複製機能は将来欲しい**。設計で考慮（5.5）。第1段階では作らない。
- **Q12. タイムゾーン** → **端末のタイムゾーン**で「今日／昨日」を判定。
- **Q15. ログイン方法（第2段階）** → **メールに届く6桁のコードを入力する方式**（Supabase のメール OTP）。iPhone のホーム画面版でもアプリ内で完結し、次回以降の起動ではログイン不要。世帯への招待も同じ理由で招待コード入力にする（5.6）。

#### 未回答
- なし（第2段階の詳細は着手時に改めて確認する）
