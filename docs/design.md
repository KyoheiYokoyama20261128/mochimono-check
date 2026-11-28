# 持ち物チェックリスト 設計書

- 作成日: 2026-11-28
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

### レイヤー構成（全体像）

```
┌─────────────────────────────────────────┐
│ UI層 (React)                             │  表示・入力の受け渡しだけ
│   pages / components / hooks             │
└───────────────┬─────────────────────────┘
                │ 呼び出し
┌───────────────▼─────────────────────────┐
│ アプリケーション層 (ChecklistService)    │  ユースケース単位の手続き
│   リポジトリから取得 → ドメイン操作 → 保存 │  （取得・保存の段取りのみ）
└───────┬───────────────────────┬─────────┘
        │ 使う                   │ 使う（インターフェース経由）
┌───────▼─────────┐   ┌─────────▼─────────────────────┐
│ ドメイン層       │   │ ChecklistRepository (interface) │ ← ドメイン層に定義
│ Checklist, Item │   └─────────▲─────────────────────┘
│ ResetPolicy,    │             │ implements
│ Clock ...       │   ┌─────────┴─────────────────────┐
│ 業務ルールはここ │   │ インフラ層                     │
└─────────────────┘   │  LocalStorageChecklistRepository│ 第1段階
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
    │   │   ├── ResetPolicy.ts
    │   │   ├── ResetPolicy.test.ts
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
    │   └── ChecklistService.test.ts     # InMemoryRepository を使ったテスト
    │
    ├── infrastructure/           # インフラ層（外部I/O）
    │   ├── repository/
    │   │   ├── LocalStorageChecklistRepository.ts
    │   │   ├── LocalStorageChecklistRepository.test.ts
    │   │   ├── InMemoryChecklistRepository.ts   # テスト・開発用
    │   │   └── (第2段階) SupabaseChecklistRepository.ts
    │   ├── serialization/
    │   │   ├── ChecklistDto.ts          # 保存形式の型（スキーマ v1）
    │   │   ├── ChecklistMapper.ts       # DTO ⇔ ドメインの変換
    │   │   ├── ChecklistMapper.test.ts
    │   │   └── migrations.ts            # schemaVersion の移行
    │   ├── SystemClock.ts
    │   └── UuidGenerator.ts             # crypto.randomUUID()
    │
    └── ui/                       # UI層（React）
        ├── pages/
        │   ├── ListIndexPage.tsx        # リスト一覧
        │   ├── ChecklistPage.tsx        # チェック画面
        │   ├── ChecklistEditPage.tsx    # 持ち物の編集
        │   └── ChecklistSettingsPage.tsx# リスト設定（名前・リセット方式・削除）
        ├── components/
        │   ├── ItemRow.tsx
        │   ├── ReadyBanner.tsx          # 「準備OK」表示
        │   ├── BottomActionBar.tsx      # 画面下部の主要ボタン群
        │   ├── ItemEditorSheet.tsx      # 持ち物の追加・編集シート
        │   ├── ConfirmDialog.tsx
        │   └── QuantityStepper.tsx
        ├── hooks/
        │   ├── useChecklists.ts         # 一覧の購読
        │   ├── useChecklist.ts          # 1リストの購読
        │   └── useNow.ts                # 日付変化・アプリ復帰を検知して再描画
        ├── ServiceContext.tsx           # ChecklistService を Context で配布
        └── styles/
```

- テストは対象ファイルと同じ場所に `*.test.ts` で置く。
- `domain/` から `application/` `infrastructure/` `ui/` を import することは禁止（ESLint の `no-restricted-imports` で機械的に縛る）。

---

## 2. ドメインモデル

### 2.1 設計方針

- **イミュータブル**：`Checklist` の操作メソッドは自身を変更せず、新しい `Checklist` を返す。React の状態更新（参照比較）と相性がよく、テストもしやすい。
- **集約**：`Checklist` を集約ルートとし、`Item` は必ず `Checklist` 経由で操作する（並び順や「準備OK」判定はリスト全体の整合性が必要なため）。
- **時刻は引数で渡す**：`now: Date` をメソッド引数で受け取る。ドメイン層は `new Date()` を直接呼ばない（テストで日付をまたぐケースを再現するため）。
- **「チェック済み」は保存値ではなく導出値**：Item は「いつチェックしたか（`checkedAt`）」だけを持ち、「今チェック済みか」はリセット方式と現在時刻から計算する（詳細は 6章）。

### 2.2 クラス一覧

#### `Checklist`（集約ルート）

責務: 1つの持ち物リスト。持ち物の追加・編集・削除・並べ替え、消し込み、リセット、「準備OK」判定の業務ルールを持つ。

| プロパティ | 型 | 説明 |
|---|---|---|
| `id` | `ChecklistId`（string） | UUID |
| `name` | `string` | リスト名（1〜30文字、前後空白除去） |
| `resetPolicy` | `ResetPolicy` | `daily` / `manual` |
| `items` | `readonly Item[]` | 並び順どおりの配列 |
| `lastResetAt` | `Date \| null` | 最後に手動リセットした時刻 |
| `createdAt` | `Date` | 作成日時 |
| `updatedAt` | `Date` | リスト自体（名前・方式・リセット・並び順）の更新日時 |

| メソッド | 説明 |
|---|---|
| `static create(params: { id, name, resetPolicy, now }): Checklist` | 新規作成。名前をバリデーション |
| `static restore(snapshot): Checklist` | 保存データからの復元（バリデーションのみ、時刻は更新しない） |
| `rename(name, now): Checklist` | 名前変更 |
| `changeResetPolicy(policy, now): Checklist` | リセット方式の変更 |
| `addItem(params: { id, name, quantity }, now): Checklist` | 末尾に持ち物を追加 |
| `updateItem(itemId, changes: { name?, quantity? }, now): Checklist` | 持ち物の名前・数量を変更 |
| `removeItem(itemId, now): Checklist` | 持ち物を削除 |
| `moveItem(itemId, toIndex, now): Checklist` | 並べ替え（指定位置へ移動） |
| `toggleItem(itemId, now): Checklist` | 消し込み／解除の切り替え |
| `isItemChecked(itemId, now): boolean` | 現在チェック済みか（6章のルール） |
| `checkedCount(now): number` | チェック済みの数 |
| `isReady(now): boolean` | 全部消し込み済みか（持ち物0件のときは `false`） |
| `reset(now): Checklist` | 全チェックを外す（`lastResetAt = now`） |
| `toSnapshot(): ChecklistSnapshot` | 永続化用のプレーンオブジェクトを返す |

存在しない `itemId` を指定したときは `ItemNotFoundError`（`DomainError` のサブクラス）を投げる。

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

※ 「今チェック済みか」の判定は Item 単体では決められない（リストのリセット方式・リセット時刻が必要）ため、`Checklist` 側の責務とする。

#### `ResetPolicy`（値オブジェクト）

```ts
export type ResetPolicy = 'daily' | 'manual';
```

判定ロジック（6章）は `ResetPolicy.ts` 内の純粋関数 `isCheckStillValid(policy, checkedAt, lastResetAt, now)` として実装し、`Checklist` から呼ぶ。将来「毎週」「朝3時区切り」などを追加するときはここを拡張する（その時点で判別共用体 `{ kind: 'daily', boundaryHour: 3 }` などに変える）。

#### `LocalDate`（値オブジェクト）

責務: 端末のタイムゾーンでの「年月日」。`LocalDate.fromDate(date)`、`equals`、`isBefore`、`startOf(date): Date`（その日の0:00）を持つ。日付比較を文字列比較やミリ秒計算でバラバラに書かないための部品。

#### `Clock` / `IdGenerator`（インターフェース）

```ts
export interface Clock { now(): Date }
export interface IdGenerator { generate(): string }
```

アプリケーション層が使う。本番は `SystemClock` / `UuidGenerator`、テストでは固定値の実装を渡す。

### 2.3 アプリケーション層：`ChecklistService`

UI からはこのクラスだけを呼ぶ。中身は「取得 → ドメインのメソッドを呼ぶ → 保存」の段取りのみで、業務ルールは書かない。

```ts
export class ChecklistService {
  constructor(
    private readonly repo: ChecklistRepository,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
  ) {}

  listAll(): Promise<Checklist[]>;
  get(id: ChecklistId): Promise<Checklist | null>;
  createChecklist(name: string, resetPolicy: ResetPolicy): Promise<Checklist>;
  renameChecklist(id: ChecklistId, name: string): Promise<Checklist>;
  changeResetPolicy(id: ChecklistId, policy: ResetPolicy): Promise<Checklist>;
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

  /**
   * 変更通知の購読。戻り値は購読解除関数。
   * 第1段階: 同じ端末の別タブ（storage イベント）と自分自身の save/delete で通知
   * 第2段階: Supabase Realtime でパートナー端末の変更も通知
   */
  subscribe(listener: (event: ChecklistChangeEvent) => void): () => void;
}

export type ChecklistChangeEvent =
  | { type: 'saved'; id: ChecklistId }
  | { type: 'deleted'; id: ChecklistId };
```

### 設計上のポイント
- **最初から `Promise` を返す**。localStorage は同期APIだが、Supabase は非同期。今から非同期にしておけば、差し替え時に UI・アプリケーション層を書き換えずに済む。
- **集約単位で保存**（`save(checklist)`）。第1段階はリスト全体を JSON で書き込むだけ。第2段階の Supabase 実装では、内部で `updatedAt` を比較して変更のあった行（リスト行・持ち物行）だけを upsert する。インターフェースは変えない。
- **`subscribe` を第1段階から用意**しておく。UI は「保存したら自分で再取得」ではなく「通知を受けたら再取得」で作る。これで共有時に相手の消し込みが自然に反映される。
- 実装:
  - `LocalStorageChecklistRepository`: キー `mochimono-check:v1` に全リストを1つの JSON として保存（5章）。読み込み時にマイグレーションを適用。
  - `InMemoryChecklistRepository`: テスト・Storybook等用。Map で保持。
  - `SupabaseChecklistRepository`（第2段階）: テーブル `checklists` / `items`、Row Level Security で「同じ世帯のユーザーのみ」読み書き可能にする。

---

## 4. 画面一覧と画面遷移

### 4.1 画面一覧

| # | 画面 | URL（ハッシュ） | 主な内容 |
|---|---|---|---|
| S1 | リスト一覧 | `#/` | リストのカード一覧（名前、進捗「3/7」、準備OKバッジ）。画面下部に「＋ リストを作成」 |
| S2 | チェック画面 | `#/lists/:id` | 持ち物の行（行全体がタップ領域）。上部に進捗、全部済むと「準備OK」バナー。下部に「リセット」「編集」 |
| S3 | 持ち物編集 | `#/lists/:id/edit` | 持ち物の追加・名前/数量の編集・削除・並べ替え。下部に「＋ 持ち物を追加」 |
| S4 | リスト設定 | `#/lists/:id/settings` | リスト名変更、リセット方式（毎日／手動）、リストの削除 |
| D1 | リスト作成シート | （S1上のシート） | 名前、リセット方式を入力 |
| D2 | 持ち物編集シート | （S3上のシート） | 名前、数量（ステッパー）を入力 |
| D3 | 確認ダイアログ | （各画面上） | 削除・リセットの確認 |

### 4.2 画面遷移

```
          ┌──────────────── 戻る ────────────────┐
          ▼                                       │
   [S1 リスト一覧] ──カードをタップ──▶ [S2 チェック画面] ──「編集」──▶ [S3 持ち物編集]
      │    ▲                              │   ▲                             │
      │    │                              │   └──────── 完了/戻る ───────────┘
  「＋作成」 │作成完了→S2へ              「⚙」
      ▼    │                              ▼
   (D1 作成シート)                   [S4 リスト設定] ──削除確定──▶ [S1]
```

- 新規作成後は、そのリストの S3（持ち物編集）へ遷移する（空のリストでチェック画面を見せても意味がないため）。
- S2 は「使う」画面、S3/S4 は「整える」画面として分ける。チェック中の誤操作（うっかり削除・並べ替え）を防ぐため。

### 4.3 UI方針（片手操作）
- タップ領域は最小 48×48pt、持ち物の行は高さ 56pt 以上、行全体をタップ対象にする。
- 主要ボタン（作成・追加・リセット・編集）は**画面下部の固定バー**に置く。`env(safe-area-inset-bottom)` を考慮。
- 戻るボタンは左上に置くが、iOS の端スワイプでも戻れるよう履歴（ハッシュ）を正しく積む。
- チェック済みの行は取り消し線＋薄い色＋チェックアイコン。色だけに頼らない。
- 「準備OK」は画面上部に大きく表示し、軽いアニメーション（`prefers-reduced-motion` に配慮）。
- 並べ替えは第1段階では編集画面の「↑」「↓」ボタン、またはドラッグハンドル（確認したい点 Q5）。
- ルーティングは GitHub Pages で 404 を避けるため **HashRouter**（`react-router` の `createHashRouter`）を使う。

### 4.4 PWA
- `vite-plugin-pwa` で manifest と Service Worker（オフラインキャッシュ）を生成。
- `display: standalone`、`start_url` / `scope` は `/mochimono-check/`。
- iOS 用に `apple-touch-icon`（180×180）、`apple-mobile-web-app-capable` 等の meta を `index.html` に記述。
- 起動時に `navigator.storage.persist()` を呼んで、データ削除されにくくする（効果は環境依存）。

---

## 5. 保存データの形式

### 5.1 方針
- **ID は UUID（v4, `crypto.randomUUID()`）**：連番だと2台の端末で同時に作成したとき衝突する。UUID なら端末側で採番しても衝突しない。Supabase の `uuid` 型にもそのまま入る。
- **日時は ISO 8601 の UTC 文字列**（例 `"2026-11-28T07:30:00.000Z"`）。端末やサーバーのタイムゾーンに依存しない。
- **`createdAt` / `updatedAt` をリストと持ち物の両方に持つ**：第2段階で「どちらの変更が新しいか」を行単位で判断できる（最終更新優先）。
- **チェック状態は持ち物ごとの `checkedAt`、リセットはリストの `lastResetAt`**：リセット時に全持ち物を書き換えないため、夫婦の片方がリセットし、もう片方が同時に消し込んでも、競合が起きにくい（6章）。
- **並び順は `sortOrder: number`**：配列の位置ではなく数値で持つ。サーバーでは行ごとに保存するため配列順が使えない。
- **`schemaVersion`** を持ち、形式変更時は `migrations.ts` で移行する。

### 5.2 localStorage（第1段階）

キー: `mochimono-check:v1`
値（JSON）:

```json
{
  "schemaVersion": 1,
  "checklists": [
    {
      "id": "6f1c2a8e-3b4d-4c5e-9f00-1a2b3c4d5e6f",
      "name": "保育園",
      "resetPolicy": "daily",
      "lastResetAt": null,
      "createdAt": "2026-11-28T07:00:00.000Z",
      "updatedAt": "2026-11-28T07:05:00.000Z",
      "items": [
        {
          "id": "0b9e...",
          "name": "着替え",
          "quantity": 3,
          "sortOrder": 1000,
          "checkedAt": "2026-11-28T22:10:00.000Z",
          "createdAt": "2026-11-28T07:01:00.000Z",
          "updatedAt": "2026-11-28T22:10:00.000Z"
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
  checklists: ChecklistDtoV1[];
}
export interface ChecklistDtoV1 {
  id: string;
  name: string;
  resetPolicy: 'daily' | 'manual';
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

- 読み込み時に形式チェックを行い、壊れたデータは読み飛ばして `console.warn`（アプリ全体を落とさない）。壊れた生データは `mochimono-check:corrupted:<timestamp>` に退避する。
- `sortOrder` は 1000 刻みで採番し、移動時は前後の中間値を入れる。間隔が詰まったら（差が 1 未満）リスト内で振り直す。

### 5.3 Supabase（第2段階・参考）

```
households       (id uuid pk, created_at)
household_members(household_id fk, user_id fk → auth.users, pk(household_id, user_id))
checklists       (id uuid pk, household_id fk, name text, reset_policy text,
                  last_reset_at timestamptz null, created_at, updated_at, deleted_at null)
items            (id uuid pk, checklist_id fk, name text, quantity int, sort_order double precision,
                  checked_at timestamptz null, created_at, updated_at, deleted_at null)
```

- 第1段階のJSONとフィールドが1対1対応するので、ローカルデータのアップロード（移行）も Mapper だけで済む。
- `deleted_at`（論理削除）は、オフライン中の削除を相手端末に伝えるために第2段階で追加を検討（Q8）。第1段階では物理削除。

---

## 6. 「毎日リセット」の判定方法

### 6.1 方式：「チェック済み」を時刻から導出する

チェック状態を `true/false` で保存して「日付が変わったら全部 false に書き換える」方式は採らない。代わりに次のルールで**表示のたびに計算する**。

```
isChecked(item, now) =
      item.checkedAt != null
  AND (lastResetAt == null OR item.checkedAt > lastResetAt)          … 手動リセット後のチェックか
  AND (policy == 'manual' OR LocalDate(item.checkedAt) == LocalDate(now))  … daily なら「今日」のチェックか
```

```ts
// domain/checklist/ResetPolicy.ts
export function isCheckStillValid(
  policy: ResetPolicy,
  checkedAt: Date | null,
  lastResetAt: Date | null,
  now: Date,
): boolean {
  if (checkedAt === null) return false;
  if (lastResetAt !== null && checkedAt.getTime() <= lastResetAt.getTime()) return false;
  if (policy === 'daily') {
    return LocalDate.fromDate(checkedAt).equals(LocalDate.fromDate(now));
  }
  return true;
}
```

- **毎日**: 昨日以前にチェックした持ち物は、日付が変わった瞬間から自動的に「未チェック」に見える。データの書き換えは不要。
- **手動**: リセットボタンで `lastResetAt = now` を入れるだけ。それ以前の `checkedAt` は全部無効になる。
- **毎日のリストでもリセットボタンは使える**（同じ日のうちにやり直したい場合）。
- `toggleItem(itemId, now)`: `isChecked` が true なら `uncheck`（`checkedAt = null`）、false なら `check`（`checkedAt = now`）。昨日のチェックが残っている持ち物をタップすると、今日のチェックになる。

### 6.2 この方式を選んだ理由
1. **起動タイミングに依存しない**：アプリを開いたとき・開きっぱなしで0時を越えたとき・数日ぶりに開いたとき、どれも同じ式で正しく判定できる。「最後にリセットした日」を記録して起動時に書き換える方式だと、書き換え漏れや二重実行のバグが起きやすい。
2. **共有時に競合しにくい**：日付変更で誰もデータを書き換えないので、2台の端末が同時に「リセット処理」を走らせる問題が起きない。手動リセットも `lastResetAt` 1項目の更新で済む。
3. **テストしやすい**：純粋関数なので `now` を変えるだけで日付またぎを検証できる。

### 6.3 「日付」の基準
- **端末のローカルタイムゾーンの 0:00** を日付の区切りとする（`Date#getFullYear/getMonth/getDate` で比較）。
- `checkedAt` は UTC で保存し、比較のときにローカル日付へ変換する。日本で使う限り JST 0:00 が境界になる。
- 夜（前日）に翌日の準備をする使い方では、0時を過ぎると消える点に注意（Q1：区切り時刻を 3:00 などにするか）。

### 6.4 画面の再評価タイミング
導出値なので「いつ再描画するか」だけ UI 側で面倒を見る（`useNow` フック）。
- `visibilitychange`（ホーム画面から復帰したとき）で `now` を更新
- 画面表示中は、次のローカル0:00に `setTimeout` を仕掛けて `now` を更新
- これらは表示更新のきっかけを作るだけで、判定ロジックは持たない。

### 6.5 テストすべきケース（抜粋）
- daily: 今日 8:00 にチェック → 今日 23:59 はチェック済み、翌日 0:00 は未チェック
- daily: 23:59 にチェック → 翌 0:00 で未チェック
- daily: 数日ぶりに開いても未チェック
- manual: 何日経ってもチェック済み、`reset` 後は未チェック
- reset 後に再チェック → チェック済み（`checkedAt > lastResetAt`）
- reset と同時刻のチェックは無効（境界は `<=`）
- 方式を manual → daily に変えると、昨日以前のチェックは未チェックに見える
- `isReady`: 0件なら false、全件チェックで true、1件でも未チェックなら false
- タイムゾーン: テストは `TZ=Asia/Tokyo` で実行（`vitest` の設定で固定）

---

## 7. 実装の順番

各ステップで「動く／テストが通る」状態にしてコミットする。

| # | 内容 | 完了条件 |
|---|---|---|
| 1 | **プロジェクト雛形**：Vite + React + TS、Vitest、ESLint/Prettier、`base` 設定 | `npm run dev` で空画面、`npm test` が通る |
| 2 | **GitHub Pages デプロイ**：Actions で test → build → deploy | 公開URLで空画面が見える（早めに公開経路を確認しておく） |
| 3 | **ドメイン: LocalDate / ResetPolicy** と判定関数＋テスト | 6.5 の判定ケースが全部通る |
| 4 | **ドメイン: Item / Checklist**（作成・追加・編集・削除・並べ替え・トグル・リセット・isReady）＋テスト | ドメインのテストが全部通る（UIなし） |
| 5 | **リポジトリ: インターフェース + InMemory 実装**、**ChecklistService**＋テスト | サービス経由で一連の操作がテストで確認できる |
| 6 | **UI: チェック画面 S2**（InMemory＋固定のサンプルデータ） | スマホでタップして消し込み・準備OK表示ができる |
| 7 | **永続化: DTO/Mapper/LocalStorage 実装**＋テスト、composition で差し替え | リロードしてもチェックが残る |
| 8 | **UI: リスト一覧 S1 + 作成シート D1** | 複数リストを作って行き来できる |
| 9 | **UI: 持ち物編集 S3 + D2**（追加・編集・削除・並べ替え） | 自分で保育園リストを作れる |
| 10 | **UI: リスト設定 S4**（名前変更・リセット方式・削除）＋リセットボタン | 第1段階の機能要件をすべて満たす |
| 11 | **日付またぎの再描画（useNow）** | 0時またぎ・アプリ復帰で表示が更新される |
| 12 | **PWA 対応**（manifest、アイコン、Service Worker、iOS meta） | iPhone でホーム画面に追加し、オフラインでも起動できる |
| 13 | **仕上げ**：タップ領域・safe-area・アクセシビリティ・空状態の表示 | 実機で片手操作の確認 |

ステップ 6 で早めに「タップで消し込める」体験を作り、実機で触り心地を確認してから編集系を作る。

---

## 8. 設計上の判断と、迷った点・確認したい点

### 8.1 設計上の判断

| 判断 | 理由 | 代替案 |
|---|---|---|
| チェック状態を `checkedAt` から導出する | 起動タイミング非依存・共有時に競合しにくい・テスト容易（6.2） | 起動時に日付を見て全件 `checked=false` に書き換える |
| 手動リセットは `lastResetAt` を記録するだけ | 書き込みが1か所で済み、相手のチェック操作と衝突しにくい | 全持ち物の `checkedAt` を null にする |
| ドメインはイミュータブル | React の再描画判定と相性がよい。意図しない共有変更を防ぐ | ミュータブルなクラス＋明示的な通知 |
| 薄いアプリケーション層（ChecklistService）を追加 | 「取得→操作→保存」を UI から追い出す。UIの責務を表示に限定 | UI のカスタムフックで直接リポジトリを使う |
| リポジトリは最初から非同期・購読付き | Supabase 差し替え時に上位層を変更しない | 第1段階は同期APIにして後で変える |
| ID は UUID、日時は UTC ISO 文字列 | 複数端末での採番衝突回避、タイムゾーン非依存 | 連番、ローカル時刻 |
| 並び順は数値 `sortOrder`（中間値挿入） | サーバーでは行単位保存になる。移動時に1行の更新で済む | 配列順のみ／毎回全件振り直し |
| localStorage は全データを1キーに保存 | 書き込みが原子的で、マイグレーションも1回で済む。データ量は小さい | リストごとにキーを分ける |
| HashRouter | GitHub Pages は SPA のサブパスで 404 になるため | 404.html でリダイレクトする手法 |
| 持ち物0件のリストは「準備OK」にしない | 空のまま「準備OK」と出ると誤解を招く | 0件でも準備OK |
| チェック画面と編集画面を分ける | 使う場面での誤操作防止、片手での操作をシンプルに | 1画面でインライン編集 |
| 状態管理ライブラリは使わない | 規模が小さい。Context + フック + リポジトリ購読で足りる | Zustand / Redux |

### 8.2 迷った点・確認したい点

- **Q1. 毎日リセットの区切り時刻**：0:00 でよいか。前夜に翌日の準備をする場合、0時を過ぎると消えてしまう。「朝3時区切り」や「区切り時刻をリストごとに設定」にするか。（設計上は `ResetPolicy` を拡張すれば対応可能）
- **Q2. 数量の消し込み単位**：「着替え×3」は1タップで全部チェックでよいか。1枚ずつ数えたい（0/3 → 1/3 …）要望はあるか。第1段階は1タップで全部、を想定。
- **Q3. チェック済みの持ち物の並び**：チェックしたら下に移動させるか、位置はそのままか。片手操作では位置固定の方が誤タップしにくいと考え、位置固定を想定。
- **Q4. 削除の取り消し**：持ち物・リスト削除時は確認ダイアログでよいか、「元に戻す」トーストの方がよいか。第1段階は確認ダイアログを想定。
- **Q5. 並べ替えの操作方法**：ドラッグ＆ドロップ（`@dnd-kit` 等を導入、iOSでの長押し・スクロールとの干渉に注意）か、↑↓ボタン（実装が簡単、確実）か。第1段階は ↑↓ ボタンで始め、使い勝手を見て判断したい。
- **Q6. リセットの確認**：リセットボタンに確認ダイアログを出すか（誤タップで全部外れると困る）。出す想定。
- **Q7. iPhone のデータ保存について**：ホーム画面に追加したアプリの localStorage は Safari 本体とは**別領域**になる。Safari で作ったリストはホーム画面版に引き継がれない。また端末の空き容量やOSの判断で消える可能性はゼロではない。第1段階でも JSON の書き出し／読み込み（バックアップ）機能を入れるか。
- **Q8. 共有時のオフライン対応**：第2段階で「電波のない場所で消し込み → 後で同期」まで必要か。必要なら論理削除（`deleted_at`）や送信待ちキューが必要で、設計が一段重くなる。オンライン前提でよければ Supabase を正としてシンプルにできる。
- **Q9. 共有の単位と認証**：共有は「世帯（household）単位で全リスト共有」か「リストごとに共有相手を選ぶ」か。ログイン方法（メールのマジックリンク、Apple ID など）の希望。
- **Q10. 同時編集の競合ルール**：同じ持ち物を2人がほぼ同時にタップした場合は「後勝ち」でよいか（想定：後勝ち）。
- **Q11. テンプレート・複製**：「旅行」リストを旅行ごとに複製したい、などの要望は将来ありそうか（第1段階の範囲外だが、あれば `Checklist.duplicate()` を想定しておく）。
- **Q12. タイムゾーン**：旅行で海外に行った場合も端末のタイムゾーンで「今日」を判定する想定でよいか。共有相手と別のタイムゾーンにいるケースは考慮しない想定。
