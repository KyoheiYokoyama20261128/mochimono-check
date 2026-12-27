# 持ち物チェックリスト 設計書

- 作成日: 2026-11-28
- 更新の履歴: `docs/changelog.md`（設計を変えたら、そこに1行足す）
- 対象: 第1段階（ローカル保存・1端末、実装済み）と第2段階（夫婦共有・Supabase 保存、9章）。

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
│   ├── design.md                 # 本書
│   ├── design-advice.md          # 追加機能（登録情報・明日のアドバイス・電車パレード）の設計
│   ├── item-icons.md             # 持ち物アイコンの出典・利用規約・追加手順（5.7）
│   ├── vehicles.md               # 電車パレードの車両画像の出典・加工（design-advice.md 5.3）
│   └── supabase-setup.md         # （第2段階）Supabase・GitHub の設定手順（利用者向け）
├── supabase/                     # （第2段階）`npx supabase init` で作成
│   ├── config.toml               # ローカル開発・テスト用の設定
│   ├── migrations/               # テーブル・RLS・関数・Realtime の SQL（9.3〜9.5）。適用済みのファイルは書き換えない
│   └── tests/                    # pgTAP による RLS・関数のテスト（9.14）
├── index.html
├── package.json
├── tsconfig.json
├── vite.config.ts                # base: '/mochimono-check/'、PWAプラグイン設定
├── vitest.config.ts              # （vite.config.ts に統合してもよい）
├── public/
│   ├── icons/                    # PWA用アイコン (192, 512, apple-touch-icon 180)
│   ├── item-icons/               # 持ち物アイコンの画像 <id>.png（256×256、いらすとや。5.7）
│   └── favicon.svg
├── .github/
│   └── workflows/
│       ├── ci.yml                # プルリクエストで lint → test → worker の型チェック・test → build（マージ前に気づくため。公開はしない）
│       ├── deploy.yml            # main への push で test → build → GitHub Pages（第2段階: Variables を build に渡す）
│       └── db-test.yml           # （第2段階）supabase/ の変更時に pgTAP を実行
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
    │   ├── household/                   # （第2段階）Member・MemberId・HouseholdId・InviteCode（9.6）
    │   ├── account/                     # （第2段階）EmailAddress・OtpCode の検証（9.6）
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
    │   ├── backup/                      # BackupContents・BackupStore・BackupSerializer（5.21。実装は infrastructure）
    │   ├── BackupService.test.ts
    │   ├── (第2段階) errors.ts / CurrentMemberProvider.ts / ConnectionStatus.ts / SharedSessionController.ts
    │   ├── SoundFeedback.ts             # 効果音のインターフェース SoundPlayer / SoundPreferenceStore（4.6。実装は infrastructure/sound）
    │   ├── (第2段階) auth/              # AuthGateway（interface）・AuthService（9.8）
    │   └── (第2段階) household/         # HouseholdGateway（interface）・HouseholdService・LocalUploadStateStore（9.8）
    │
    ├── infrastructure/           # インフラ層（外部I/O）
    │   ├── repository/
    │   │   ├── LocalStorageChecklistRepository.ts
    │   │   ├── LocalStorageChecklistRepository.test.ts
    │   │   ├── InMemoryChecklistRepository.ts   # テスト・開発用
    │   │   └── (第2段階は supabase/ に置く)
    │   ├── serialization/
    │   │   ├── ChecklistDto.ts          # 保存形式の型（スキーマ v1。第2段階で v2、9.7）
    │   │   ├── ChecklistMapper.ts       # DTO ⇔ ドメインの変換（localStorage とバックアップで共用）
    │   │   ├── ChecklistMapper.test.ts
    │   │   └── migrations.ts            # schemaVersion の移行
    │   ├── backup/
    │   │   ├── BackupFileGateway.ts     # ファイル保存（共有シート/ダウンロード）・ファイル選択
    │   │   └── RepositoryBackupStore.ts # ローカルモードのまとめて読む・置き換える（5.21。共有モードは supabase/SupabaseBackupStore.ts）
    │   ├── (第2段階) supabase/          # config・クライアント・行の型・Mapper・差分・RemoteApi・
    │   │                                #   SupabaseChecklistRepository・Auth/Household ゲートウェイ（9.9）
    │   ├── (第2段階) BrowserLifecycle.ts / BrowserConnectionStatus.ts / LocalUploadStateStorage.ts / TextShareGateway.ts
    │   ├── sound/                       # 効果音（4.6）: WebAudioSoundPlayer.ts（Web Audio で合成・準備OKは mp3 を再生）・LocalSoundPreferenceStore.ts（ON/OFF）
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
        │   ├── formatRelativeDateTime.ts# 「今日 7:30」「昨日 21:10」「11/25 8:00」の整形（表示専用）
        │   ├── checkFeedback.ts         # タップの前後のリストから鳴らす効果音を決める（4.6。表示専用）
        │   ├── remainingItems.ts        # 一覧のカードの「あと：帽子、水筒」（4.1 S1。表示専用）
        │   ├── weekdays.ts              # 曜日の印「月曜」「平日」「月・木」、日付の印「12/10(木)」（5.9・5.10。表示専用）
        │   └── checklistShareText.ts    # 「リストを文章で送る」の文面（5.8。表示専用）
        ├── hooks/
        │   ├── useChecklists.ts         # 一覧の購読
        │   ├── useChecklist.ts          # 1リストの購読
        │   └── useNow.ts                # 日付変化・アプリ復帰を検知して「今日/昨日」表示を更新
        ├── item-icons/                  # 持ち物アイコンの一覧 catalog.json と、ID → 画像 URL・名前からの候補（5.7）
        ├── (第2段階) shared/            # ログイン・世帯の準備などのゲート画面（9.12）
        ├── ServiceContext.tsx           # サービスを Context で配布
        └── styles/
```

第2段階で追加するファイルの一覧は 9.2。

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
| `sortOrder` | `number` | 一覧（S1）での並び順（昇順。有限の数。5.11） |
| `createdAt` | `Date` | 作成日時 |
| `updatedAt` | `Date` | リスト自体（名前・リセット・並び順・持ち物の追加/削除）の更新日時 |

| メソッド | 説明 |
|---|---|
| `static create(params: { id, name, now, sortOrder? }): Checklist` | 新規作成。名前をバリデーション。`sortOrder` は一覧での並び順（省略時 1000。`ChecklistService` は末尾の値を渡す。5.11） |
| `static restore(snapshot): Checklist` | 保存データからの復元（バリデーションのみ、時刻は更新しない） |
| `rename(name, now): Checklist` | 名前変更 |
| `withSortOrder(sortOrder, now): Checklist` | 一覧での並び順を変える（同じ値なら自身。5.11） |
| `addItem(params: { id, name, quantity, icon?, weekdays?, onlyOn? }, now): Checklist` | 末尾に持ち物を追加（`icon` は省略時 `null`、5.7。`weekdays` は省略時 `null`＝毎日、5.9。`onlyOn` は省略時 `null`、5.10） |
| `updateItem(itemId, changes: { name?, quantity?, icon?, weekdays?, onlyOn? }, now): Checklist` | 持ち物の名前・数量・アイコン・使う日を変更（`icon: null` でアイコンなしに、`weekdays: null` / `onlyOn: null` でその指定なしに）。`weekdays` か `onlyOn` の片方だけを指定したときは、もう片方は今の値のまま（両方が `null` 以外になると `ValidationError`。画面は両方を送る。5.10） |
| `removeItem(itemId, now): Checklist` | 持ち物を削除 |
| `moveItem(itemId, toIndex, now): Checklist` | 並べ替え（指定位置へ移動） |
| `toggleItem(itemId, now): Checklist` | 消し込み／解除の切り替え |
| `isItemChecked(itemId): boolean` | 現在チェック済みか（6章のルール） |
| `isItemNeededOn(itemId, day): boolean` | 対象日 `day`（`LocalDate`）に使う持ち物か（毎日の持ち物か、曜日がその日の曜日を含むか、日付がその日。5.9・5.10） |
| `itemsShownOn(day): Item[]` | チェック画面に並べる持ち物（並び順どおり）。今回だけの持ち物は日付が `day` のものだけ（ほかの日は隠す）。曜日の持ち物は使わない日も含む（薄く出す）（5.10） |
| `currentItems(day): Item[]` | 終わっていない持ち物（並び順どおり。日付が `day` より前の今回だけの持ち物を除く）。文章で送る（5.8）に使う |
| `expiredItems(day): Item[]` | 終わった今回だけの持ち物（日付が `day` より前）。次のリセットで削除される（5.10） |
| `neededCount(day): number` | 対象日に使う持ち物の数（進捗「3 / 7」の分母。5.9） |
| `checkedCount(day): number` | 対象日に使う持ち物のうちチェック済みの数 |
| `isReady(day): boolean` | 対象日に使う持ち物を全部消し込み済みか（対象日に使う持ち物が0件のときは `false`） |
| `uncheckedItems(day): Item[]` | 対象日に使う持ち物のうち、まだチェックしていないもの（並び順どおり）。一覧のカードの「あと：帽子、水筒」に使う（4.1） |
| `hasScheduledItems(): boolean` | 曜日か日付の付いた持ち物があるか（チェック画面に対象日を出すか。5.9・5.10） |
| `allCheckedCount(): number` | 対象日に関係なくチェック済みの持ち物の数（リセットで外れる数。リセットボタン・確認の文言に使う。5.9） |
| `hasItemNamed(name, exceptItemId?): boolean` | 同じ名前の持ち物があるか。表記ゆれを吸収して比べる（`normalizeForMatching`：全角・半角、カタカナ・ひらがな、空白、英字の大小を区別しない）。`exceptItemId` の持ち物は比べない（編集中の自分）。空の名前は `false`。持ち物の追加・編集で知らせるだけで、追加は止めない（4.1 D2） |
| `hasItemNeededOn(name, day): boolean` | 同じ名前（`hasItemNamed` と同じ比べ方）で、`day` に使う持ち物（`isNeededOn(day)`）があるか。空の名前は `false`。AI の候補のうち、その日の持ち物にもうあるものの印に使う（5.10「AI の候補から追加」。Q-A43） |
| `lastCheckedAt(): Date \| null` | 最終チェック日時。チェック済みの持ち物の `checkedAt` の最大値。1件もなければ `null` |
| `reset(now, by?, day?): Checklist` | 全チェックを外す（`lastResetAt = max(now, 全持ち物の checkedAt)`、6.1）。対象日 `day` を渡すと、終わった今回だけの持ち物（`expiredItems(day)`）も削除する（5.10。`ChecklistService` は常に渡す） |
| `duplicate(params: { newId, newName, newItemId, sortOrder? }, now): Checklist` | 複製（5.5）。`sortOrder` は複製したリストの一覧での並び順（5.11）。持ち物の名前・数量・アイコン・使う日（曜日・日付）・並び順をコピーし、ID は全部新しく、チェックはすべて外れた新しいリスト |
| `toSnapshot(): ChecklistSnapshot` | 永続化用のプレーンオブジェクトを返す |

存在しない `itemId` を指定したときは `ItemNotFoundError`（`DomainError` のサブクラス）を投げる。

> 自動リセットを廃止したため、判定系メソッド（`isItemChecked` / `isReady` 等）は `now` を必要としない。ただし曜日ごとの持ち物（5.9）・今回だけの持ち物（5.10）のため、数える系（`neededCount` / `checkedCount` / `isReady` / `uncheckedItems`）と並べる系（`itemsShownOn` / `currentItems` / `expiredItems`）は対象日 `day` を必須の引数に取る（付け忘れて全部の持ち物で数えないように）。`isItemChecked` と `lastCheckedAt` は使う日に関係なく判定する。

> 複製の既定の名前は `defaultDuplicateName(name)`（同じファイルの関数、5.5）。

> 第2段階で `toggleItem(itemId, now, by)` / `reset(now, by)` に操作者を足し、`lastChecked()` / `lastReset()` / `checkOf()` を追加する（9.6）。

#### `Item`（エンティティ）

責務: 持ち物1件。名前・数量・アイコン ID のバリデーションと、チェック時刻の保持。

| プロパティ | 型 | 説明 |
|---|---|---|
| `id` | `ItemId`（string） | UUID |
| `name` | `string` | 1〜30文字、前後空白除去 |
| `quantity` | `number` | 1〜99 の整数。1のときは UI で「×1」を表示しない |
| `icon` | `ItemIconId \| null`（string） | アイコンの ID（例 `tshirt`）。なしは `null`。形式（英小文字・数字・`-` の1〜40文字）だけを検証し、一覧にあるかは見ない（5.7） |
| `weekdays` | `readonly Weekday[] \| null` | 使う曜日（0=日〜6=土、`LocalDate.dayOfWeek()` と同じ）。`null` は毎日。昇順・重複なし・1〜6個に正規化する（空・7曜日全部は `null`。5.9） |
| `onlyOn` | `LocalDate \| null` | 今回だけの持ち物の日付（その日だけ使う。5.10）。`null` は今回だけでない。`weekdays` と両方が `null` 以外にはならない（`ValidationError`、field: `onlyOn`） |
| `sortOrder` | `number` | 並び順（小さいほど上）。5.2参照 |
| `checkedAt` | `Date \| null` | 最後にチェックした時刻。未チェックなら `null` |
| `createdAt` | `Date` | |
| `updatedAt` | `Date` | この持ち物の更新日時（チェック操作でも更新） |

| メソッド | 説明 |
|---|---|
| `static create(params, now): Item` | |
| `withName(name, now): Item` / `withQuantity(q, now): Item` / `withIcon(icon, now): Item` / `withSchedule(weekdays, onlyOn, now): Item` | 値を変えた新インスタンス（同じ値なら自身を返す）。`withSchedule` は使う日（曜日と日付）をまとめて変える（5.10） |
| `isNeededOn(day): boolean` | 対象日に使うか。`onlyOn` があれば `onlyOn` が `day` と同じ日か、無ければ `weekdays` が `null` か、その日の曜日を含む（5.9・5.10） |
| `isShownOn(day): boolean` | チェック画面に出すか。`onlyOn` があれば `day` と同じ日のときだけ、無ければ常に `true`（5.10） |
| `isExpiredOn(day): boolean` | 終わった今回だけの持ち物か（`onlyOn` が `day` より前。5.10） |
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
  addItem(id: ChecklistId, name: string, quantity: number, icon?: ItemIconId | null): Promise<Checklist>; // icon は 5.7
  addItems(id: ChecklistId, drafts: readonly ItemDraft[]): Promise<Checklist>; // まとめて1回で保存（5.10「AI の候補から追加」）
  updateItem(id: ChecklistId, itemId: ItemId, changes: { name?: string; quantity?: number; icon?: ItemIconId | null }): Promise<Checklist>;
  removeItem(id: ChecklistId, itemId: ItemId): Promise<Checklist>;
  moveItem(id: ChecklistId, itemId: ItemId, toIndex: number): Promise<Checklist>;
  toggleItem(id: ChecklistId, itemId: ItemId): Promise<Checklist>;
  reset(id: ChecklistId): Promise<Checklist>;
  duplicateChecklist(id: ChecklistId, newName: string): Promise<Checklist>; // 5.5
  subscribe(listener: () => void): () => void; // リポジトリの変更通知を中継
}
```

#### `BackupService`（Q7 回答で追加）

```ts
/** バックアップに入れるもの（5.21）。リスト以外は、古いバックアップには無い（null = 復元で変えない） */
interface BackupContents {
  checklists: readonly Checklist[];
  sources: readonly InfoSourceEntry[] | null;
  settings: AdviceSettings | null;
  stamps: StampBook | null;
}

class BackupService {
  constructor(
    private readonly store: BackupStore, // まとめて読む・まとめて置き換える（実装は infrastructure）
    private readonly clock: Clock,
    private readonly serializer: BackupSerializer, // JSONの解析・移行・検証（実装: infrastructure の JsonBackupSerializer）
    private readonly serial: SerialExecutor = new SerialExecutor(), // ChecklistService と共有する
    private readonly settingsSerial: SerialExecutor = new SerialExecutor(), // AdviceSettingsService と共有する
  ) {}

  /** 全部を1つのJSON文字列にする */
  exportAll(): Promise<{ fileName: string; json: string }>;

  /** JSON文字列を検証して、何が入っているかを返す（確認ダイアログ用。何も変更しない）。不正なら BackupImportError */
  inspect(json: string): BackupSummary;

  /** JSON文字列を検証し、置き換える。検証に失敗したら何も変更せずエラー */
  importReplacingAll(json: string): Promise<BackupSummary>;
}
```

- ファイル名: `mochimono-check-backup-YYYYMMDD-HHmm.json`
- 変更操作の直列化: `ChecklistService` の変更系メソッド（取得→操作→保存）と `importReplacingAll` の `BackupStore.restore` は、composition root で作った**1つの `SerialExecutor`（`application/SerialExecutor.ts`）を共有**し、受け付けた順に1つずつ実行する。実行中の消し込みが復元の後に保存されて、復元した内容を上書きするのを防ぐ。
- JSON の形式は localStorage の保存形式（5.2）に、資料・設定・スタンプの部分を足したもの（5.21）。どの部分も保存に使う Mapper と移行処理を共用する。古いバージョンのバックアップも読み込める。
- アプリケーション層はインフラ層を import できないため、JSON の解析・移行・検証は `BackupSerializer` インターフェース越しに行う（実装は各 Mapper を使う `JsonBackupSerializer`）。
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
- **集約単位で保存**（`save(checklist)`）。第1段階はリスト全体を JSON で書き込むだけ。第2段階の Supabase 実装では、内部で前回読んだ内容と比較して変更のあった行（リスト行・持ち物行）だけを書き込む（9.9 `checklistDiff`）。インターフェースは変えない。
- **`subscribe` を第1段階から用意**しておく。UI は「保存したら自分で再取得」ではなく「通知を受けたら再取得」で作る。これで共有時に相手の消し込みが自然に反映される。
- **読み込みの異常はリポジトリが型で伝える**。新しい形式のデータは `NewerDataVersionError`（読み書きとも拒否）、読み飛ばした壊れたデータは `takeSkippedDataReport()`。`ChecklistService` が同名のメソッドで中継し、UI はそれを見て文言を出す（5.2）。
- 実装:
  - `LocalStorageChecklistRepository`: キー `mochimono-check:v1` に全リストを1つの JSON として保存（5章）。読み込み時にマイグレーションを適用。`replaceAll` は1キーへの1回の書き込みなので原子的。
  - `InMemoryChecklistRepository`: テスト用。Map で保持。
  - `SupabaseChecklistRepository`（第2段階、9.9）: テーブル `checklists` / `items`、Row Level Security で「同じ世帯のユーザーのみ」読み書き可能にする。`save` は前回読んだ内容との差分を RPC `save_checklist` で1トランザクションに保存する。`replaceAll` は世帯内データの置き換え（バックアップ復元、RPC `replace_all_checklists`）。ローカルのリストの初回移行は全置き換えではなく追加（`import_checklists`、9.11）。
  - 第2段階の実装は `OfflineError` / `RemoteServiceError`（`application/errors.ts`）も投げる（9.8）。

---

## 4. 画面一覧と画面遷移

### 4.1 画面一覧

| # | 画面 | URL（ハッシュ） | 主な内容 |
|---|---|---|---|
| S1 | リスト一覧 | `#/` | リストのカード一覧（名前、進捗「3/7」、準備OKバッジ、最終チェック日時）。進捗・準備OK・残りは対象日（5.9）に使う持ち物で数える（対象日に使う持ち物が無ければ「今日は持ち物なし」「明日は持ち物なし」）。1つ以上チェックしていて残りが3個以下なら、残りの持ち物の名前をカードに出す（「あと：帽子、水筒」。開かずに分かるように）。画面下部に「＋ リストを作成」。右上に「⚙」（アプリ設定）。リストが2つ以上なら左上に「並べ替え」（並べ替えモード。カードの↑↓で並び順を変える。5.11） |
| S2 | チェック画面 | `#/lists/:id` | 上部に進捗と**最終チェック日時**。持ち物の行（行全体がタップ領域。チェック印の右に持ち物のアイコン、5.7）。曜日付きの持ち物（5.9）・今回だけの持ち物（5.10）があるリストは進捗の上に対象日「明日 12/8(火) の持ち物」を出し、曜日付きの持ち物の行に曜日の印、対象日に使わない行は薄く表示して進捗・準備OKの数から外す。今回だけの持ち物は日付が対象日のときだけ「今回だけ」の印を付けて出し、ほかの日は出さない（アドバイスのシートから足した持ち物がまだ出ないときは、上に「いつから出るか」の知らせ。5.10）。対象日に使う持ち物が全部済むと「準備OK」バナー（準備OKのあいだは画面上部に固定し、下までスクロールしても見える。アドバイスを開き直すボタンも一緒に固定される。design-advice.md 5.2）。下部に「リセット」「編集」 |
| S3 | 持ち物編集 | `#/lists/:id/edit` | 持ち物の追加・名前/数量/アイコン/使う日の編集（行に小さなアイコンと曜日の印・日付の印「12/10(木)」。日付が過ぎた今回だけの持ち物は薄くして「12/10(木)・終了」。5.10。長い名前は2行までで省略し、印は省略しない。全体は D2 で見る。資料から足した持ち物は名前が長くなりやすいため）（行の名前部分をタップ）・並べ替え（↑↓）・削除（行の右端のゴミ箱→確認ダイアログ）。下部に「完了」「＋ 持ち物を追加」 |
| S4 | リスト設定 | `#/lists/:id/settings` | リスト名変更、曜日の持ち物の使い方（時間割を使う・今日使わない持ち物をたたむ。5.18）、リストを文章で送る（5.8）、リストの複製（5.5）、リストの削除 |
| S5 | アプリ設定 | `#/settings` | 効果音の ON/OFF（4.6）、バックアップを書き出す／バックアップから復元する |
| S11 | 時間割 | `#/lists/:id/timetable` | S3 から開く（時間割を使うリストだけ）。持ち物 × 月〜金の表で、使う曜日をまとめて直す（5.18） |
| D1 | リスト作成シート | （S1上のシート） | 名前を入力 |
| D2 | 持ち物編集シート | （S3上のシート。S2 のアドバイスのシートの「持ち物に追加」と、S10 資料の中身（`docs/design-advice.md` 5.5）の「持ち物に追加」から開く D2a の中でも同じ入力欄を使う、5.10） | 名前、数量（ステッパー）、アイコン（選ぶとシートの中がアイコン選択に切り替わる、5.7）、使う日（［毎日］［曜日］［日付］。曜日は月〜日のボタンで、選ばなければ毎日、5.9。日付は1日だけ、5.10）を入力。同じ名前の持ち物がすでにあれば、名前の下に「同じ名前の持ち物がすでにあります」と出す（`Checklist.hasItemNamed`。知らせるだけで追加・保存は止めない。保存中（「追加」「保存」を押してから終わるまで）は出さない。保存するとリストが先に更新され、足したばかりの持ち物と比べて一瞬出てしまうため） |
| D2a | 情報から持ち物を追加 | （S2 のアドバイスのシート・S10 の「持ち物に追加」から開くシート。`docs/design-advice.md` 5.2、Q-A43） | AI の候補（名前・数量）をチェック欄付きで並べ、選んで「n件を追加」。候補ごとの「直す」・「ほかの持ち物を入力」は D2 と同じ入力欄。候補が無い・AI が使えないときは D2 の入力欄（名前＝内容の先頭30文字の下書き）だけ |
| D3 | 確認ダイアログ | （各画面上） | 削除・リセット・復元の確認（リセットは、終わった今回だけの持ち物があれば「n個を削除します」も出す。5.10。リセットのあとは「元に戻す」を出す。5.12） |
| S6 | 招待コード（第2段階） | `#/settings/invite` | 招待コードの発行・表示・共有（9.12） |
| A1, A2, H1〜H3, M1, E1 | ログイン・世帯の準備など（第2段階） | （ルーターの外のゲート） | 9.12 |
| D4 | 表示名の変更シート（第2段階） | （S5上のシート） | 9.12 |
| D5 | リストの複製シート | （S4上のシート） | 新しいリストの名前を入力（既定「旅行のコピー」）。5.5 |

### 4.2 画面遷移

```
          ┌──────────────── 戻る ────────────────┐
          ▼                                       │
   [S1 リスト一覧] ──カードをタップ──▶ [S2 チェック画面] ──「編集」──▶ [S3 持ち物編集]
    │  │    ▲                             │   ▲                             │
    │ 「＋作成」│作成完了→S3へ            「⚙」  └──────── 完了/戻る ───────────┘
    │  ▼    │                             ▼
    │ (D1 作成シート)                 [S4 リスト設定] ──削除確定──▶ [S1]
    │                                      │
    │                              「このリストを複製」→(D5 複製シート)──複製──▶ [新しいリストの S2]
   「⚙」
    ▼
   [S5 アプリ設定] ──復元確定──▶ [S1]
```

- 新規作成後は、そのリストの S3（持ち物編集）へ遷移する（空のリストでチェック画面を見せても意味がないため）。
- 複製後は、新しいリストの S2（チェック画面）へ遷移する（持ち物が入っているのですぐ使える。5.5）。
- S2 は「使う」画面、S3/S4 は「整える」画面として分ける。チェック中の誤操作（うっかり削除・並べ替え）を防ぐため。

### 4.3 最終チェック日時の表示
- 表示値は `Checklist.lastCheckedAt()`（チェック済みの持ち物のうち最も新しいチェック時刻）。
- 表示形式（`formatRelativeDateTime`）:
  - 今日 → 「今日 7:30」
  - 昨日 → 「昨日 21:10」
  - それ以前 → 「11/25 8:00」（年が違えば「2025/11/25」）
  - チェックなし → 「まだチェックしていません」
- 今日以外のチェックが残っているときは、表示を少し目立たせ（例: 注意色＋アイコン）、リセットを判断しやすくする。ただし**自動では外さない**。前回（前の対象日）の準備のまま準備OKになっているときは、「準備OK」の代わりに「前回の準備のままです」とリセットのボタンを出す（5.16）。
- アプリを開いたまま日付が変わったり、ホーム画面から復帰したときに「今日→昨日」の表示が変わるよう、`useNow` で `now` を更新して再描画する。

### 4.4 UI方針（片手操作）
- タップ領域は最小 48×48pt、持ち物の行は高さ 56pt 以上、行全体をタップ対象にする。
- 主要ボタン（作成・追加・リセット・編集）は**画面下部の固定バー**に置く。`env(safe-area-inset-bottom)` を考慮。
- リセットは確認ダイアログを出す（誤タップで全部外れるのを防ぐ）。
- 戻るボタンは左上に置くが、iOS の端スワイプでも戻れるよう履歴（ハッシュ）を正しく積む。
- チェック済みの行は取り消し線＋薄い色＋チェックアイコン。色だけに頼らない。持ち物のアイコン（5.7）はチェック済みで少し薄くする。
- 文字の色は、薄くする文字（チェック済み・補足）も含めて、背景に対して 4.5:1 以上の濃さにする（ライト・ダークの両方。WCAG AA）。赤いボタンの文字はダークモードでは濃い色（`--color-on-danger`）。
- 読み上げ: 画面下部の固定バーは「操作」の領域（`role="region"`）にして、VoiceOver のローターから飛べるようにする。ボタンの読み上げの名前は、見えている文字をそのまま含める（音声コントロールで見えている文字のまま押せるように。例: 編集画面の行は「シーツ月曜を編集」）。
- 「準備OK」は画面上部に大きく表示し、軽いアニメーション（`prefers-reduced-motion` に配慮）。
- チェックしても持ち物の**位置は動かさない**（Q3。誤タップ防止）。
- 持ち物・リストの削除は確認ダイアログを出す（Q4）。
- 並べ替えは編集画面の「↑」「↓」ボタン（Q5）。先頭の↑・末尾の↓は無効表示。ドラッグ＆ドロップは使い勝手を見て将来検討（`moveItem(itemId, toIndex)` はどちらの操作にも使える）。
- **想定外のエラーの画面**（2026-12-06）: ルートのエラー（`NotFoundPage`。URL が違うときの「ページが見つかりません。」は除く）と表示中の例外（最上位の `ErrorBoundary`）の画面に、たたんだ「詳しい内容」（`ErrorDetails`）を出す。開くと次の4行が出て、スクリーンショット1枚で原因を伝えられる。どこにも送らない（記録・送信の仕組みは持たない）。文字は選んでコピーできる。
  - エラー: `名前: 文`（`Error` 以外は文字列・JSON にする。改行は空白にし、300 文字で切る。`errorDetailLines`・`errorText`、`src/ui/format/errorDetails.ts`）
  - 画面: URL のハッシュ（例 `#/settings`）
  - 版: ビルドしたコミットの短い ID（`vite.config.ts` の `define` で `__APP_BUILD_ID__`。GitHub Actions では `GITHUB_SHA`、手元では `git rev-parse`、どちらも無ければ `local`）
  - 日時: 画面を出した端末の時刻（秒まで）
- ルーティングは GitHub Pages で 404 を避けるため **HashRouter**（`react-router` の `createHashRouter`）を使う。
- 毎日使う画面（S1 一覧・S2 チェック・S3 持ち物の編集）は最初に読み込み、設定の画面（S4・S5・S6 招待コード・S7 アドバイスの設定）と登録情報の画面（S8〜S10）はルートの `lazy` で開いたときに読み込む（`src/ui/pages/settingsPages.ts`・`infoPages.tsx`。起動を軽くするため。2026-12-05）。読み込み中は前の画面のまま。分けたファイルも PWA のプリキャッシュに入るのでオフラインでも開ける。設定などの画面を直接開いた（再読み込みした）ときは、最初の読み込みの間 `hydrateFallbackElement`（空の画面）を出す。

### 4.5 PWA
- `vite-plugin-pwa` で manifest と Service Worker（オフラインキャッシュ）を生成。
- `display: standalone`、`start_url` / `scope` は `/mochimono-check/`。
- iOS 用に `apple-touch-icon`（180×180）、`apple-mobile-web-app-capable` 等の meta を `index.html` に記述。
- `public/` の PNG（アプリのアイコン・持ち物のアイコン・電車の画像）はプリキャッシュされるので、`pngquant --quality=88-100 --speed 1 --strip` で減色して置く（見た目は変えない。2026-12-05 に全部へ適用し、合計約 2.1 MB → 約 0.97 MB）。
- 起動時に `navigator.storage.persist()` を呼んで、データ削除されにくくする（効果は環境依存）。
- **新しい版の公開**（2026-12-06）: Service Worker は `autoUpdate`（新しい版をすぐ有効にする）。有効になると古い版の分割ファイル（4.4 の設定・登録情報の画面、pdf.js など）はキャッシュから消え、GitHub Pages にも最新の版のファイルしか無い。そのため、開いたままの古い版の画面で設定などを開くと読み込みに失敗する。Vite が出す `vite:preloadError` を受けたら、アプリを**一度だけ読み込み直す**（`src/ui/staleVersion.ts`、`main.tsx` の最初に入れる）。
  - 画面の切り替えでの失敗は、エラーの画面に切り替わって URL が開こうとした画面のものになってから（次のタスクで）読み込み直すので、読み込み直したあとはその画面が開く。読み込み直すまでのあいだ、エラーの画面は何も出さない（一瞬でもエラーを見せない）。
  - 繰り返しを防ぐため、最後に読み込み直した時刻を sessionStorage に入れ、10 秒以内なら読み込み直さずにエラーの画面を出す（ファイルが本当に無いとき。sessionStorage が使えないときも読み込み直さない）。
  - 保存済みのデータは消えない。資料の登録で PDF の「読み取る」を押したとき（pdf.js を読み込む）に読み込み直すと、選んだ PDF・題名・対象期間は登録の画面で選び直し・入れ直しになる（失敗のまま止まるよりよいと判断）。
  - 新しい版を見つけた時点で自動で読み込み直す・「新しい版があります」と知らせる方式は取らない。チェックの途中で画面が変わらないよう、読み込みに失敗したときだけ読み込み直す。
- **注意**: iPhone ではホーム画面に追加したアプリの localStorage は Safari 本体とは別領域。Safari で作ったデータを引き継ぐにはバックアップの書き出し→読み込みを使う。

### 4.6 効果音（2026-11-29 追加）

チェックしたことが目を離していても分かるよう、短い効果音を鳴らす。

#### いつ鳴らすか
| 操作 | 音 |
|---|---|
| 持ち物をタップしてチェックが付いた | 「ポン」（柔らかい短い音） |
| そのチェックでリストが準備OKになった（`isReadyThisRound(対象日, 区切り)` が false → true。5.9・5.16） | 「ピロリン」（音声ファイル `junbi-ok.mp3`。ポンの**代わりに**鳴らす） |
| 長押しの［今回はスキップ］でリストが準備OKになった（5.13） | 「ピロリン」（準備OKにならないスキップでは鳴らさない） |
| チェックを外した | 鳴らさない |
| 電車パレードの車両をタップした | 汽笛（在来線・新幹線・バスの3種類。合成音。design-advice.md 5.3・Q-A47） |
| リセット | 鳴らさない |
| 相手（パートナー）の変更が届いた（Realtime・前面復帰の取り直し） | 鳴らさない（自分のタップだけ） |
| 保存に失敗した（オフラインなど） | 鳴らす（表示を変えたときに鳴るため。失敗したら表示が元に戻り、エラーが出る） |
| 設定で「効果音」が OFF | 鳴らさない |

- **表示がチェック済みに変わったときに鳴らす**（2026-12-04 変更。当初は保存の成功後）。共有モードはタップ直後に表示を変える（楽観的更新、8.2 Q16・9.13）ので、保存の応答を待たずに鳴る。`ChecklistService.toggleItem(id, itemId, onApplied)` の `onApplied(next)` が保存の前に呼ばれ、そこで音を選んで鳴らす（準備OKのシートを開くのも同じ時点）。ローカルモードは保存がすぐ終わるので体感は変わらない。
- どちらの音を鳴らすかは純粋な関数 `checkFeedback(before, after, itemId, day, roundStart): 'check' | 'ready' | null`（`src/ui/format/checkFeedback.ts`）で決める。ドメインの問い合わせ（`isItemChecked` / `isReadyThisRound`）だけを使う。
  - `after.isItemChecked(itemId)` が false（外した）→ `null`
  - `after` が準備OKで `before` が準備OKでない（`becameReady`。`isReadyThisRound(day, roundStart)` で比べる。前回の準備のまま（5.16）の準備OKは準備OKでないとみなす）→ `'ready'`（`day` はチェック画面の対象日、`roundStart` はその区切り。5.9・5.16）
  - それ以外 → `'check'`
  - `before` は**タップしたときに画面に出ていたリスト**、`after` は `toggleItem` が返した保存後のリスト。共有モードではサービスが保存の前に読み直すので、画面が古い（相手の変更がまだ届いていない）こともあるが、「付いたか外れたか」は保存後の `after` で判定するので、利用者が見ていた状態から「付けた／準備OKになった」ときに鳴る。数量付きの持ち物も1タップで全部チェックなので特別扱いしない。
  - 置き場所の理由: 鳴らすかどうかは「画面にどう反応を返すか」の判断で、業務ルール（チェック・準備OKの定義）はドメインのメソッドに任せている。アプリケーション層は「取得→操作→保存」の段取りだけにする方針（CLAUDE.md）なので、表示専用の判断をまとめている `ui/format` に置く（`formatCheckCaption` や `resendCooldown` と同じ扱い）。
- UI はリポジトリの変更通知（`subscribe`）では鳴らさない。鳴らすのは S2 のタップの処理（`toggleItem` の成功）だけなので、相手の変更・リセット・復元では構造的に鳴らない。

#### 音の作り方
- ポンは **Web Audio API**（`OscillatorNode` ＋ `GainNode` のエンベロープ）で合成する。ファイルの読み込み・キャッシュが要らず、オフラインでも鳴る。
  - ポン: 正弦波 1つ。約 880Hz から 660Hz へ短く下げ、立ち上がり 8ms・指数で減衰（全体 約0.2秒）。ピーク 0.16。音の頭は 0 から、終わりは 0.0001 まで下げてから止め、プツッという音（クリック）を出さない。
- ピロリンは**利用者が用意した音声ファイル** `public/sounds/junbi-ok.mp3`（2026-11-29 変更。約1.34秒・モノラル 48kHz・128kbps・約22KB。公開の権利は利用者が確認済み）を `AudioBufferSourceNode` で鳴らす。
  - 置き場所は `public/sounds/` で、ビルド後は `/mochimono-check/sounds/junbi-ok.mp3`。URL は `composition.ts` で `import.meta.env.BASE_URL + 'sounds/junbi-ok.mp3'` を作って `WebAudioSoundPlayer` に渡す（インフラは URL を知らず、テストでは偽物の fetch を使う）。
  - **先読み**（2026-12-06 変更）: チェック画面（S2）を開いたとき（`player.preload()`）に、効果音が ON なら mp3 を fetch してバイト列を覚えておく（ファイルの取得はタップ無しでできる。AudioContext は作らない）。decode には AudioContext が要るので、最初の `prime()`（タップの処理の中）で AudioContext を作ったあとに `decodeAudioData` を始め、decode した `AudioBuffer` を覚えておく。`preload()` より先に `prime()` が呼ばれたときは、そこで fetch から始める。fetch は起動の間に1回だけ。効果音が OFF のときは読み込まない（OFF のまま使う人には通信もしない）。
    - 理由: 以前は最初の `prime()` で fetch を始めていたので、アプリを開いて最初のタップで準備OKになると（残り1つの状態で開いた、新しい版で読み込み直された直後など）読み込みが間に合わず、必ず合成音になっていた。
  - **少し待つ**（2026-12-06 変更）: 準備OKを鳴らす時点でまだ読み込み中（fetch 中・decode 中）なら、最大 `READY_SAMPLE_WAIT_MS`（500ms。名前付きの定数）だけ待ち、読み込めたらすぐ音声ファイルを鳴らす。待っても間に合わない・途中で失敗したときは、その時点で合成音を鳴らす。待っている間に AudioContext が捨てられた（裏に回った）ときは鳴らさない。チェックの「ポン」は待たない。AudioContext はタップの中の `prime()` で動き出しているので、少し後に鳴らしても iPhone で鳴る。
  - `decodeAudioData` は古い Safari（14.1 未満）が Promise を返さないので、コールバック形式で呼び、Promise が返ればその拒否も握りつぶす（二重に結果を受け取らないよう最初の1回だけ使う）。
  - **代用**: 読み込みか decode に失敗した（オフラインで未キャッシュ、ファイルが無いなど）、または待っても間に合わなかったときは、従来の合成音（三角波で C6・E6・G6・C7 を 70ms ずつずらして重ねる上がりのアルペジオ、ピーク 0.12、約0.5秒）を鳴らす。失敗したら同じ起動の間は再読み込みせず合成音を使う。例外は投げず、未処理の Promise の拒否も残さない。
  - **音量**: バッファは `GainNode` を通し、固定の音量 `READY_SAMPLE_GAIN = 0.18`（名前付きの定数）で鳴らす。理由: ファイルは実測でピーク −1.4 dBFS（約0.85）・平均（RMS）−17.2 dB。0.18 倍するとピークは約 −16.3 dBFS（約0.15）、RMS は約 −32.1 dB になる。これまでの合成音はポンのピーク 約0.157（−16.1 dBFS）、合成のピロリンはピーク 約0.124（−18.1 dBFS）・鳴っている間の RMS 約 −32.2 dB（どちらも同じエンベロープで計算した値）。ピークをポン（0.16 前後）にそろえると、平均の大きさもほぼ合成のピロリンと同じになるため、聞こえる大きさが今までとほぼ変わらない値として 0.18 にした。ファイルを差し替えたときは、この値を測り直す。
  - 長さはファイルのまま（約1.34秒）。ポンの「0.6秒未満」の目安は合成音だけに適用する。
- **オフライン**: `vite.config.ts` の `workbox.globPatterns` に `mp3` を加え、Service Worker のプリキャッシュに `sounds/junbi-ok.mp3` を含める（4.5）。一度開けばオフラインでもファイルの音が鳴る。
- インターフェース `SoundPlayer { preload(): void; prime(): void; play(kind: 'check' | 'ready'): void }` と `SoundPreferenceStore { isEnabled(): boolean; setEnabled(enabled: boolean): void }` は `src/application/SoundFeedback.ts`（`ConnectionStatusSource` と同じく、ブラウザ依存の実装をインフラ層に置くためのインターフェース）。実装は `src/infrastructure/sound/`：
  - `WebAudioSoundPlayer`: 効果音が OFF なら `prime` も `play` も何もしない（AudioContext も作らず、mp3 も読み込まない）。Web Audio が無い・例外が出たときも何もしない（**例外を投げない**）。
  - `LocalSoundPreferenceStore`: localStorage のキー `mochimono-check:sound-enabled` に `"true"` / `"false"`。無い・それ以外の値・読めない（例外）ときは **ON**。書けなかったときは警告だけにし、その起動の間は選んだ値を使う。
- `Services.sound`（`{ player, preference }`）として `composition.ts` で組み立て、ローカルモード・共有モードの両方で同じものを使う（共有モードでは所属が変わっても作り直さない）。

#### iPhone（iOS Safari・ホーム画面版）の注意
- AudioContext は**ユーザー操作の中で作る・再開する**必要がある。S2 のタップの処理で、保存を待つ前に**同期的に** `player.prime()`（作成または `resume()`）を呼び、保存に成功したら `play()` する。保存の後（await の後）ではユーザー操作の扱いが切れているため。画面ロック・電話の着信などで止まった AudioContext は、iPhone では `resume()` で直らない（`interrupted` / `suspended` のまま、または `running` と報告するのに音が出ない）ことがあり、アプリを再起動するまで鳴らなくなっていた（2026-12-04 修正）。そのため:
  - アプリが裏に回ったら（`visibilitychange` で `hidden`・`pagehide`）AudioContext を `close()` して捨てる。前面に戻って最初のタップの `prime()` で作り直す（タップの中なので iOS でも開始できる）。
  - `prime()` のときに AudioContext が `running` でなければ、`resume()` に頼らず閉じて作り直す。
  - decode 済みの準備OKの音声（`AudioBuffer`）は作り直した AudioContext でもそのまま使う。fetch したバイト列も覚えておくので、decode の前・途中で AudioContext が捨てられたときは、次の `prime()` で decode し直す（fetch し直さない）。
- `navigator.audioSession.type = 'ambient'`（Safari 16.4 以降）があれば、AudioContext を作る前に設定する。ほかのアプリの音楽を止めずに重ねて鳴り、**消音（マナーモード）スイッチ中は鳴らない**。無い環境では何もしない。
- iPhone の Safari はバイブレーション（`navigator.vibrate`）に対応していないので使わない。

#### 設定（S5 アプリの設定）
- 「効果音」のカードに切り替えスイッチ「チェックしたときに音を鳴らす」（`<input type="checkbox" role="switch">` をラベルで包み、行全体 48px 以上をタップ領域にする）と、注意書き「iPhone のマナーモード（消音）中は鳴りません。」。
- 端末ごとの設定（世帯で共有しない）。既定は ON。ローカルモード・共有モードのどちらにも出す。置き場所はバックアップのカードの前（共有モードでは「世帯」「この端末のリストを共有に移す」の後）。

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
値（JSON）。バックアップファイルは同じ内容に `exportedAt` と、資料・設定・スタンプの部分（5.21）を加えたもの:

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

- 上は第1段階（v1）の形。現在は v7: v2 でリストに `lastResetBy`、持ち物に `checkedBy`（9.7）、v3 で持ち物に `icon`（5.7）、v4 で持ち物に `weekdays`（5.9）、v5 で持ち物に `onlyOn`（5.10）、v6 でリストに `sortOrder`（5.11）、v7 で持ち物に `skippedAt` / `skippedBy`（5.13）を足した。
- localStorage 読み込み時に形式チェックを行い、壊れたデータは読み飛ばして `console.warn`（アプリ全体を落とさない）。壊れた生データは `mochimono-check:corrupted:<timestamp>` に退避し、退避できたら本体を読めたリストだけで書き直す（退避できなければ本体は書き換えない）。
  - 読み飛ばしたことは利用者にも知らせる。リポジトリが `takeSkippedDataReport()` で1回だけ報告し、リスト一覧（S1）に「読み込めないデータがありました（バックアップ済み）」と表示する（退避できなかったときは「（バックアップ済み）」を付けない）。報告は1回の起動につき1回まで。
- **`schemaVersion` がアプリの対応より新しい**（新しいバージョンのアプリで保存した後、古いキャッシュのアプリが起動した等）ときは、壊れたデータとは扱わない。退避も書き直しもせず、読み込み・保存・削除・全置き換えをすべて `NewerDataVersionError` で拒否する（古いアプリで新しいデータを上書きしないため）。画面には「新しいバージョンのデータです。アプリを再読み込みしてください」と「再読み込み」ボタンを出す。
  - `schemaVersion` が整数でない・1未満などは従来どおり壊れたデータとして扱う。
- バックアップ読み込み時は**1件でも不正なら全体を拒否**し、何も変更しない（中途半端な復元を避ける）。
- `sortOrder` は 1000 刻みで採番し、移動時は前後の中間値を入れる。間隔が詰まったら（差が 1 未満）リスト内で振り直す。リストの並び順（5.11）も同じ考え方で、間隔が詰まったら全リストを振り直す。

### 5.3 Supabase（第2段階）

概要。確定した定義（制約・RLS・関数）は 9.3〜9.5。

```
households         (id uuid pk, created_by → auth.users, created_at)
household_members  (id uuid pk, household_id fk, user_id fk → auth.users unique, display_name text,
                    created_at, updated_at)
household_invites  (code text pk, household_id fk, created_by → household_members, created_at,
                    expires_at, used_at null, used_by null)
checklists         (id uuid pk, household_id fk, name text,
                    last_reset_at timestamptz null, last_reset_by → household_members null,
                    sort_order float8,  -- 5.11
                    created_at, updated_at)
items              (id uuid pk, household_id, checklist_id fk, name text, quantity int, sort_order double precision,
                    checked_at timestamptz null, checked_by → household_members null,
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

- **データ**: `schemaVersion: 2` で `Item.checkedBy: MemberId | null`、`Checklist.lastResetBy: MemberId | null` を追加。v1 → v2 の移行では両方 `null`（「不明」扱い）。詳細は 9.6・9.7。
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

### 5.5 リストの複製（Q11 回答、2026-11-29 実装）

「旅行」リストを旅行ごとに使い回すなどのために、リストを複製できる。データ形式（localStorage・バックアップ・Supabase のテーブル）の変更は不要。

- ドメイン: `Checklist.duplicate(params: { newId, newName, newItemId: () => ItemId }, now): Checklist`
  - 持ち物の名前・数量・並び順（`sortOrder` の値をそのまま）をコピーし、**ID は全部新しく採番**する（リスト・持ち物とも）。
  - チェック状態はすべて未チェック（`checkedAt = null`、`checkedBy = null`）、`lastResetAt = null`、`lastResetBy = null`。元のリストがチェック済み・リセット済みでも同じ。
  - `createdAt / updatedAt = now`（リスト・持ち物とも）。元のリストは変わらない（イミュータブル）。
  - 名前は `create` と同じルールで検証する（1〜30文字、前後の空白を除く）。不正なら `ValidationError`。元と同じ名前も許す（リスト名の重複はもともと許している）。
  - ID 採番はドメインで行わず、関数として外から渡す（`now` と同じ考え方）。採番した ID が重なったら `DomainError`。
  - 「誰が」は記録しない（チェックもリセットもしていない新しいリストなので、`by` を受け取らない）。
- 既定の名前: `defaultDuplicateName(name)` → `「${name}のコピー」`（例「旅行のコピー」）。30文字に収まるよう、元の名前の末尾をコードポイント単位で切り詰める（名前の文字数の数え方 `normalizeName` と同じ）。ドメインの純粋な関数（`Checklist.ts`）。
- アプリケーション: `ChecklistService.duplicateChecklist(id, newName): Promise<Checklist>`。他の変更操作と同じ `SerialExecutor` の中で「元のリストを取得 → `duplicate`（`Clock` と `IdGenerator` を使う）→ 新しいリストを保存」。元のリストが無ければ `ChecklistNotFoundError`。元のリストは保存しない。
- 共有モード: 新しいリストはリポジトリのキャッシュに無いので、既存の差分保存（9.9）がそのまま `save_checklist` の `mode: 'upsert'`・全持ち物で1トランザクションに保存する。RPC・テーブル・RLS の変更はなし（新しいマイグレーションも不要）。相手の端末には Realtime の通知で届く。
- UI: リスト設定（S4）の名前のカードと削除（危険な操作）の間に「リストの複製」カードと「このリストを複製」ボタン。押すと複製シート（D5、`Modal` の sheet）を開く。タイトル「リストを複製」、名前の入力欄（既定 `defaultDuplicateName`）、説明「持ち物と並び順をコピーします。チェックはすべて外れた状態になります。」、「キャンセル」「複製する」。名前の `ValidationError` は入力欄の下に出す。
  - 複製したら新しいリストのチェック画面（S2）へ進み（作成と同じく `replaceWithParent`、「戻る」で一覧）、「『旅行』を複製しました」と一度だけ知らせる（バックアップ復元の件数と同じく、履歴の state で受け取り、履歴からは消す）。
  - 確認ダイアログは出さない（取り消したければ新しいリストを削除すればよく、元のデータは変わらないため）。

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

### 5.7 持ち物のアイコン（2026-11-29 追加）

字が読めない 2〜5 歳の子どもでも「何を持っていくか」が分かり、自分でチェックできるよう、持ち物ごとにイラストのアイコンを付けられる。画像は `public/item-icons/<id>.png`（いらすとや、256×256・背景透過。出典・規約・追加手順は `docs/item-icons.md`）。

#### データ
- ドメイン: `Item.icon: ItemIconId | null`（`ItemIconId` は `string` の別名。`domain/checklist/Item.ts`）。アイコンなしは `null`。
  - 検証は**形式だけ**: `/^[a-z0-9-]{1,40}$/`（違えば `ValidationError`、field: `icon`）。アイコンの一覧にあるかは見ない。新しい版のアプリで足したアイコンを古い版で開いても、値を消さずに残すため（表示できないアイコンは何も出さない）。
  - `Item.create(params: { …, icon? })`（省略時 `null`）、`withIcon(icon, now)`（同じ値なら自身を返す。変えたら持ち物の `updatedAt = now`）、`ItemSnapshot.icon`、`restore` で検証。
  - `Checklist.addItem({ id, name, quantity?, icon? }, now)`、`updateItem(itemId, { name?, quantity?, icon? }, now)`（`icon: undefined` は変えない、`icon: null` はアイコンなしにする）。名前・数量と同じく持ち物の更新で、リストの `updatedAt` は変えない。
  - `duplicate`（5.5）はアイコンもコピーする。
- アプリケーション: `ChecklistService.addItem(id, name, quantity, icon = null)`、`updateItem(id, itemId, { name?, quantity?, icon? })`。
- 保存形式 **v3**（localStorage・バックアップ。5.2・9.7）: `ItemDtoV3 = ItemDtoV2 & { icon: string | null }`。`CURRENT_SCHEMA_VERSION = 3`、`MIGRATIONS[2]` で v2 → v3（持ち物に `icon: null` を足す。壊れたリスト・持ち物はそのまま残し、Mapper の検証で読み飛ばす）。v1・v2 のデータ・バックアップは移行して読める。v3 では `icon` キーは必須（値は `null` か文字列）。
- Supabase: `items.icon text null`、CHECK `icon is null or icon ~ '^[a-z0-9-]{1,40}$'`（ドメインと同じ形式）。マイグレーション `supabase/migrations/20261129000700_item_icons.sql` で列を足し、`save_checklist` / `replace_all_checklists` / `import_checklists` を `create or replace`（中身は 0500 と同じで `icon` を足しただけ。`SECURITY DEFINER`・`search_path = ''`・世帯の絞り込み・「誰が」の扱い・権限はそのまま）。
  - **古いアプリとの互換**: アプリを公開してしばらくは、相手の iPhone がキャッシュの古いアプリ（`icon` を知らない）のまま動くことがある。古いアプリの `save_checklist` は持ち物の JSON に `icon` キーを入れない。そのとき保存済みのアイコンを `null` で消さないよう、**`icon` キーが無い持ち物は保存済みの `icon` を残す**（新しい行なら `null`）。キーがあれば（`null` でも）その値にする。`replace_all_checklists`（復元）・`import_checklists`（取り込み）は全置き換え・新規の追加なので、キーが無ければ `null`。
  - 古いアプリは `icon` 列を select しないので読み込みは今までどおり動く。新しいアプリは `icon` を select するので、**マイグレーションを先に適用してからアプリを公開する**（逆だと読み込みが失敗する。`docs/supabase-setup.md`）。
  - 行の型 `ItemRow.icon`、`ITEM_COLUMNS` に `icon`、`SupabaseRowMapper` で読み書き（行に `icon` キーが無ければ `null` として読む）、差分（9.9）はアイコンの違いも持ち物の変更として送る。
  - RLS・Realtime は変更なし（`items` の行の変更として届く）。

#### アイコンの一覧（カタログ）
- `src/ui/item-icons/catalog.json`: `[{ id, label, aliases, group, generic?, file, source, title }]`（表示順）。`group` は選ぶ画面の見出し（`basic` 服・身のまわり／`school` 学校／`subject` 教科。2026-12-27 に小学校の持ち物 36 個と教科 13 個を追加）。`aliases` は名前からの候補に使う別名・読みがな（「くつした」「ソックス」）。アプリが import して使う（画像は `public/item-icons/` のまま）。UI 層の表示用データで、ドメインは一覧を知らない。
- `src/ui/item-icons/itemIcons.ts`（純粋な関数）:
  - `ITEM_ICONS`: 一覧（`{ id, label, url, group }`）。見出しと順番は `ITEM_ICON_GROUPS`。
  - `itemIconOf(id: string | null): { id, label, url } | null` — 一覧に無い・`null` なら `null`。URL は `import.meta.env.BASE_URL + 'item-icons/' + file`。
  - `suggestItemIcon(name: string): ItemIconId | null` — 名前がラベルか別名を**含めば**（部分一致）そのアイコン（「Tシャツ」「長袖Tシャツ」→ `tshirt`、「くつした」「ソックス2足」→ `socks`）。比較は表記ゆれを吸収する（`normalizeForMatching`：NFKC・カタカナ→ひらがな・空白除去・英字の小文字化。対象の絞り込みと共用、`src/domain/shared/`）。複数の語を含むときは長い語を優先し（「半ズボン」は `ズボン` ではなく `半ズボン`、「ハーフパンツ」は `パンツ` ではなく `半ズボン`）、同じ長さなら名前の**後ろにある方**（日本語の複合語は最後の語が中心。「パンツタイプおむつ」→ `おむつ`）、それも同じなら一覧の順。教科書・ノート・プリントは一覧で `generic: true` にし、ほかのアイコンの語もあればそちらを先に選ぶ（「算数ノート」「国語の教科書」は教科のアイコン、「連絡ノート」は連絡帳）。空白だけの名前は `null`。形態素解析は使わない（辞書が数MB以上と重く、短い名詞の一覧には別名で足りる）。
- 画像はビルドの `dist/item-icons/` に入り、Service Worker のプリキャッシュ（`png`、4.5）でオフラインでも出る（82 枚で約 1.2 MB）。

#### 画面
- **S2 チェック画面の行**: `[チェック印] [アイコン 56px] [名前・「7:30 パパ」]`。アイコンは名前の補助なので `alt=""`（読み上げは今までどおり名前）。行全体がタップ領域のまま。チェック済みは取り消し線＋チェック印（今までどおり）に加え、アイコンを少し薄く（不透明度 0.55）。アイコンが無い・一覧に無い持ち物は今までどおり（空きを作らない）。
- **S3 編集画面の行**: 名前の前に小さなアイコン（32px）。
- **D2 持ち物の追加・編集シート**: 数量の下に「アイコン」欄。今のアイコン（小さな画像＋名前）か「なし」と「選ぶ」を表示したボタン。押すとシートの中がアイコン選択に切り替わる（シートを重ねない。名前・数量の入力は保たれる）。
  - アイコン選択: タイトル「アイコンを選ぶ」、スクロールできるグリッド（iPhone の幅で4列、タイルは 64px 以上、画像の下に名前）。先頭は「なし」。そのあとに見出し（服・身のまわり／学校／教科）ごとに並べる。選んでいるタイルを枠と色で強調。`role="radiogroup"` と各タイル `role="radio"`・`aria-checked`・名前のラベル。タイルを押すと選んで元の入力に戻る。「戻る」で選ばずに戻る。
  - 追加のときは、入力した名前が一覧のラベルか別名を含んだら（部分一致・表記ゆれを吸収）、そのアイコンを自動で選ぶ（`suggestItemIcon`）。利用者が自分でアイコン（「なし」を含む）を選んだ後は自動で変えない。続けて追加するときは「なし」に戻る。編集のときは自動で選ばない。
- **ダークモード**: 画像は背景透過で黒い線が見えにくくなるため、アイコンは常に明るい角丸のタイル（`#ffffff` 系の固定色）の上に置く。
- 業務ルールは持たない（アイコンの検証はドメイン、表示に使う一覧・候補は UI の純粋な関数）。

#### テスト
- ドメイン: `create` の省略時 `null`・指定、形式違反（大文字・空白・41文字・空文字）は `ValidationError`、一覧に無い ID も受け付ける、`withIcon`（同じ値は自身、`null` にできる、`updatedAt`）、`updateItem` の `icon: undefined`／`null`、`duplicate` がアイコンをコピー、`restore`。
- アプリケーション: `addItem` / `updateItem` でアイコンが保存される。
- 保存形式: v2 → v3（`icon: null`）、v1 → v3、v3 の往復、`icon` キーが無い・文字列でない・形式違反の v3 は読み飛ばす、v2 のバックアップを読める、v4 は `NewerSchemaVersionError`。
- Supabase: 行の往復、差分（アイコンだけの変更で1行）。pgTAP `supabase/tests/07_item_icons.test.sql`: 列と CHECK、アイコン付きの保存、`null` への変更、`icon` キーの無い持ち物で保存済みのアイコンが残る（新しい行は `null`）、復元・取り込みでアイコンが入る、不正な形式は拒否、RLS は変わらない。
- UI: `itemIconOf`（一覧に無い ID・`null` → `null`、URL）、`suggestItemIcon`（完全一致・部分一致・表記ゆれ・別名・長い語の優先・同じ長さなら後ろの語・一致しない）、教科書・ノート・プリントよりほかの語を優先、カタログのラベル・別名が表記ゆれを吸収しても重複しないこと、見出しごとにまとまっていること、画像ファイルと一覧が一致すること。ドメイン: `normalizeForMatching`。

### 5.8 リストを文章で送る（2026-12-05 追加）

祖父母やシッターに子どもを預けるときなどに、リストの中身を LINE などで送れるようにする。リスト設定（S4）の「リストを文章で送る」から。

- 文面（`ui/format/checklistShareText.ts` の `checklistShareText`）: 1行目に「{リスト名}の持ち物」、続けて持ち物を並び順どおり1行ずつ「・{名前}」（数量が2以上なら「・着替え ×3」。`Item.label` と同じ）。曜日付きの持ち物（5.9）は「・シーツ（月曜）」のように曜日の印を付ける。今回だけの持ち物（5.10）は「・お弁当（12/10だけ）」のように日付を付け、日付が過ぎたもの（終わった持ち物）は入れない（`Checklist.currentItems(対象日)`）。チェックの状態・誰がチェックしたか・アイコンは入れない（相手に渡すのは「何を持っていくか」だけ）。
- ボタン: 共有シートが使える端末（iPhone など）は「LINE などで送る」（`navigator.share`）と「コピー」、使えない端末は「コピー」だけ。招待コード（9.12 S6）と同じ `TextShareGateway` を使う。そのため `TextShareGateway` を共有モードだけでなくローカルモードの `Services.share` にも置く（共有モードの `SharedServices.share` と同じもの）。
- 持ち物が0件のときはボタンを押せなくし、「持ち物がまだありません」と出す。
- 共有シートを閉じた（キャンセル）ときは何も出さない。送れなかったときは「送れませんでした。コピーして送ってください」、コピーできなかったときは「コピーできませんでした」と出す。
- 保存形式・ドメイン・Supabase の変更はない。テスト: 文面（数量・並び順・1件）。

### 5.9 曜日ごとの持ち物（2026-12-05 追加、Q19）

「月曜だけシーツ・布団カバー」「金曜は上履きを持ち帰る」のような曜日の決まりを持ち物に付けられるようにする。

#### 決めごと（Q19 回答）
- 持ち物ごとに「毎日」（既定）か「曜日（複数可）」を選ぶ。
- **対象日**は、アドバイスの基準の対象日と同じ規則 `adviceTargetDate(now, ADVICE_SWITCH_HOUR)`（端末ローカルの時刻で0時〜11時59分は今日、12時以降は明日。切り替え時刻は `src/config/adviceDefaults.ts`）。**お休みの日を飛ばす判定（`skipDaysOff`）は使わない**（チェックリストの表示が登録情報やアドバイスの設定に左右されないように）。日曜の12時からは月曜の持ち物が出る。
- 対象日に使わない持ち物（曜日付きで、対象日の曜日を含まない）は**隠さず薄く表示**し、曜日の印を付ける。進捗（「3 / 7」）・準備OK・一覧の「あと：…」の数から外す。行の位置は日によって変わらない。タップしてチェックすることはできる（持っていくこともあるので止めない。数えないだけ）。
- リセットは曜日に関係なくすべてのチェックを外す（6.1 のまま）。最終チェック日時も曜日に関係なく全部の持ち物から決める。

#### ドメイン
- `Weekday`（`src/domain/checklist/Item.ts`）: 0=日〜6=土の整数（`LocalDate.dayOfWeek()` と同じ）。
- `normalizeWeekdays(value)`（`validation.ts`）: `null`・空配列 → `null`（毎日）、7曜日全部 → `null`、重複は1つに、昇順に並べる。0〜6 の整数以外・配列でない値は `ValidationError`（field: `weekdays`）。`Item.create` / `withWeekdays` / `restore` で使う。
- `Item.weekdays`・`Item.isNeededOn(day)`・`Item.withWeekdays(weekdays, now)`（同じ曜日なら自身を返す。`updatedAt` を更新。5.10 で日付と合わせた `withSchedule` に置き換え）。
- `Checklist`: `isItemNeededOn(itemId, day)`、`neededCount(day)`、`checkedCount(day)`、`isReady(day)`、`uncheckedItems(day)`、`hasWeekdayItems()`（5.10 で `hasScheduledItems()` に改名）、`allCheckedCount()`（対象日に関係なくチェック済みの数。リセットボタンを押せるか・確認の「n個のチェックが外れます」に使う）（2.2）。`addItem` / `updateItem` に `weekdays`、`duplicate` は曜日もコピー。
- 対象日 `day` は UI が `useNow` の `now` から求めて渡す（ドメインは現在時刻を知らない）。

#### 画面
- `useNow` は0時に加えて切り替え時刻（12時）にも `now` を更新する（開いたまま12時をまたいでも対象日が変わる）。
- S2 チェック画面: 曜日付きの持ち物があるリストだけ、進捗の上に「明日 12/8(火) の持ち物」（`targetDayText`）を出す（曜日付きの持ち物が無いリストは今までどおり）。曜日付きの持ち物の行は名前の横に曜日の印（1曜日「月曜」、月〜金「平日」、土日「土日」、それ以外「月・木」。月曜始まりで並べる）。対象日に使わない行は薄く表示し（取り消し線は付けない）、読み上げは「（明日は使いません）」。対象日に使う持ち物が0件（全部が曜日付きで対象日に当たらない）なら、進捗の代わりに「明日 12/8(火) に使う持ち物はありません」。
- 効果音・アドバイスのシート（4.6・design-advice.md 5.2）: 「タップで準備OKになった瞬間」は `isReady(対象日)` で判定する。対象日に使わない持ち物をチェックしても準備OKにはならない。
- S1 リスト一覧: 進捗・準備OKのバッジ・「あと：…」は対象日の持ち物で数える。対象日に使う持ち物が0件なら「今日は持ち物なし」「明日は持ち物なし」。
- S3 持ち物の編集: 行に曜日の印。
- D2 持ち物の編集シート: 「曜日」欄。月〜日の7つのボタン（押すとオン・オフ。`aria-pressed`）と説明「選ばなければ毎日です」。7つ全部を選ぶと毎日として保存する。
- 文章で送る（5.8）: 「・シーツ（月曜）」のように曜日の印を付ける。
- 曜日の印の整形（`weekdaysMark`）・対象日（`checklistTargetDay(now)`）・読み上げの文言は `src/ui/format/weekdays.ts`、文章で送る1行分は `shareLabel`（`checklistShareText.ts`）（表示専用）。
- リセットボタン（押せるか）と確認の「n個のチェックが外れます」は、対象日に関係なく全部のチェックを数える（`allCheckedCount()`。リセットは曜日に関係なく全部外すため）。

#### 保存形式
- localStorage・バックアップ: **v4**。持ち物に `weekdays: number[] | null`。v3 → v4 で `weekdays: null`（毎日）を足す。読み込みは `normalizeWeekdays` で検証し、不正なら壊れたデータとして読み飛ばす（5.2）。
- Supabase: マイグレーション `supabase/migrations/20261208001500_item_weekdays.sql`。
  - `items.weekdays smallint[] null`。CHECK: `null` か、1〜7個で全要素が 0〜6。
  - 書き込み RPC（`save_checklist` / `replace_all_checklists` / `import_checklists`）を `weekdays` 付きにする（中身は `20261129000700_item_icons.sql` と同じで `weekdays` を足しただけ）。
  - **古いアプリとの互換**: `weekdays` を知らない古いアプリ（相手の iPhone のキャッシュなど）は `save_checklist` の持ち物の JSON に `weekdays` キーを入れない。そのときは保存済みの曜日を残す（新しい行なら `null`）。キーがあれば（`null` でも）その値にする（`icon` と同じ）。古いアプリは曜日を知らないので、曜日付きの持ち物も毎日の持ち物として数える（表示が少し違うだけで壊れない）。
  - 新しいアプリは `weekdays` 列を select するので、**このマイグレーションはアプリを公開する前に適用する**（`docs/supabase-setup.md`）。
  - 行の変換（`SupabaseRowMapper`）は、列が無い行（マイグレーション前の形）を `null` として読む。差分（`checklistDiff`）は曜日の変化も1行の変更として送る。

#### テスト
- ドメイン: `normalizeWeekdays`（null・空・全部・重複・並び・範囲外・整数でない・配列でない）、`isNeededOn`、`withWeekdays`（同じ値は自身・`updatedAt`）、`neededCount` / `checkedCount` / `isReady` / `uncheckedItems` の対象日による違い（使わない持ち物はチェックしても数えない、対象日に使う持ち物が0件なら準備OKでない）、`duplicate` が曜日をコピー、`restore` の検証。
- アプリケーション: `addItem` / `updateItem` で曜日が保存される。
- 保存形式: v3 → v4、v1 → v4、v4 の往復、`weekdays` が不正な v4 は読み飛ばす、v5 は `NewerSchemaVersionError`。
- Supabase: 行の往復（列が無い行は `null`）、差分（曜日だけの変更で1行）。pgTAP `supabase/tests/15_item_weekdays.test.sql`: 列と CHECK、曜日付きの保存、`null` への変更、`weekdays` キーの無い持ち物で保存済みの曜日が残る（新しい行は `null`）、復元・取り込みで曜日が入る、不正な値は拒否。
- UI: 曜日の印・文面の整形、`useNow` の次の更新時刻（0時と12時の早い方）。

### 5.10 今回だけの持ち物（2026-12-05 追加、Q20）

「12/10(木) は遠足なのでお弁当」「明日だけ絵の具セット」のように、決まった1日だけ使う持ち物を付けられるようにする。おたよりなどから登録した「明日の情報」（`docs/design-advice.md`）から、そのまま持ち物に足せるようにする。

#### 決めごと（Q20 回答）
- 持ち物ごとの「使う日」を **［毎日］（既定）［曜日］（5.9）［日付］** から選ぶ。［日付］は1日だけ（今回だけの持ち物）。曜日と日付を両方持つことはない。
- 日付を選んだときの既定は**対象日**（5.9 と同じ `checklistTargetDay(now)`。12時前は今日、12時以降は明日）。対象日より前の日付は選べない（編集で日付を変えないときは、過ぎた日付のままでも保存できる）。
- **S2 チェック画面**: 今回だけの持ち物は、**日付が対象日のときだけ表示**し、ほかの日は**隠す**（曜日の持ち物のように薄く出すことはしない。一度きりの持ち物が毎日並ぶと邪魔なため）。表示する日は進捗・準備OKの数に入る。行には「今回だけ」の印。
- **S3 持ち物の編集**: 日付に関係なく全部を出し、日付の印「12/10(木)」を付ける。日付が過ぎたもの（日付が対象日より前。以下「終わった持ち物」）は薄くして「12/10(木)・終了」。
- 終わった持ち物は、チェック画面・一覧（S1）の数・文章で送る（5.8）に出さない。**次にリセットしたときに削除する**。日付による自動の削除・チェックの変更はしない（リセットは利用者が押したときだけ、の方針（Q1）のまま）。
  - リセットの確認（D3）に「終わった今回だけの持ち物（n個）を削除します」と足す。チェックが0件でも終わった持ち物があればリセットを押せる。
- **アドバイスのシート**（`docs/design-advice.md` 5.2）の「明日の情報」の各項目に「持ち物に追加」ボタンを付ける。押すとシートを閉じ、持ち物の追加シート（D2）を、名前＝項目の内容（先頭の30文字）、使う日＝［日付］のその日（アドバイスの対象日）を入れた状態で開く。利用者が名前を直してから「追加」で保存する（**情報から直接保存しない**。読み取り結果を確認してから保存する方針と同じ）。1件だけ足す流れなので、保存したらシートを閉じる（S3 から開いた追加シートは続けて追加できるように開いたまま）。
  - 2026-12-07（Q-A43）から、中継サーバーがあるときは D2 の前に **AI の候補**を出す（D2a。下の「AI の候補から追加」）。D2 の下書きは、候補が無い・AI が使えないときの入力欄として残る。
  - アドバイスの対象日は、お休みの日を飛ばしたとき「お休み明け」の日になる（金曜の午後なら月曜）。その持ち物はチェック画面の対象日がその日になったとき（日曜の12時以降）に出る。すぐには出ないので、追加したあとに知らせる（下の「表示の時間と知らせ」、Q21）。
- **資料の中身（S10、`docs/design-advice.md` 5.5）** の日付のある項目からも、前もって「持ち物に追加」できる（Q21。下の「資料の中身から前もって追加」）。

#### ドメイン
- `Item.onlyOn: LocalDate | null`（2.2）。`weekdays` と `onlyOn` の両方が `null` 以外なら `ValidationError`（field: `onlyOn`）。`Item.create` / `restore` / `withSchedule` で検査する。
- `Item.withSchedule(weekdays, onlyOn, now)`: 使う日をまとめて変える（`withWeekdays` を置き換える）。曜日は `normalizeWeekdays` で正規化し、正規化した値が両方とも同じなら自身を返す。
- `Item.isNeededOn(day)`: `onlyOn` があれば `onlyOn` が `day` と同じ日か。無ければ曜日（5.9）。
- `Item.isShownOn(day)`: チェック画面に出すか。`onlyOn` があれば `day` と同じ日のときだけ、無ければ常に `true`。
- `Item.isExpiredOn(day)`: `onlyOn` が `day` より前か（終わった持ち物）。
- `Checklist`（2.2）:
  - `itemsShownOn(day)`（チェック画面に並べる）、`currentItems(day)`（終わっていない持ち物。文章で送る）、`expiredItems(day)`（終わった持ち物。リセットの確認の個数）。どれも並び順どおり。
  - `hasWeekdayItems()` を `hasScheduledItems()` に改名し、日付の付いた持ち物も含める（チェック画面に対象日を出すか）。
  - `reset(now, by, day)`: `day` を渡すと、チェックを外すのに加えて `expiredItems(day)` を削除する。`lastResetAt` は削除する前の全持ち物の `checkedAt` で計算する（6.1）。`day` を省略したときは削除しない（テスト・既存の呼び出し用。`ChecklistService.reset(id, day)` は常に渡す）。
  - `addItem` / `updateItem` に `onlyOn`。`updateItem` は `weekdays` か `onlyOn` のどちらかが指定されたら、指定の無い方は今の値のまま `withSchedule` に渡す（両方が `null` 以外になれば `ValidationError`）。画面は常に両方を送る。
  - `duplicate`（5.5）は日付もコピーする（終わった持ち物も。複製先の次のリセットで消える）。
  - 数える系（`neededCount` / `checkedCount` / `isReady` / `uncheckedItems`）は `isNeededOn` で数えるので、今回だけの持ち物はその日だけ数える。`allCheckedCount` / `lastCheckedAt` は今のまま（終わった持ち物のチェックも含む）。
- 対象日 `day` は UI が `useNow` の `now` から求めて渡す（5.9 と同じ。ドメインは現在時刻を知らない）。

#### 画面
- D2「使う日」欄（「曜日」欄を置き換える）: ［毎日］［曜日］［日付］の3つから1つを選ぶ（ラジオボタン。見た目は横並びのボタン）。
  - ［曜日］: 月〜日のボタン（5.9 のまま）。1つも選ばなければ毎日として保存する。
  - ［日付］: 日付の入力（`<input type="date">`、`min` は対象日）と説明「12/10(木) に使う持ち物です。前の日の12時からチェック画面に出て、過ぎたら次のリセットで消えます」（Q21。「12時」は切り替え時刻の設定値）。日付が空なら「日付を選んでください」、対象日より前に変えたら「過ぎた日付は選べません」と出して保存しない（iPhone の日付の入力は `min` を守らないことがあるので、保存の前にも確かめる）。
  - 追加で続けて入力するとき（保存後も開いたまま）、名前・数量・アイコンは空に、使う日は開いたときの状態（ふつうは毎日、アドバイスから開いたときはその日付）に戻す。
  - アドバイス・資料の中身（S10）から開いたときは、名前の上に小さく「元の情報：{見出し：}内容」を出す（名前は30文字までなので、長い内容を見ながら直せるように）。名前は内容の改行・続く空白を1つの空白にまとめ、先頭の30文字にする（`ui/format/itemFromInfo.ts`）。
- S2: `itemsShownOn(対象日)` だけを並べる。今回だけの持ち物の行は名前の横に「今回だけ」の印（曜日の印と同じ見た目）。対象日の表示は `hasScheduledItems()` のとき。
- S2 のリセット: 押せるのは `allCheckedCount() > 0` か `expiredItems(対象日)` が1件以上のとき。確認は「n個のチェックが外れます。」に、終わった持ち物があれば「終わった今回だけの持ち物（m個）を削除します。」を足す（チェックが0件なら前半を出さない）。`checklistService.reset(id, 対象日)`。
- S2 のアドバイスのシート: 「持ち物に追加」は「明日の情報」（日付のある項目。リストに関連する項目と「ほかの情報」の両方）の各行の右に置く。「今月のお知らせ」（日付のない項目）には付けない。押すと `AdviceSheet` を閉じてから D2 を開く（シートを重ねない）。追加して今回だけの持ち物が対象日に増えると準備OKでなくなる（バナーとシートのボタンは消える。5.2 のとおり）。
- S1: 数える系が `isNeededOn` を使うのでそのまま（今回だけの持ち物はその日だけ数える）。
- S4 文章で送る（5.8）: `currentItems(対象日)` を並べ、今回だけの持ち物は「（12/10だけ）」を付ける。
- 日付の印（「12/10(木)」）・「今回だけ」の文言は `src/ui/format/weekdays.ts`（表示専用）。

#### 表示の時間と知らせ（2026-12-06 追加、Q21）
- 今回だけの持ち物がチェック画面に出るのは、その日付が対象日のあいだ。つまり**前の日の12時から当日の11時59分まで**（`checklistTargetDay` の規則のまま。12時は `ADVICE_SWITCH_HOUR`）。日付は「持って行く日」のままにする（準備する日にずらすと、前の日の12時より前から出てしまう）。
- 出はじめる時刻は `targetDateStartsAt(date, switchHour)`（`domain/advice/targetDate.ts`。`adviceTargetDate` の逆）。日付の前の日の切り替え時刻（`{ date: 前の日, hour: switchHour }`）。切り替え時刻が 24 以上（いつも今日が対象日）なら、その日の 0 時。
- アドバイスの対象日（お休みの日を飛ばす）とチェック画面の対象日（飛ばさない）は、お休み明けのアドバイスのとき（金曜の12時以降〜日曜の11時59分）にずれる。このとき「持ち物に追加」した持ち物はすぐには出ないので、**いつ出るかを知らせる**:
  - S2: 追加した持ち物の日付が対象日より後なら、画面の上（複製の知らせと同じ場所）に「「{名前}」を 12/7(月) の持ち物に追加しました。今日 12時からこの画面に出ます」（`role="status"`）。日付が対象日になったら（持ち物が出たら）知らせは消える。画面を離れても消える。
  - 「今日 12時から」は `targetDateStartsAt` の日が今日なら「今日」、明日なら「明日」、それ以外は「12/14(月)」（`ui/format/weekdays.ts`）。
- チェック画面に「これから出る持ち物」を薄く並べることはしない（Q20 の「ほかの日は隠す」のまま）。前もって登録した持ち物は S3 で日付の印付きで確かめられる。

#### 資料の中身から前もって追加（2026-12-06 追加、Q21）
- おたよりを登録したその場で、遠足のお弁当・健康診断の問診票など先の日の持ち物を用意できるように、S10（資料の中身）の日付のある項目のうち、**日付が対象日以降**の各行に「持ち物に追加」を置く。日付のない項目・過ぎた日付の項目・リストが1つも無いときは出さない。
- 押すと D2 を、アドバイスのシートから開くときと同じ下書き（名前＝内容の先頭30文字、使う日＝［日付］のその項目の日付、元の情報）で開く。直してから「追加」で保存し、保存したらシートを閉じる（情報から直接保存しない）。中継サーバーがあるときは、アドバイスのシートと同じく AI の候補（D2a）から（Q-A43）。
- **追加するリスト**: リストが2つ以上なら D2 の上（元の情報の下）に「追加するリスト」の選択（`<select>`）を出す。最初に選ばれているのは、この資料を使うリスト（`AdviceSettings.usesSource`、design-advice.md Q-A29）の1つ目。無ければ1つ目のリスト。リストが1つならそのリストに足し、選択は出さない。「同じ名前の持ち物がすでにあります」は選んだリストで判定する。
- 保存したら S10 の上に「「お弁当」を「保育園」の 12/15(火) の持ち物に追加しました。12/14(月) 12時からチェック画面に出ます」（`role="status"`）。日付がもう対象日（チェック画面に出ている）なら後半は出さない。
- 項目と持ち物のつながりは保存しない（保存形式を変えない）。追加済みの印は出さない。二重に足したときは「同じ名前の持ち物がすでにあります」で気づける。

#### AI の候補から追加（2026-12-07 追加、`docs/design-advice.md` Q-A43）
- 「持ち物に追加」を押すと、AI（中継サーバーの `/v1/items`）が情報1件（見出し・内容）から持ち物の候補（名前・数量）を出す。利用者は候補を選んで「n件を追加」でまとめて足す。候補ごとに直してから足すこともできる。画面の流れは `docs/design-advice.md` 5.2「情報から持ち物を追加」（D2a）。
- 使う日は AI に決めさせない（項目の日付の［日付］）。準備すること（爪を切る・名前を書く）や献立は候補に出さない（指示文で除く）。
- **ドメイン**:
  - `normalizeItemSuggestions(raw): ItemSuggestion[]`（`domain/checklist/itemSuggestions.ts`）: AI の答えを候補にそろえる。名前は前後の空白を除き、改行・続く空白は1つの空白に。空・30文字（`NAME_MAX_LENGTH`）を超えるものは捨てる（文になっているものを切って使わない）。数量は 1〜99 の整数でなければ 1。表記ゆれ（`normalizeForMatching`）で同じ名前は最初の1つだけ。最大 `ITEM_SUGGESTIONS_MAX`（10）件。並びは AI の答えの順。
  - `Checklist.hasItemNeededOn(name, day)`（2.2）: その日の持ち物に同じ名前がもうあるか。ある候補は最初からチェックを外す（追加は止めない。曜日が違う同じ名前の持ち物や、終わった今回だけの持ち物は「もうある」としない）。
- **アプリケーション**: `ChecklistService.addItems(id, drafts)`: `drafts`（`{ name, quantity, icon, weekdays, onlyOn }` の配列）を並びの順に `Checklist.addItem` で足し、**1回で保存**する（途中で不正な値があれば何も保存しない）。0件なら何もせず今のリストを返す。
- 候補を出すのは `ItemSuggestionService`（`docs/design-advice.md` 1.2）。中継サーバーが無い・失敗・上限・候補なしは、今までどおり D2 の下書き。
- 保存形式・テーブルは変えない（項目と持ち物のつながり、AI の候補は保存しない）。

#### 保存形式
- localStorage・バックアップ: **v5**。持ち物に `onlyOn: string | null`（`"2026-12-10"` の形の年月日。端末のタイムゾーンの日付で、時刻は持たない）。v4 → v5 で `onlyOn: null` を足す。読み込みは `LocalDate.parse` と曜日との組み合わせで検証し、不正なら壊れたデータとして読み飛ばす（5.2）。
- Supabase: マイグレーション `supabase/migrations/20261209001600_item_only_on.sql`。
  - `items.only_on date null`。CHECK `items_schedule_exclusive`: `weekdays is null or only_on is null`。
  - 書き込み RPC（`save_checklist` / `replace_all_checklists` / `import_checklists`）を `only_on` 付きにする（中身は `20261208001500_item_weekdays.sql` と同じで `only_on` を足しただけ）。
  - **古いアプリとの互換**: `only_on` を知らない古いアプリは `save_checklist` の持ち物の JSON に `only_on` キーを入れない。そのときは保存済みの日付を残す（新しい行なら `null`）。ただし、そのアプリが曜日を付けた（`weekdays` キーがあり `null` でない）ときは日付を消す（使う日を曜日に変えたことになり、CHECK にも反しない）。古いアプリには今回だけの持ち物が毎日の持ち物に見え、リセットでも消えない（表示が違うだけで壊れない）。
  - 新しいアプリは `only_on` 列を select するので、**このマイグレーションはアプリを公開する前に適用する**（`docs/supabase-setup.md`）。
  - 行の変換（`SupabaseRowMapper`）は、列が無い行（マイグレーション前の形）を `null` として読む。差分（`checklistDiff`）は日付の変化も1行の変更として送る。リセットで消した持ち物は削除として送る（`deleteItemIds`）。

#### テスト
- ドメイン: 曜日と日付の両方 → `ValidationError`（`create` / `restore` / `withSchedule` / `updateItem`）、`isNeededOn` / `isShownOn` / `isExpiredOn`（前の日・同じ日・後の日）、`withSchedule`（同じ値は自身・曜日から日付へ・日付から毎日へ）、`updateItem` で片方だけ指定、`itemsShownOn` / `currentItems` / `expiredItems`、数える系（今回だけの持ち物はその日だけ数える）、`reset` に `day` を渡すと終わった持ち物だけ消える（同じ日・後の日の持ち物、曜日・毎日の持ち物は残る。`lastResetAt` に消した持ち物の `checkedAt` も入る）、`day` を省略すると消さない、`duplicate` が日付をコピー、`hasScheduledItems`。
- アプリケーション: `addItem` / `updateItem` で日付が保存される、`reset(id, day)` で終わった持ち物が消える。
- 保存形式: v4 → v5、v1 → v5、v5 の往復、`onlyOn` が不正・曜日と両方ある v5 は読み飛ばす、v6 は `NewerSchemaVersionError`。
- Supabase: 行の往復（列が無い行は `null`）、差分（日付だけの変更で1行・リセットで消した持ち物は削除）。pgTAP `supabase/tests/16_item_only_on.test.sql`: 列と CHECK、日付付きの保存、`null` への変更、`only_on` キーの無い持ち物で保存済みの日付が残る、そのとき曜日を付けると日付が消える、復元・取り込みで日付が入る、曜日と日付の両方は拒否。
- UI: 日付の印・文面の整形、情報から作る名前（改行・空白・30文字）。

### 5.11 リストの並べ替え（2026-12-06 追加、Q22）

一覧（S1）のリストの並び順を利用者が変えられるようにする（「保育園」をいつも一番上に置くなど）。これまでは作った順（`createdAt` の昇順）で固定だった。

#### 決めごと（Q22 回答）
- 並び順は**夫婦で共有**する。リストに並び順（`sortOrder`）を持たせ、共有モードは Supabase に保存する。どちらかが並べ替えると、相手の一覧も同じ順になる（Realtime の通知で届く）。競合はリストごとの後勝ち（5.3）。
- 操作は**一覧画面の並べ替えモード**:
  - S1 の左上（戻るボタンの位置。S1 には戻るボタンが無い）に「並べ替え」。リストが2つ以上のときだけ出す。右上の⚙の左には置かない（題名「持ち物チェック」と並べると幅 375〜390pt の iPhone で入りきらないため。iPhone の「時計」アプリの「編集」と同じ置き方）。
  - 押すと並べ替えモードになる。各カードの右に ↑↓ ボタンを出し、カードはリンクにしない（押してもリストを開かない。› も出さない）。名前・進捗などの表示はそのまま。
  - 左上の「並べ替え」と、下部の固定バーの「＋ リストを作成」は「完了」に替わる（同じ場所で切り替わる）。「完了」で元に戻る。⚙はそのまま。
  - ↑↓ を押すたびに保存する（持ち物の ↑↓ と同じ。「完了」でまとめて保存はしない）。↑ は先頭、↓ は末尾のカードで押せない。読み上げは「「保育園」を上へ」「「保育園」を下へ」。
  - 保存に失敗したら一覧の上にエラーを出す（並びは通知で元に戻る）。リストが1つ以下になったら（相手が消したなど）並べ替えモードを抜ける。
- 新しく作ったリスト・複製したリスト（5.5）・ローカルから共有に移したリスト（9.11）は**末尾**に足す。

#### ドメイン
- `Checklist.sortOrder: number`（有限の数。`validateSortOrder`）。`Checklist.create({ id, name, now, sortOrder? })`（省略時 1000）、`restore`（`ChecklistSnapshot.sortOrder`）、`toSnapshot`。
- `Checklist.withSortOrder(sortOrder, now)`: 同じ値なら自身を返す。変えたら `updatedAt = now`（リスト自体の更新）。
- `Checklist.duplicate(params: { newId, newName, newItemId, sortOrder? }, now)`: 複製したリストの並び順（省略時は元のリストと同じ値。`ChecklistService` は末尾の値を渡す）。
- `domain/checklist/checklistOrder.ts`（純粋な関数）:
  - `compareChecklists(a, b)`: `sortOrder` の昇順、同じなら `createdAt`、`id` の昇順。リポジトリの `findAll` はこの順で返す（`ChecklistRepository` の説明も「作成日時の昇順」から変える）。
  - `nextChecklistSortOrder(lists)`: 末尾に足すときの値（最大 + 1000。リストが無ければ 1000）。
  - `moveChecklist(lists, id, toIndex, now): Checklist[]`: 並べ替え。`lists` は今の並び（`findAll` の結果。中で `compareChecklists` で並べ直す）。`toIndex` は整数で、範囲外は先頭・末尾に丸める（整数でなければ `ValidationError`）。移したリストに前後の中間の `sortOrder`（先頭なら次 − 1000、末尾なら前 + 1000）を入れ、**変わったリストだけ**を返す（ふつうは1件）。前後の差が 1 未満なら全体を 1000 刻みで振り直し、値の変わったリストを全部返す。同じ位置なら空の配列。見つからない ID は `ChecklistNotFoundError`。持ち物の `moveItem` と同じ考え方。

#### アプリケーション
- `ChecklistService.createChecklist(name)` / `duplicateChecklist(id, name)`: `findAll` して `nextChecklistSortOrder` の値（末尾）で作る。
- `ChecklistService.moveChecklist(id, toIndex)`: `findAll` → `moveChecklist` → 変わったリストを順に `save` する（共有モードは1件ずつ楽観的更新）。振り直しの途中で失敗すると一部だけ変わるが、同じ値になっても `createdAt` の順で並ぶだけで壊れない。
- バックアップの復元は、保存されている並び順のまま。

#### 保存形式
- localStorage・バックアップ: **v6**。リストに `sortOrder: number`。v5 → v6 で、リストを `createdAt`（同じなら `id`）の昇順に並べて 1000, 2000, … を入れる（今の見た目の順のまま）。読み込みは有限の数か検証し、不正なら壊れたデータとして読み飛ばす（5.2）。
- Supabase: マイグレーション `supabase/migrations/20261210001700_checklist_sort_order.sql`。
  - `checklists.sort_order double precision not null`（有限の数の CHECK。`items.sort_order` と同じ）。既存の行は世帯ごとに `created_at, id` の順で 1000, 2000, … を入れてから `not null` にする。
  - 書き込み RPC（`save_checklist` / `replace_all_checklists` / `import_checklists`）を `sort_order` 付きにする（中身は `20261209001600_item_only_on.sql` と同じで、リストの `sort_order` を足しただけ）。
    - `save_checklist`: リストの JSON に `sort_order` キーがあればその値。**無ければ**（並べ替えを知らない古いアプリ。値が null のときも無いのと同じ）、新しいリストは世帯の最大 + 1000（末尾）、既存のリストは保存済みの値を残す。`items_only` では並び順を変えない。
    - `replace_all_checklists`（復元）: `sort_order` キーがあればその値、無ければ（null も）配列の順に 1000, 2000, …。
    - `import_checklists`（ローカル → 共有、9.11）: 世帯の今のリストの後ろに、配列の順（アプリは自分の並び順で送る）で 最大 + 1000, + 2000, … を入れる（送られた `sort_order` は使わない。世帯のリストと混ざらないように）。
  - 古いアプリは `created_at` の順で並べるので、並べ替えた順は見えない（壊れはしない）。
  - 新しいアプリは `sort_order` 列を select するので、**このマイグレーションはアプリを公開する前に適用する**（`docs/supabase-setup.md`）。
  - 行の変換（`SupabaseRowMapper`）は、列が無い行（マイグレーション前の形）を `0` として読む（全部同じ値になり、作成日時の順で並ぶ）。差分（`checklistDiff`）は `sort_order` の変化をリスト行の変更（`update`）として送る。取得は `sort_order, created_at, id` の順。

#### テスト
- ドメイン: `create` / `restore` の `sortOrder`（省略時 1000・有限でない値は `ValidationError`）、`withSortOrder`（同じ値は自身・`updatedAt`）、`duplicate` の `sortOrder`、`compareChecklists`（同じ値は作成日時・ID）、`nextChecklistSortOrder`（空・最大 + 1000）、`moveChecklist`（上へ・下へ・先頭・末尾・丸め・同じ位置・見つからない ID・間隔が詰まったら振り直し）。
- アプリケーション: 作成・複製が末尾に入る、`moveChecklist` で並びが変わり、変わったリストだけ保存される。
- 保存形式: v5 → v6（作成日時の順に 1000 刻み）、v1 → v6、v6 の往復、`sortOrder` が不正な v6 は読み飛ばす、v7 は `NewerDataVersionError`。
- Supabase: 行の往復（列が無い行は `0`）、差分（並び順だけの変更は `update`）。pgTAP `supabase/tests/17_checklist_sort_order.test.sql`: 列と CHECK、キーありの保存・変更、キーの無い新しいリストは世帯の末尾・既存は残る（ほかの世帯の値は数えない）、復元（キーあり・なし）、取り込みは世帯の末尾に配列の順。

### 5.12 リセットの「元に戻す」（2026-12-12 追加、Q23）

うっかりリセットしたときに、チェックを元に戻せるようにする。リセットは `lastResetAt` を変えるだけ（6章）なので、前の値に戻せばリセット前のチェックがそのまま戻る。

#### 決めごと（Q23）
- 確認ダイアログ（D3）は今までどおり出す。「元に戻す」は確認のあとの保険。
- リセットの直後、チェック画面（S2）の下の固定バーのすぐ上に「リセットしました」と［元に戻す］を重ねて出す（持ち物の行は動かさない）。読み上げは `role="status"`。
- 消えるのは、15 秒たったとき・持ち物をタップしたとき（次の操作をしたら取り消しの機会は終わり）・元に戻したとき・画面を離れたとき。時間は `RESET_UNDO_MS`（`src/ui/pages/ChecklistPage.tsx`）。
- 元に戻すと、`lastResetAt` / `lastResetBy` をリセット前の値に戻し、そのリセットで削除した終わった今回だけの持ち物（5.10）も戻す。リセットのあとにしたチェック（相手のものも）はそのまま残る。
- リセットのあとに別のリセットがあった（相手がリセットした、など）ときは戻さず、「その後にリセットされたため、元に戻せませんでした」と出す（`ResetUndoUnavailableError`）。
- 共有モードの制約: RPC `save_checklist` は「誰が」（`last_reset_by` / `checked_by`）を呼び出した本人のときだけ受け付ける（9.4）。そのため、前回のリセットや戻した持ち物のチェックが相手のものだったときは、元に戻したあとの「誰が」は記録なし（名前を出さない）になる。DB は変えない（「誰が」を他人の ID で書けるようにする方が危ないため）。

#### ドメイン
- `ResetUndo`（`checklistId`・このリセットで入れた `resetAt`・`previousResetAt`・`previousResetBy`・`removedItems`）。`resetUndoOf(before, after)` で、リセット前後のリストから作る。
- `Checklist.undoReset(undo, now)`: 今の `lastResetAt` が `undo.resetAt` と同じときだけ、`lastResetAt` / `lastResetBy` を戻し、`removedItems` のうち今のリストに無いものを足す（`sortOrder` 順）。違えば `ResetUndoUnavailableError`。別のリストの記録なら `DomainError`。`updatedAt` は `now`。

#### アプリケーション
- `ChecklistService.reset(id, day)` は `{ checklist, undo }` を返す。`undoReset(undo)` は「取得 → `undoReset` → 保存」。

#### テスト
- ドメイン: 戻すとチェックが戻る・リセット後のチェックは残る・`lastResetBy` が戻る・一度もリセットしていなかったリストは `null` に戻る・削除した今回だけの持ち物が並び順どおり戻る（すでにあるものは足さない）・別のリセットのあとは `ResetUndoUnavailableError`・別のリストの記録は `DomainError`。
- アプリケーション: リセット→元に戻すで保存され、元のチェック状態になる。
- 通しのテスト（Playwright）: リセット→［元に戻す］でチェックが戻る。

### 5.13 1回だけスキップ（2026-12-13 追加、Q24）

「今日はお昼寝が無いのでシーツは要らない」のように、その回だけ持って行かない持ち物を、持ち物を消したり編集したりせずに準備OKの数から外せるようにする。

#### 決めごと（Q24）
- チェック画面（S2）で持ち物の行を**長押し**（0.5 秒）すると、持ち物の名前を見出しにしたシートを出す: ［今回はスキップ］（スキップ中なら［スキップをやめる］）と［キャンセル］。行のタップ領域・見た目は今のまま（長押しのあとの離した指ではチェックしない）。
- スキップした持ち物は、チェックの印の代わりにスキップの印（丸に横線）、名前の横に「今回なし」、行を薄く表示する（取り消し線は付けない。チェック済みと見分けるため）。読み上げは「シーツ、今回なし」。共有モードでは、チェックと同じく下に「7:30 パパ」を小さく出す（スキップした人。9.6 と同じ扱い）。
- スキップした持ち物は、進捗の分母・準備OK・一覧のカードの「あと：…」から外す（対象日に使わない持ち物（5.9）と同じ扱い）。全部スキップして使う持ち物が0件になったときは準備OKにしない（今までの「0件なら準備OKにしない」と同じ）。
- スキップは**次のリセットで外れる**（日付で自動では外さない。リセットの考え方と同じ）。リセットの「元に戻す」（5.12）ではスキップも戻る。リセットボタンは、チェック済み・スキップ中・終わった今回だけの持ち物のどれかがあれば押せる。
- スキップ中の持ち物をタップするとスキップをやめてチェック済みにする（「やっぱり持って行く」）。チェック済みの持ち物をスキップするとチェックは外れる。
- 指で長押ししたあと離したときのクリックは取り消す（開いたばかりのシートの背景に当たって閉じないように）。キーボードではコンテキストメニューキー・Shift+F10 で開く。
- 長押しで操作できることに気づけるよう、持ち物の一覧の下に「持ち物を長押しすると「今回はスキップ」できます」と小さく出す。この端末で一度スキップしたら出さない（端末ごと。`mochimono-check:skip-hint-done`）。
- 子どもモード（5.14）では長押ししてもシートを出さない。
- スキップで準備OKになったとき（最後に残った持ち物をスキップした）も、チェックで準備OKになったときと同じく「ピロリン」を鳴らし（4.6）、スタンプを押し（5.15）、アドバイスのシートを開く（design-advice.md 5.2）。スキップのシートを閉じてから開く（`<dialog>` を重ねない）。準備OKにならないスキップでは何もしない（2026-12-12 修正。当初はスタンプだけでシートが開かなかった）。

#### ドメイン
- `Item.skippedAt` / `Item.skippedBy`（スキップした時刻と人。第1段階・ローカルモードの「人」は `null`）。チェックと同じく、`skippedAt > lastResetAt` のときだけスキップ中（6章）。
- チェックとスキップは両方は成り立たない: `skip` はチェックを外し、`check` はスキップを外す。古いアプリ（スキップを知らない）が保存して両方が有効になったときは、時刻が後の方を正とする。
- `Checklist.skipItem(itemId, now, by)` / `unskipItem(itemId, now)` / `isItemSkipped(itemId)` / `skipOf(itemId)` / `allSkippedCount()`。スキップの時刻はチェックと同じく `max(now, lastResetAt + 1ms)`。`toggleItem` はスキップ中の持ち物をチェック済みにする。
- 数える系のメソッド（`neededCount` / `checkedCount` / `isReady` / `uncheckedItems`）はスキップ中の持ち物を除く。`reset` の `lastResetAt` は全持ち物の `checkedAt` と `skippedAt` の最大値以上にする。

#### 保存
- localStorage・バックアップ: v7 で持ち物に `skippedAt` / `skippedBy` を足す（v6→v7 は両方 `null`）。
- Supabase: `items.skipped_at` / `items.skipped_by`（`20261214002000_item_skip.sql`）。`save_checklist` は `checked_by` と同じく、呼び出した本人のときだけ `skipped_by` を受け付ける。持ち物の JSON に `skipped_at` キーが無ければ保存済みの値を残す（古いアプリとの互換）。復元・取り込みはキーが無ければ `null`。pgTAP 20。

#### テスト
- ドメイン: スキップで数から外れ準備OKになる・リセットで外れる・元に戻すで戻る・タップでチェックに変わる・チェック済みのスキップでチェックが外れる・時計が遅れていても `lastResetAt` より後になる・両方有効なら後の方・全部スキップでは準備OKにならない・`restore` の検証（人だけあって時刻が無い等）。
- 保存: v6→v7 の移行・往復・Supabase の行の往復（列が無い行は `null`）。
- 通しのテスト: 長押し→［今回はスキップ］で「今回なし」になり、残りをチェックすると準備OK。

### 5.14 子どもモード（2026-12-13 追加、Q25）

字が読めない子どもでも、自分で持ち物をそろえられるようにするチェック画面の表示。

#### 決めごと（Q25）
- **使うかどうかは世帯で共有**する（アプリ設定 S5 の「子どもモード」の「子どもモードを使う」。`AdviceSettings.kidsMode`。既定はオフ）。オンのときだけ、チェック画面の下の固定バーに［子どもモード］ボタンを出す（リセット・編集と3つ並ぶので、表示はにこにこの顔と「子ども」。読み上げは「子どもモード」）。
- 子どもモードに**入るのはボタンを押したその端末だけ**（夫婦の片方が子どもに渡しても、もう片方の画面は変わらない）。入っているかどうかは端末に保存し（`mochimono-check:kids-mode-active`）、再読み込みしても子どもモードのまま。世帯の設定がオフになったら、端末の状態にかかわらず大人の表示にする。
- 子どもモードのチェック画面:
  - 戻る・⚙・下の固定バー（リセット・編集）・最終チェック／リセットの表示・長押しのスキップを出さない。
  - 持ち物の行を大きく（アイコンと文字を大きく）する。進捗は今までどおり出す。
  - 持ち物をタップしたときは、大人の表示と同じくチェックの効果音（4.6）だけを鳴らす（持ち物の名前の読み上げは Q25 のあと不要と判断して削除した）。
  - 準備OKになったら今までどおりアドバイスのシート（パレード）を開く。ただしシートの「持ち物に追加」は出さない。
  - 右上の小さな［おとな］ボタンを **2 秒長押し**すると大人の表示に戻る（押している間、ボタンの縁が満ちていく）。途中で離したら戻らない。
- 一覧（S1）など、チェック画面以外は子どもモードでも大人の表示のまま（子どもモードではそこへ移る手段を出さない）。

#### 保存
- `AdviceSettings.kidsMode`（ローカルは `advice-settings:v1` の v7 で `false` を足す。共有モードは `household_advice_settings.kids_mode`（`20261214002100_advice_kids_mode.sql`、pgTAP 21）。`save_advice_settings` はキーが無ければ保存済みの値を残す）。設計は `docs/design-advice.md` 2.3・2.6 に合わせる。
- 端末の「今、子どもモードか」は `KidsModeDeviceStore`（localStorage。スキップの案内を出し終えたかと一緒に `LocalDeviceUiStateStore` が持つ。どちらも既定はオフ）。世帯の設定がオフになったら端末の状態も外す（あとでオンにしても勝手に子どもモードに入らない）。

#### テスト
- ドメイン: `AdviceSettings` の `kidsMode` の既定・更新・スナップショットの往復。
- 保存: 設定の v6→v7 の移行・Supabase の行の往復。
- 通しのテスト: 設定で子どもモードを使う→チェック画面の［子どもモード］で編集・リセットが消える→［おとな］の長押しで戻る。

### 5.15 スタンプ帳（2026-12-13 追加、Q26）

準備OKにできた日にスタンプが1つたまり、台紙で眺められる。子どもが準備を楽しみにできるようにする。

#### 決めごと（Q26）
- **世帯で1日1個**。どれかのリストが、**自分のタップ（チェック・スキップ）で準備OKになった**とき、チェック画面の対象日（12時前は今日、12時以降は明日。5.9 と同じ規則）の分を押す。すでにその日の分があれば何もしない（2つ目のリストを準備しても増えない）。夫婦のどちらの端末で押しても同じ台紙にたまる。
- 一度押したスタンプは消さない（リセット・リセットの「元に戻す」・チェックを外しても残る）。消す画面は作らない。
- 押すのに失敗しても（通信できないなど）チェックは止めず、エラーも出さない（次に準備OKにしたときにまた押す）。
- **絵柄はその日の車両**: 日付で1両決める（`stampVehicleId(day, STAMP_ROTATIONS)`。車両の並びを1日に1つずつ順番に使う。同じ日ならいつ見ても同じ）。車両の絵を丸い枠の中に入れ、下に日付（「12/11」）を出す。
  - 車両は**33種類**（2026-12-27、Q37。`src/config/stampVehicles.ts`）: 電車パレードの13種類と、スタンプ・図鑑だけの20種類。**電車パレードで走るのは13種類**（今までの10種類とドクターイエロー・ロマンスカー GSE・MSE）**だけ**（`src/config/vehicles.ts`）。
  - **もうもらったスタンプの絵柄は変えない**。2026年までの日は今までの10種類の並び、2027-01-01 からは33種類の並びを使う。今後また増やすときも、前の並びは書き換えず、公開より後の日付から始まる並びを足す（`StampRotation.from`）。
- **台紙は10個で1枚**（`STAMPS_PER_CARD`）。日付の順に並べる。
- **10個ごとにお祝い**: その日のスタンプが10個目・20個目…（日付の順で数えて10の倍数番目）なら、準備OKのシートで電車が「おめでとう」の旗を引き（誕生日と同じしくみ。電車パレードを表示しない設定でも走らせる。design-advice.md 5.3b・Q-A52）、「スタンプ 10こ たまったよ！」の一行を出す。誕生日と重なったら両方の一行を出す。
- **見る場所**:
  - 準備OKのシート（`AdviceSheet`）の、パレード・空模様の下に「スタンプ 12こ」とその日のスタンプを出し、押すと台紙（`StampBookSheet`）が開く。子どもモードでも開ける。
  - 一覧（S1）の、リストの上に［スタンプ帳 12こ］を出し、押すと台紙が開く。まだ1つも無いときは出さない。
  - 台紙は下から出るシート。「ぜんぶで 12こ」と、いちばん新しい台紙（10マス。押した日はその日の車両と日付、まだのマスは点線の丸と番号）。［‹ まえ］［つぎ ›］で前の台紙を見られる。
  - **スタンプをタップすると車両の名前**（2026-12-27、Q37）: 台紙の上に、選んだスタンプの車両の大きな絵・名前（漢字・数字・英字の名前には読みがなも）・日付を出す。最初は、その台紙のいちばん新しいスタンプを選んでおく。準備OKのシートと一覧のスタンプは今までどおり押すと台紙が開くので、そこで名前が見える。
  - シートの上のボタンで［スタンプ］と［でんしゃずかん］（5.20）を切り替える。［閉じる］は下に固定する。
- アドバイスを出さないリスト（シートが開かない）でもスタンプは押す（一覧から見られる）。

#### ドメイン
- `src/domain/stamps/StampBook.ts`: `Stamp`（`day: LocalDate`・`stampedAt: Date`）。`StampBook.of(stamps)`（日付でそろえ、同じ日は1つ）・`count`・`has(day)`・`withStamp(day, now)`（あれば同じインスタンス）・`ordinalOf(day)`（日付の順で何番目か。無ければ null）・`milestoneOn(day)`（10の倍数番目なら番号、違えば null）・`cards()`（10個ずつに分けた台紙）。`stampVehicleId(day, rotations)`。

#### アプリケーション
- `StampService.stamp(day)`: 「取得 → 無ければ足して保存」。`load()`・`subscribe()`。

#### 保存
- ローカルモード: localStorage の別のキー `mochimono-check:stamps:v1`（`{ schemaVersion: 1, stamps: [{ day: "2026-12-11", stampedAt: "…Z" }] }`）。壊れていれば空として扱う（次に押したときに書き直す）。新しい形式なら読まず・上書きしない。バックアップに入れる（5.21）。
- 共有モード: テーブル `household_stamps`（`household_id`・`day date`・`stamped_at timestamptz`。主キーは `(household_id, day)`。世帯を消すと消える）。RLS で自分の世帯だけ select。書き込みは RPC `add_stamp(p_day date)` だけ（無ければ入れる・あれば何もしない。サーバーの今日の前後7日の外は `invalid_payload`）。Realtime で相手が押したスタンプも届く。`20261215002200_household_stamps.sql`、pgTAP 22。

#### テスト
- ドメイン: 1日1個・日付の順・何番目か・10の倍数番目のお祝い・台紙の分け方・車両の決め方（同じ日は同じ、並びを足しても前の日の絵柄は変わらない、2026年の絵柄が今までと同じ）。
- 保存: localStorage の往復・壊れたデータ・新しい形式。Supabase の行の読み込み。
- 画面（通しのテスト）: 準備OKでシートに「スタンプ 1こ」・リセットして準備OKにしても1こ・一覧から台紙を開ける・10個目でお祝いの一行・スタンプをタップすると名前が変わる。

### 5.16 前回の準備のまま（2026-12-12 追加、Q27）

前の回（前の対象日）に準備したリストが、次の日も「準備OK」と出たままになるのを見分けられるようにする。自動ではチェックを外さない（Q1）ので、リセットするまでは前回のチェックが残る。これまでは最終チェックの日時を注意色にするだけ（4.3）で、大きな「準備OK」と［アドバイス］はそのまま出ていた。［アドバイス］を押すと、まだ準備していない次の対象日のアドバイスを作って保存していた（リスト・対象日ごとに1回なので、準備の前に作った内容がそのまま使われる）。

#### 決めごと（Q27）
- **前回の準備のまま**とは、いま有効なチェック・スキップのうちいちばん新しい時刻（`lastActionAt`）が、チェック画面の対象日（5.9。12時前は今日、12時以降は明日）の**区切り**より前のこと。区切りはその日が対象日になる時刻（前の日の12時。`targetDateStartsAt`）。例: 12/10 20:00 に準備（対象日 12/11）→ 12/11 7:00 は同じ回なので「準備OK」→ 12/11 12:00 からは前回の準備のまま。
- 前回の準備のままで、しかも準備OK（対象日に使う持ち物が全部チェック済み）のとき:
  - チェック画面（S2）: 「準備OK」のバナーの代わりに、同じ場所に「前回の準備のままです」「12/11(金) の分のチェックが残っています」（いちばん新しい操作の時刻の対象日）と［リセットして準備を始める］を出す（注意色。準備OKのバナーと違い、画面の上部には固定しない）。押すと今までどおりリセットの確認ダイアログ（D3。Q6）を出し、リセットしたら「元に戻す」（5.12）を出す。
  - ［アドバイス］は出さず、アドバイスのシートも開かない（次の対象日のアドバイスを準備の前に作らない）。
  - 一覧（S1）のカード: 「準備OK」の印と緑の枠の代わりに「前回のまま」の印（注意色）。
  - 子どもモード（5.14）: リセットのボタンは出さず「リセットは［おとな］に戻ってからできます」と出す（子どもが準備OKと思って持ち物をタップし、チェックを外してしまわないように）。
- 準備OKでない（途中までの）前回のチェックは今までどおり（最終チェックの注意色だけ。4.3）。持ち物をタップしたら新しい回とみなす（いちばん新しい操作が今になるため）。前回のチェックの1つを外してまたチェックすると、そのタップで準備OKになり、今までどおり効果音・スタンプ・シートが出る（残りは前回のチェックのまま。リセットするかは利用者が決める）。
- チェックは外さない（自動でリセットしない。Q1）。表示と案内だけを変え、数える系のメソッド（`isReady` など）の意味は変えない。
- 画面に出す準備OK（バナー・一覧の印・効果音・スタンプ・シートを開く判定）は `isReadyThisRound(day, roundStart)`（準備OKで、前回の準備のままでない）で決める。前回の準備のままの準備OKから、スキップなどの自分のタップで今回の準備OKになったときも、準備OKになった瞬間として扱う。
- 画面を開いたまま12時（切り替え時刻）になったら、`useNow` で表示が切り替わる（開いていたアドバイスのシートは閉じる）。

#### ドメイン
- `Checklist.lastActionAt()`: いま有効なチェック・スキップの時刻の最大値。無ければ `null`。
- `Checklist.isFromEarlierRound(roundStart)`: `lastActionAt()` が `roundStart` より前なら true（無ければ false）。
- `Checklist.isReadyThisRound(day, roundStart)`: `isReady(day)` で、`isFromEarlierRound(roundStart)` でない。
- `targetDateStartTime(date, switchHour)`（`src/domain/advice/targetDate.ts`）: `targetDateStartsAt` を端末ローカルの日時（`Date`）にしたもの。UI は `checklistRoundStart(day)`（`src/ui/format/weekdays.ts`）で切り替え時刻を渡す。

#### テスト
- ドメイン: 区切りより前・ちょうど・後、チェックが無い、スキップの方が新しい、リセットより前の古いチェックは数えない。`targetDateStartTime`（切り替え時刻が 24 以上ならその日の0時）。
- 通しのテスト: 前の晩に準備OK → 次の日の夕方に開くと「準備OK」と［アドバイス］が出ず「前回の準備のままです」→［リセットして準備を始める］→確認→チェックが外れる。一覧のカードに「前回のまま」。

### 5.17 通知（プッシュ通知。2026-12-12 追加、Q28・Q29・Q30）

iPhone のホーム画面に追加したアプリに、持ち物の準備の通知を送る（iOS 16.4 以降の Web Push）。持ち物の中身は通知の文に入れるだけで、持ち物として増えるものはない。**共有モードで、中継サーバー（`worker/`）に通知の設定をしたビルドだけ**で使える（ローカルモードは送る元が無いので使えない。画面で説明する）。

#### 決めごと（Q28）
- **通知は3種類**。どれも、通知するリストに選んだリストだけが対象。
  | 種類 | いつ | 文の例 | 押すと |
  |---|---|---|---|
  | 準備がまだ | 世帯で決めた時刻（既定 20:30。30分刻み） | 「「保育園」の準備がまだです」「明日の持ち物 あと2つ：連絡帳、水筒」 | そのリストのチェック画面 |
  | 今回だけの持ち物の予告 | 前の日の12時（今回だけの持ち物がチェック画面に出はじめる時刻。5.10・Q21） | 「今回だけの持ち物」「明日の「保育園」に「お弁当」があります」 | そのリストのチェック画面 |
  | 相手が準備OKにした | 相手のタップで準備OKになったとき（`becameReady`。スキップでも） | 「「保育園」準備OK」「パパが準備OKにしました」 | そのリストのチェック画面 |
- **設定は世帯で共通**（`AdviceSettings.notification`。子どもモードと同じく夫婦で共有）:
  - 通知するリスト: リストごとのスイッチ。**既定はオフ**（新しいリストもオフ。普段使わないリストがあるため）。
  - **通知する日**（Q29）: オンにしたリストごとに、「準備がまだ」を送る**準備する日**（対象日。20:30 なら次の日）の曜日（月〜日）と「祝日」を選ぶ。**既定はすべて**（今までと同じ動き）。平日用と土日用でリストを分けて使うときに、土日用のリストへ平日の分が届かないようにするため（例: 平日に持って行くリストは月〜金。週明けの月曜に持って行くリストは月。土日に持って行くリストは土・日）。
    - 画面では、ボタンの曜日を「通知が届く日」と読み違えないよう、**持って行く日**と呼び、選んだ日と時刻から計算した**通知が届く日**も出す（Q30。`NotificationSettings.arrivalWeekdays(checklistId, switchHour)`。時刻が対象日の切り替え時刻（12時）以降なら前の日、より前ならその日。「祝日の分は祝日の前の日に届きます」）。
    - 準備する日が祝日（`isJapaneseHoliday`。holidays-jp か計算。振替休日を含む。年末年始は祝日に数えない）なら「祝日」で、祝日でなければその曜日で決める。どれも選ばなければ、そのリストの「準備がまだ」は届かない。
    - 下の「お休みの日の扱い」も今までどおり一緒に使う（選んだ日でもお休みの日なら送らない）。土日用のリストは、アドバイスの設定の「土日祝日はお休みの日とみなす」をオフにして使う。
    - 選んでいない日でも、その日に**今回だけの持ち物があれば送る**（お休みの日の扱いと同じ）。予告と「相手が準備OKにした」は通知する日に関係なく送る。
    - リストの通知をオフにすると、そのリストの通知する日も消える（もう一度オンにするとすべての日に戻る）。
  - 種類ごとのスイッチ（3つ。既定はオン。リストを1つもオンにしなければ何も届かない）と、「準備がまだ」の時刻（6:00〜23:30 の30分刻み）。
  - 「〇日まで止める」（一時停止）は作らない。
  - **お休みの期間**（Q34・Q35。夏休みなど）: 通知するリストごとに「7/21〜8/31」のような期間を登録すると、**持って行く日**がその期間（両端を含む）の「準備がまだ」を送らない。既定は無し。
    - 期間は持って行く日で決めるので、8/31 までの休みなら、9/1 の分が 8/31 の夜に届く（休み明けの前の晩から元に戻る）。
    - 期間の中でも、その日の**今回だけの持ち物があれば送る**（登校日・プールなど。お休みの日の扱いと同じ）。予告と「相手が準備OKにした」も今までどおり送る。
    - 止めるのは「準備がまだ」の通知だけ。チェック画面・アドバイス・スタンプは変えない（期間中に自分から準備する日は普段どおり使える）。
    - 1つのリストに10件まで、1件は1年まで。終わりの日が過ぎた期間は「終わりました」と出し、次に期間を足したときに消す。リストの通知をオフにすると、そのリストの期間も消える（通知する日と同じ）。
- **受け取るかは端末ごと**: 設定の「この端末で受け取る」で、その端末の通知の許可を求めて購読し、オフで購読をやめる（iPhone の通知の許可はそのままでも、アプリの中でオン・オフできる）。夫婦それぞれの iPhone で1回ずつオンにする。ログアウトするときはその端末の購読をやめる。
- **お休みの日の扱い**（アドバイスと同じ `isDayOff`。リストごとの「土日祝日はお休みの日とみなす」と、世帯の「年末年始」に従う。design-advice.md Q-A38・Q-A39・Q-A44）:
  - 準備がまだ: 対象日（その時刻での対象日。20:30 なら明日。5.9）が**お休みの日なら送らない**。金曜の夜は届かず、日曜の夜に月曜の分が届く（月曜が祝日なら月曜の夜に火曜の分）。対象日がお休みの日でも、その日の**今回だけの持ち物があれば普通の日として送る**。対象日に使う持ち物が0件のリストにも送らない。
  - 今回だけの持ち物の予告: 日付がはっきりしているので、**お休みの日でも送る**。
  - 相手が準備OKにした: お休みの日に関係なく送る（準備したこと自体を知らせる）。
- **準備がまだの中身**: 対象日に準備OK（`isReadyThisRound`。5.16）なら送らない。準備OKでも前回の準備のまま（5.16）なら「「保育園」は前回の準備のままです」「リセットして、明日の準備を始めましょう」。それ以外は、まだの持ち物を並び順に3つまで（4つ以上は「ほか2つ」）。
- **今回だけの持ち物の予告の中身**: 日付がその日（明日）の今回だけの持ち物のうち、まだチェック・スキップしていないもの。名前を「」で並べる（4つ以上は「ほか2つ」）。無ければ送らない。
- **相手が準備OKにした**: 準備OKにした人（表示名）の**ほかのメンバー**の端末にだけ送る（本人のほかの端末にも送らない）。同じリスト・同じ対象日には1回だけ（チェックを外してまた準備OKにしても2回目は送らない）。
- 同じ種類・リスト・日の通知は1回だけ（中継サーバーの KV で覚える。時刻を変えても同じ日にもう一度は送らない）。
- 通知の文には、リスト名・持ち物の名前・表示名だけを入れる。登録情報（おたより）の中身は入れない。

#### しくみ
- **Web Push**（RFC 8030・8291・8292）。鍵は VAPID（P-256）の1組。秘密鍵は中継サーバーのシークレット `VAPID_PRIVATE_KEY`（JWK の JSON）だけに置き、公開鍵は中継サーバーが `POST /v1/push/config` で返す（ビルドの設定を増やさない）。
- 送るのは中継サーバー（Cloudflare Workers）。通知の中身は端末の鍵で暗号化する（aes128gcm。WebCrypto で作る。外部のライブラリは使わない）。Supabase は中継サーバーから**サービスの鍵**（service role / secret key。シークレット `SUPABASE_SERVICE_ROLE_KEY`）で読む。どちらの鍵もフロント・リポジトリ・ログには書かない。
  - 中継サーバーが使う表の権限（読む表と、購読の削除）は、Supabase の既定の権限に頼らず、マイグレーション（`20261217002400_relay_service_role_grants.sql`）で `service_role` に明示する。新しい表に自動で権限を付けない設定のプロジェクトでも動くように。手元のテスト用の代用品（`local-shim`）も `service_role` には既定の権限を付けず、書き忘れをテストで見つける。中継サーバーで新しい表を読むときは、このように権限を足すマイグレーションも作る。
- **準備がまだ・予告**: 中継サーバーの定期実行（cron。30分ごと、`0,30 * * * *`）。実行の予定時刻を日本時間にして（Cloudflare は UTC なので、端末ローカルではなく +9時間で計算する）、12:00 なら予告、世帯の「準備がまだ」の時刻と同じなら準備がまだを送る。判定はドメインの `scheduledNotices`（下）で、アプリと同じ規則を使う。祝日は holidays-jp を取り、取れなければ計算（Q-A44）。
  - 読むのは、まず通知するリストがある世帯の設定（`notify_checklist_ids` が空でない行）だけ。その時刻に送るものがあり得る世帯だけ、通知するリスト（持ち物つき）を読み、「準備がまだ」の時刻なら、その日の項目がある資料（項目はその日の分だけ）と祝日の一覧も読む。端末は送るときだけ読む。
  - 送り先は世帯の全員の端末。プッシュサービスに持っておいてもらう時間（TTL）は 12時間。世帯ごとに失敗しても、ほかの世帯は続ける。ログは `{"cron":"push","slot":"20:30","households":1,"notices":1,"sent":2,"errors":[]}` のような件数・状態番号だけ。
  - 中継サーバー（`worker/`）は、ドメイン（`src/domain/`）と、ブラウザ・supabase-js に依存しない行の読み方（`SupabaseRowMapper`・`SupabaseAdviceRowMapper`・`SupabaseInfoRowMapper`・`holidaysJp.ts`）を import して、アプリと同じ判定・読み方を使う。
- **相手が準備OKにした**: 準備OKにした端末が、保存のあと中継サーバーの `POST /v1/push/ready`（`{ checklistId }`）を呼ぶ。ログインのトークン（Supabase のアクセストークン）を `Authorization: Bearer` で付け、中継サーバーは Supabase の `/auth/v1/user` で本人を確かめ、その人の世帯・表示名・リスト名をデータベースから読む（端末から送られた名前は使わない）。設定でオフ・通知しないリストなら何もしない。失敗してもチェックは止めず、エラーも出さない（スタンプと同じ）。
  - トークンが無い・無効・世帯に入っていない人は 401（`unauthorized`）。その世帯に無いリストは 404。Supabase を読めなければ 502（印 `supabase_<状態番号>`）。
  - サービスの鍵・URL が違っても `/auth/v1/user` は 401 になるので、本人を確かめられなかったときは、サービスの鍵で表を読めるか（`household_members` の id 1件）も確かめる。読めなければ 502（`supabase_<状態番号>`）にして、鍵の間違い・権限の不足をログインの切れ（401）と見分ける。
  - 重複の印は、送る相手の端末があるときだけ、送る前に付ける（相手の端末がまだ無ければ印を付けず、あとで相手がオンにしたら届く）。対象日は中継サーバーで日本時間から決める（12時より前は今日、12時からは明日）。
  - プッシュサービスに持っておいてもらう時間（TTL）は、相手の準備OK 6時間・試しに送る 10分。
- **試しに送る**: 設定の［この端末に試しに送る］で `POST /v1/push/test`（`{ endpoint }`）。その端末がその人の購読なら「通知のテスト」を送る（ほかの人の購読・無い購読なら送らずに 0 台）。プッシュサービスが断ったら 502（印 `push_<状態番号>`）。
  - 断った理由の印（Apple の `{"reason":"BadJwtToken"}` の reason。英字だけ・30文字まで）があれば、`push_403_BadJwtToken` のように印の後ろに付け、ログの行にも `"reasons":[…]` で残す。読むのは断られたときの本文の 1KB までで、形の違う文は読まない・残さない。
  - 失敗の文は画面にそのまま出し、原因の印を後ろに付ける（`PushTestError`。「試しの通知を送れませんでした。（原因: supabase_403）」）。ログを見なくても原因を見分けられるように。1日の上限（429）は「今日は通知を送れる回数を使い切りました。明日またお試しください。」、401 は「ログインを確かめられませんでした。ログアウトして、もう一度ログインしてください。」。
- 中継サーバーの1日の上限 `DAILY_LIMIT_PUSH`（ready と test の合計。`wrangler.toml` で 100。本人を確かめたあとに数える）。プリフライトで `Authorization` ヘッダーも許す。設定の手順は `docs/push-setup.md`。
- 送り先（購読の endpoint）は既知のプッシュサービス（`*.push.apple.com`・`fcm.googleapis.com`・`*.push.services.mozilla.com`・`*.notify.windows.com`）の https だけを受け付ける（保存の RPC と、送る前の中継サーバーの両方で確かめる）。プッシュサービスが 404・410 を返した購読は消す。
- 端末の Service Worker（vite-plugin-pwa の generateSW に `importScripts` で足す `public/push-sw.js`）が通知を出し、押されたら開いているアプリを前に出して、そのリストのチェック画面へ移る（開いていなければ開く）。送る中身は JSON `{ title, body, path, tag }`（`path` は `/lists/<id>` か `/` だけ。`contract/push.ts` の `PushMessage`）。同じリストの同じ種類は `tag` で1つにまとめる。
- iPhone では、ホーム画面に追加したアプリ（iOS 16.4 以降）でだけ通知を受け取れる。Safari で開いているときは「ホーム画面に追加したアプリで使えます」と出す。通知が拒否されていたら「iPhone の「設定」→「通知」→「持ち物」で許可してください」と出す。

#### ドメイン（`src/domain/notification/`）
- `NotificationSettings`（値オブジェクト）: `checklistIds`（通知するリスト。上限 50）・`notReady`・`notReadyAt`（`"HH:00"` か `"HH:30"`）・`upcoming`・`partnerReady`・`breaks`（お休みの期間。Q34・Q35。`breaksFor(checklistId)`・`onBreak(checklistId, day)`・`withBreakAdded(checklistId, { from, to }, today)`・`withBreakRemoved(checklistId, period)`）・`days`（通知する日。Q29。`daysFor(checklistId)`（既定はすべて）・`withDays(checklistId, days)`・`notReadyOn(checklistId, day, isHoliday)`・`arrivalWeekdays(checklistId, switchHour)`（Q30。届く曜日）・`arrivesDayBefore(switchHour)`）。`defaults()`（リストなし・種類はすべてオン・20:30）・`restore(snapshot)`（値の無い古い設定は既定）・`notifies(checklistId)`・`with(changes)`・`withList(checklistId, on)`。`AdviceSettings.notification` に持ち、`AdviceSettings.withNotificationList(checklistId, on, actor, now)`・`update({ notification })` で変える。
- `pushNotices.ts`: `notReadyNotice(checklist, { day, dayLabel, roundStart })`・`upcomingNotice(checklist, day, dayLabel)`・`partnerReadyNotice(memberName, checklist)`・`testNotice()`（どれも `{ title, body, path, tag }`。送らないときは null）。`scheduledNotices({ slot, day, dayLabel, roundStart, switchHour, settings, checklists, info, holidays })`（その時刻に送る通知を、種類・リスト・対象日と一緒に返す。重複の印の鍵はこの3つで作る）。お休みの日は `isDayOff(day, info.entriesOn(day, settings.audienceFor(id), 資料 → settings.usesSource(資料, id)).length, settings.dayOffRuleFor(id), holidays)`（アプリのアドバイスと同じ数え方）で、今回だけの持ち物があれば送る。

#### アプリケーション
- `PushService`（`src/application/push/`）: `deviceStatus()`（使えない理由・許可・購読しているか）・`enable()`（タップの中で許可を求め、購読して `save_push_subscription`）・`disable()`・`sync()`（起動時。購読があればサーバーの記録を新しくし、公開鍵が変わっていたら購読し直す）・`sendTest()`・`announceReady(checklist, settings)`（設定でオンのときだけ中継サーバーを呼ぶ）。端末の部品（`PushGateway`。ブラウザの PushManager・Notification）、中継サーバー（`PushRelay`）、購読の保存（`PushSubscriptionRegistry`。Supabase の RPC）はインターフェースで受け取る。

#### 保存
- 世帯の設定: `household_advice_settings` に列を足す（`notify_checklist_ids uuid[]`・`notify_not_ready boolean`・`notify_not_ready_at text`・`notify_upcoming boolean`・`notify_partner_ready boolean`）。`save_advice_settings` は渡されなかったキーを保存済みの値のままにする（古いアプリとの互換。kids_mode と同じ）。ローカルモードの `advice-settings` は版を 8 に上げて `notification` を足す（ローカルモードでは使わないが、形式はそろえる）。
  - 通知する日（Q29）: `notify_days jsonb`（`20261218002500_notify_days.sql`）。リスト ID → `{ "weekdays": [0〜6], "holidays": 真偽 }`（0=日。昇順・重複なし）。すべての日のリストは持たない（既定）。キーは通知するリストだけ（50件まで）。`save_advice_settings` はキーが無ければ保存済みの値のまま（古いアプリとの互換）。ローカルモードは版を 9 に上げて `notification.days`（`{}`）を足す。
  - お休みの期間（Q34・Q35）: `notify_breaks jsonb`（`20261227002700_notify_breaks.sql`、pgTAP 26）。リスト ID → `[{ "from": "2027-07-21", "to": "2027-08-31" }]`（始まりの順・重複なし）。期間の無いリストは持たない。50リスト・1リスト10件・1件366日まで。`save_advice_settings` はキーが無ければ保存済みの値のまま。適用前のサーバーでは保存されないので、マイグレーションの適用が先、アプリの公開が後。ローカルモードは版を 11 に上げて `notification.breaks`（`{}`）を足す。
- 端末の購読: テーブル `push_subscriptions`（`endpoint` が主キー・`household_id`・`member_id`・`p256dh`・`auth`・`created_at`・`updated_at`）。RLS で自分の購読だけ select。書き込みは RPC `save_push_subscription(p_endpoint, p_p256dh, p_auth)`（同じ endpoint は呼んだ人のものに付け替える。1人10台まで、古いものから消す）・`delete_push_subscription(p_endpoint)`（自分の購読だけ）。メンバーが世帯から抜ける・外されると消える。`20261216002300_push_notifications.sql`、pgTAP 23。
- 重複を防ぐ印は中継サーバーの KV（`push:sent:<種類>:<世帯>:<リスト>:<日付>`。2日で消える）。

#### 画面
- アプリの設定（S5）に「通知」の欄と［通知の設定］。ローカルモードでは「通知は夫婦で共有するモードで使えます」とだけ出す。
- 通知の設定（`/settings/notifications`）:
  - 「この端末」: 状態の文と［この端末で受け取る］のスイッチ・［この端末に試しに送る］。中継サーバーに鍵が無いときは「通知の準備ができていません」と、設定する人向けの［通知の鍵を作る］（端末の中で鍵の組を作り、中継サーバーに登録する値を表示してコピーできる。どこにも送らない）。
  - 「通知するリスト」（世帯で共通）: リストごとのスイッチ。オンのリストの下に「「準備がまだ」で知らせる日（持って行く日）」として曜日のボタン（月〜日。持ち物の曜日と同じ並び・見た目）と［祝日］のボタン（Q29）。
    - その下に通知が届く日（Q30）: 「通知が届くのは 日〜木 の 20:30 です（次の日の分）。」（続く曜日は「〜」でつなぐ。朝の時刻なら「（その日の分）」）。［祝日］がオンなら「祝日の分は、祝日の前の日に届きます。」（朝なら「祝日の当日に届きます。」）。説明「祝日は曜日にかかわらず［祝日］で決まります。」
    - そのリストが「土日祝日はお休みの日とみなす」で、土・日か［祝日］を選んでいるときは「このリストは「土日祝日はお休みの日とみなす」がオンなので、土日・祝日の分は、その日の情報か今回だけの持ち物があるときだけ届きます。」
    - どの日も選んでいなければ「どの日も選んでいないので、このリストの「準備がまだ」は届きません。」
    - さらに下に「お休みの期間（夏休みなど）」（Q34・Q35）: 登録した期間「7/21(水)〜8/31(火)」と［削除］、［期間を足す］。足すときは始まりと終わりの日を選ぶ。削除は確認ダイアログを出す。
  - 「通知の種類」（世帯で共通）: 3つのスイッチと「準備がまだ」の時刻の選択。お休みの日の扱いの説明。

#### テスト
- ドメイン: 設定の既定・古い設定・時刻の形・リストの切り替え・通知する日（既定はすべて・祝日は曜日より優先・選んでいない日は送らない・今回だけの持ち物がある日は送る・リストをオフにすると消える・形の違う値）。準備がまだ（準備OK・前回のまま・お休みの日・今回だけの持ち物がある休み・使う持ち物0件・3つまでとほか）、予告（明日の日付だけ・チェック済みは除く・お休みでも送る）、時刻が合うときだけ・種類のスイッチ・通知しないリスト。
- 中継サーバー: 暗号化（RFC 8291 の例の値・自分で復号して戻る）・VAPID の署名・送る先の確かめ・cron（日本時間の時刻・重複の印・404/410 で購読を消す）・ready/test（トークンの確かめ・本人に送らない・設定でオフなら送らない・1回だけ）・ログに中身を出さない。
- pgTAP: 列の既定・保存で残すキー・時刻の形の誤り・購読の RLS・付け替え・10台まで・endpoint の形・通知する日（`notify_days`）の形の誤りと、キーが無いときに残すこと。
- 画面（通しのテスト）: 共有モードで通知の設定を開き、リストと種類を切り替えて保存される。

### 5.18 時間割と、今日使わない持ち物をたたむ（2026-12-27 追加、Q31〜Q33）

小学校では教科ごとに持っていく曜日が違い、曜日付きの持ち物（5.9）が 10 個以上になる。今の作りでは、(1) 1件ずつ追加シートで曜日を選ぶ手間が大きく、(2) その日に使わない教科もチェック画面に薄く並んで長くなる。この2つを直す。

#### 決めごと
- **2つの別々のスイッチ**にし、**リストごと**に選ぶ。**既定はどちらもオフ**。置き場所はリストの設定（S4）の「曜日の持ち物」の節。小学校で使いはじめるのはまだ先なので、**オフのリストは表示・数え方・操作とも今までとまったく同じ**にする。
  | スイッチ | オンにすると |
  |---|---|
  | 時間割を使う | 持ち物の編集（S3）に［時間割］ボタンが出る |
  | 今日使わない持ち物をたたむ | チェック画面（S2）で、対象日に使わない持ち物を一番下にたたむ |
- オフに戻しても持ち物・曜日は消えない（時間割で入れた物は、ふつうの曜日付きの持ち物として残る）。
- 持ち物の保存形式（リスト・持ち物・バックアップ）は**変えない**。時間割は、曜日付きの持ち物を表の形でまとめて直す画面で、時間割そのものは保存しない。
- スイッチは世帯で共有する（Q33）。押すとすぐ保存する（子どもモードのスイッチと同じ）。

#### 時間割の画面（S11、`#/lists/:id/timetable`）
- 表の行は持ち物、列は**月〜金**。ますを押すと、その曜日に使う・使わないが切り替わる（48pt 以上。`aria-pressed`、読み上げは「国語 月曜日」）。使うますは色と丸印の両方で示す。
- 行に出すのは**曜日付きの持ち物だけ**（教科に限らない。「上履き 月」「体操服 火・木」も同じ表で直せる）。毎日の持ち物・今回だけの持ち物は出さず、毎日の持ち物があれば「毎日の持ち物は、持ち物の編集で直します」と書く。
- 表の下の「教科を足す」に、教科のアイコン（`group: 'subject'`。5.7）を並べ、押すと表に行が増える。同じ名前の持ち物がもうある教科は出さない（`hasItemNamed`）。学年で教科が違うので、初めから全教科は並べない。足した行は名前＝教科名（「国語」）、数量1、アイコン＝その教科。
- **1教科＝持ち物1件**（Q32）。「算数ドリル」のように分けたいときは、持ち物の編集で足せばこの表にも出る。
- ［保存］で**まとめて1回で保存**する（ますを押すたびには保存しない）。変えたまま戻ろうとしたら「保存せずに戻りますか？」と確認する。
- 表は画面を開いたときの持ち物で作り、開いているあいだに相手がほかの持ち物を直しても動かさない。
- 狭い画面（幅 360px 未満）では、表を左右の余白まで広げて名前の列を確保する。
- 土日の曜日が付いた持ち物は、土日の分を残したまま月〜金だけを直す（名前の下に「＋土」と印を出す）。
- **どの曜日も選ばれていない行**: 今の形式では曜日なし＝毎日なので、そのまま保存すると毎日の持ち物になってしまう。足したばかりの行は追加しない（表の下に「「音楽」は、使う曜日を押すと追加されます」と出す）。もとからある持ち物は、保存の前に「「音楽」は使う曜日が無いので、リストから削除します」と確認する。

#### 今日使わない持ち物をたたむ（S2）
- オンのリストでは、対象日に使わない持ち物（5.9。曜日が当たらないもの）を、使う持ち物の下の「明日使わない持ち物 6件」にまとめてたたむ。押すと開き、中の行は今までどおり薄く表示し、タップでチェックもできる。
- たたむかどうかは**曜日だけ**で決め、チェックの有無では変えない（タップした行が動かないように。Q3）。使う日・使わない日で行の位置が変わることになるが、オンにしたリストだけなのでよいとする（5.9 の「行の位置は日によって変わらない」はオフのリストの決まりとして残す）。
- 開いた状態は保存しない。画面を開き直したとき・対象日が変わったときは、たたんだ状態に戻る。0件なら見出しも出さない。
- 進捗・準備OK・通知・リセット・文章で送るは変えない（使わない持ち物はもともと数えていない）。持ち物の編集（S3）では、たたまず全部出す。
- 子どもモード（5.14）では、オンのリストの使わない持ち物は見出しごと出さない（迷わないように）。

#### ドメイン・アプリケーション
- 表の行と保存する変更は `src/domain/checklist/weekdayTable.ts` の純粋な関数で決める（`weekdayTableRows` / `newWeekdayTableRow` / `toggleWeekdayTableDay` / `weekdayTableDraft`。どの行を更新・追加・削除にするかはここ）。
- `Checklist.applyWeekdayTable(changes, now)`: `changes = { updates: [{ itemId, workweek }], additions: [{ id, name, icon, weekdays }], removals: [itemId] }` をまとめて反映する。`updates` は月〜金だけを渡し、土日は保存するときの曜日を残す。使う曜日が無くなる `updates` / `additions` は `ValidationError`（毎日になるのを防ぐ）。表を開いているあいだに相手が消した持ち物の `updates` / `removals` は無視する。
- `mergeWorkweek(current, workweek)`: 今の曜日の土日を残して、月〜金を置き換えた曜日を返す純粋な関数。
- `Checklist.itemsNeededOn(day)` / `itemsNotNeededOn(day)`: `itemsShownOn(day)` を使う・使わないに分ける（並び順のまま）。
- `ChecklistService.saveWeekdayTable(id, draft)`: 1回の取得・保存。画面は**開いたときから変えた行だけ**を渡す（相手がほかの行を直していても戻さない）。
- `AdviceSettings.usesTimetable(checklistId)` / `foldsUnused(checklistId)`: オンにしたリストの ID を持つ（`timetableChecklistIds` / `foldUnusedChecklistIds`。50件まで。通知するリストと同じ持ち方）。リストの複製には引き継がない（既定のオフ）。

#### 保存
- ローカルモード: `advice-settings:v1` を schemaVersion 9 → 10（2つとも `[]` を足す）。
- 共有モード: `household_advice_settings` に `timetable_checklist_ids uuid[]`・`fold_unused_checklist_ids uuid[]`（どちらも既定 `'{}'`、50件まで。`20261227002600_timetable_and_fold.sql`、pgTAP は `25_timetable_and_fold.test.sql`）を足し、`save_advice_settings` を作り直す。古いアプリがキーを送らなければ保存済みの値を残す（`kids_mode` と同じ）。適用前のサーバーでも読み込みはできるが、スイッチを入れても保存されないので、**マイグレーションの適用が先、アプリの公開が後**。
- 中継サーバーは変えない。

#### テスト
- ドメイン: `applyWeekdayTable`（更新・追加・削除をまとめて、空の曜日は `ValidationError`、消えた持ち物は無視、変わらなければ自身を返す、チェックの状態は残る）、`mergeWorkweek`（土日を残す・全部外す・7曜日になったら毎日）、使う・使わないの分け方、設定の既定・古い設定。
- 保存: v9 → v10、行の往復。pgTAP: 列の既定・50件まで・キーが無いときに残る・ほかの世帯から見えない。
- 通しのテスト（`e2e/local/timetable.spec.ts`）: 両方オフなら［時間割］も見出しも出ない／オンにして時間割で教科を足し、チェック画面に対象日の教科だけが並び、たたんだ持ち物を開ける／変えたまま戻る・使う曜日の無くなった持ち物の確認。

### 5.19 したくタイマー（2026-12-27 追加、Q36）

子どもモードで、電車が駅に着くまでに準備OKを目指す遊び。時計が読めなくても、残りの時間が電車の位置で分かる。

#### 決めごと
- **子どもモードの中だけ**に置く。子どもモードを使わない人・大人の表示は変わらない（子どもモード自体が世帯の設定でオン・オフできるので、タイマーだけのスイッチは作らない）。タイマーを始めなければ、子どもモードの表示も左上のボタンのほかは変わらない。
- 始め方: 左上（戻るボタンの無い場所）の［タイマー］→ シートで「5ふん」「10ぷん」「15ふん」の大きなボタンから選ぶとすぐ始まる。前に選んだ時間には「まえと おなじ」と印を付ける。準備OKのとき・対象日に使う持ち物が無いときは［タイマー］を出さない。
- 動いているあいだ、**画面の下の帯**に線路（バスは道路）と駅を出し、車両が左から右の駅へ少しずつ進む。持ち物の行は動かさない。車両は**対象日のスタンプと同じ車両**（5.15）。
  - 進み具合は、始めた時刻と選んだ時間から計算する（画面を閉じても・再読み込みしても続く）。1秒ごとに描き直す。「視差効果を減らす」設定でも位置は進める（時計の針と同じで、飾りの動きではないため）。
  - 文は「あと 7ふん」（残り1分からは「あと すこし」）。
- 着くまでに準備OKになったら「まにあったね！」。着いても準備OKでなければ「えきに ついたよ。あと すこし がんばろう」（バスは「バスていに ついたよ。…」）と出すだけで、**責める文・失敗の音は出さない**。着いたあとで準備OKになったら「じゅんび できたね！」。準備OKの音・スタンプ・シートは今までと同じ（タイマーの結果で変えない）。
- 音は、始めたときと駅に着いたときに、その車両の汽笛（`hornOf`）。効果音がオフなら鳴らさない。
- 帯の右の［やめる］（準備OKのあとは［とじる］）で消える。着いてから1時間たったものは自動で消える。ほかのリストを開いているときは出さない。

#### ドメイン（`src/domain/timer/PrepTimer.ts`）
- `PrepTimer`（値オブジェクト）: `checklistId`・`startedAt`・`minutes`（5・10・15）。`start(checklistId, minutes, now)`・`endsAt`・`progress(now)`（0〜1）・`remainingMinutes(now)`（切り上げ）・`state(now, readyAt)`（`running` / `arrived` / `inTime` / `done`）・`isExpired(now)`（着いて1時間、または端末の時計が始めた時刻より前）。
- `Checklist.readyAt(day)`: 対象日に準備OKになった時刻（使う持ち物のチェック・スキップのうちいちばん新しい時刻。準備OKでなければ null）。間に合ったかはこれで決めるので、結果は保存しない。

#### 保存
- 端末ごと（世帯で共有しない）。`PrepTimerStore`（localStorage `mochimono-check:prep-timer`。動いているタイマーと、前に選んだ時間）。壊れていれば無しとして扱う。

#### テスト
- ドメイン: 進み具合・残りの分・状態・自動で消える時刻、`readyAt`（使わない持ち物のチェックは数えない・スキップも数える）。
- 保存: 往復・壊れた値。
- 通しのテスト: 子どもモードで 5ふん を始める → 帯が出る → 準備OKで「まにあったね！」／時間を過ぎると「えきに ついたよ」／大人の表示には出ない。

### 5.20 電車図鑑（2026-12-27 追加、Q37）

スタンプ（5.15）でもらった車両を集めて眺める。同じ車両を何回ももらうとメダルが育つので、そろったあとも続けて楽しめる。

#### 決めごと
- 場所: スタンプ帳のシートの［でんしゃずかん］。入口は増やさない（子どもモードでも準備OKのシートから開ける）。
- 33種類（5.15 と同じ車両）を、新幹線 → 特急など → 通勤電車 → バスの順に並べる。まだの車両は影と「？」だけで、名前は出さない。
- **同じ車両を1回で どう・3回で ぎん・5回で きん**（回数は全部で数える）。平日だけ押しても、2か月ほどで全種類、7か月半ほどで全部が きん になる。
- もらった車両をタップすると、上に大きな絵・名前・読みがなと「3かい もらったよ。あと 2かいで きん」を出す。最初は、いちばん新しいスタンプの車両を選んでおく。上の絵はスクロールしても見えたままにする。
- **図鑑は保存しない**。スタンプの日付から毎回数える（これまでにもらったスタンプも入る。DB・保存形式の変更は無い）。

#### ドメイン（`src/domain/stamps/VehicleCollection.ts`）
- `collectVehicles(book, rotations, vehicleIds)`: 車両ごとの回数・今のメダル（`bronze` / `silver` / `gold`。まだなら null）・次のメダルまであと何回か（金なら null）。必要な回数は `MEDAL_COUNTS`。

#### テスト
- ドメイン: 0〜6回のメダルと残り・並びが変わる前と後のスタンプを合わせて数える。
- 設定: 33種類・画像・読みがな・パレードは13種類だけ・平日だけでも全種類そろう。
- 通しのテスト: 図鑑を開く → 種類の数・まだの車両・選んだ車両の回数とメダル。

### 5.21 バックアップに全部入れる（2026-12-27 追加、Q38）
Supabase の無料プランには自動のバックアップが無い（日次のバックアップは Pro 以上。自分で定期的に書き出すことがすすめられている）ので、書き出したファイルだけで元に戻せるようにする。

#### 入れるもの・入れないもの
| 入れる | 入れない（理由） |
|---|---|
| リスト（今までどおり） | 生成したアドバイス（その日だけのもの。作り直せる） |
| 登録した資料（項目も） | PDF・写真の本体（もともと保存していない） |
| 設定（`AdviceSettings` の全部: アドバイス・自分向けの語・お誕生日・子どもモード・時間割・たたむ・通知するリストなど） | 端末ごとの設定（効果音・視差効果・通知をこの端末で受け取るか など） |
| スタンプ | 世帯のメンバー・招待・ログイン |

#### ファイルの形
リストの部分は今までと同じ（根の `schemaVersion` はリストの形式の版。7 のまま）。次の3つのキーを足し、それぞれが自分の `schemaVersion` を持つ。中身は localStorage の各キーと同じ形。

```json
{
  "schemaVersion": 7,
  "exportedAt": "2026-12-27T12:00:00.000Z",
  "checklists": [],
  "info": { "schemaVersion": 1, "sources": [] },
  "adviceSettings": { "schemaVersion": 11 },
  "stamps": { "schemaVersion": 1, "stamps": [] }
}
```

- キーが無い（前のアプリで書き出したファイル）なら、その部分は**復元で変えない**。キーがあって不正なら全体を拒否する。
- 前のアプリでこのファイルを読むと、足したキーは無視されてリストだけが戻る。
- 1件でも不正なら全体を拒否し、何も変更しない（今までどおり）。資料の ID・項目の ID の重なりも不正とする。

#### 復元のしかた
- リスト・資料・設定は**全部置き換え**。スタンプは**消さずに足す**（今ある日はそのまま、無い日だけ足す。`StampBook.merge`）。「一度押したスタンプは消さない」（5.15）を守り、古いバックアップを戻してもその後のスタンプが消えないようにするため。
- 期間の終わりが13か月より前の資料は、復元しても残らない（保存のたびに消す決まりと同じ。design-advice.md 2.2）。
- 書き出し・復元は、実行中のリストと設定の変更が終わってから行う（スイッチを押した直後に書き出しても、変えたあとの設定が入る。保存の途中の設定で、復元した設定を上書きしない）。
- 途中で失敗したら、何も変わっていない状態にする。
  - ローカルモード（`RepositoryBackupStore`）: 資料 → 設定 → リスト → スタンプの順に書き、失敗したら書いた分を逆の順に元へ戻す。スタンプは最後なので戻す必要がない。
  - 共有モード（`SupabaseBackupStore`）: RPC `restore_backup(p_backup jsonb)` の1トランザクション。

#### RPC `restore_backup`（`20261227002800_restore_backup.sql`、pgTAP 27）
- 引数: `{ checklists: [...], info_sources?: [{ source, entries }], settings?: {...}, stamps?: [{ day, stamped_at }] }`。無いキーの分は変えない。
- 中で `replace_all_checklists` / `save_info_source` / `save_advice_settings` を呼ぶ（検証を二重に書かない）。資料は世帯の分を全部消してから入れる。
- 資料の登録した人・直した人は、世帯のメンバーならファイルのとおりに戻す。いなければ null（リストの「誰が」と同じ）。
- スタンプの日付は 2000-01-01〜サーバーの今日の7日後。`add_stamp` の「前後7日」は普段の操作だけの決まりで、復元では昔の日も受け付ける。
- 資料・項目の ID が他の世帯のものと重なったら `23505`（「別の世帯で使われているため復元できませんでした」）。資料は500件、スタンプは10000こまで。
- **この機能に対応したアプリを公開する前に適用する**。適用前は、共有モードの復元だけができない（書き出し・ほかの機能は使える）。

#### 画面（S5）
- 書き出す: 「リスト・登録した資料・設定・スタンプを1つのファイルに保存します。」。資料の中身も入るので「おたよりの内容も入るので、ファイルを送る相手に気をつけてください」と添える。
- 復元: ファイルを選んだときに中身を確かめ、読めないファイルはダイアログを出さずにエラーを出す。確認ダイアログには、入っているもの（「リスト2件・資料3件・設定・スタンプ12こ」）と、置き換わるもの・足すものを書く。リストだけのファイルなら「資料・設定・スタンプは今のままです」。
- 復元後は一覧で「バックアップから復元しました（リスト2件・資料3件・設定・スタンプ12こ）」と知らせる。

#### テスト
- 形式: 往復・前のファイル（キー無し）・どの部分でも1件の不正で全体を拒否・ID の重なり。
- ローカルの保存: 途中で書けなくなったら全部元に戻る・スタンプは足すだけ。
- 共有: 送る内容・通知・エラーの変換（偽の API）。pgTAP: 全部の部分・キー無し・途中の失敗で何も変わらない・他の世帯・権限。
- 通しのテスト: 書き出したファイルを、別の状態の端末で復元して全部戻る。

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

- **リセット**: リセットボタンで `lastResetAt = max(now, 全持ち物の checkedAt の最大値)` を入れるだけ。それ以前の `checkedAt` は全部無効になる。
  - 通常は `lastResetAt = now`。ただし `checkedAt` が `now` より未来の持ち物（第2段階でパートナー端末の時計が進んでいた、時計を戻す前にチェックした、下の「＋1ミリ秒」で繰り上げたチェックなど）があると、`lastResetAt = now` ではその持ち物がチェック済みのまま残る。押した時点のチェックは必ず全部外れるよう、最大の `checkedAt` まで繰り上げる（同時刻は無効なので、それと同じ値で足りる）。リストの `updatedAt` は `now` のまま。
- **日付による自動リセットはしない**（Q1 回答）。利用者は最終チェック日時（4.3）を見て、必要ならリセットボタンを押す。
- リセットでは、日付が過ぎた今回だけの持ち物（5.10）も削除する。リセットは `lastResetAt` を更新するだけ、の例外はこれだけ（消す持ち物は日付が過ぎたものに限られ、ほかの持ち物は書き換えない）。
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
- `checkedAt > now` の持ち物（相手の時計が進んでいた・時計を戻した後）があっても reset で全件未チェックになり、`lastResetAt` はその最大の `checkedAt`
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

第2段階の実装の順番は 9.16。

### 7.1 通しのテスト（Playwright。2026-12-12 追加）

単体テスト（Vitest）では見つけにくい、画面をまたぐ不具合（準備OKの「アドバイス」が1回のタップで開かない・共有モードで真っ暗になる、など）を防ぐため、主な流れを実際のブラウザで通して確かめる。

- 実行: `npm run e2e`（`playwright.config.ts`）。開発サーバーを2つ立ち上げる。ローカルモードと、Supabase の代わりに偽物を使う共有モード（`VITE_FAKE_SHARED=1`、9.14）。ブラウザは Chromium で、画面は iPhone の大きさ・日本時間。
- 置き場所: `e2e/local/*.spec.ts`（ローカルモード）・`e2e/shared/*.spec.ts`（共有モード）。共通の準備は `e2e/support.ts`。
- 時刻は 2026-12-10(木) 20:00（日本時間）に固定する（対象日は明日 12/11(金)）。
- 外部のサービスには接続しない。Open-Meteo は決まった予報、holidays-jp は空の一覧を返し、ほかの外部への通信は止める。
- 確かめる流れ:
  - ローカル: 作成→追加→全部チェックで準備OK・シートが開く・閉じて「アドバイス」で開き直す。再読み込みしてもチェックが残る・一覧のカードに残りの持ち物。リセット→元に戻す（5.12）。
  - 共有: ログイン→招待コードで参加→相手のチェックが届く→自分のタップで準備OK。
- CI（`.github/workflows/ci.yml`）でプルリクエストごとに動かし、失敗したら `test-results/`（スクリーンショット）を残す。
- 通しのテストは主な流れだけにする。細かいルールは単体テストで確かめる。

---

## 8. 設計上の判断と、迷った点・確認したい点

### 8.1 設計上の判断

| 判断 | 理由 | 代替案 |
|---|---|---|
| 日付による自動リセットを廃止し、最終チェック日時を表示して手動リセット | Q1 回答。前夜に準備しても0時で消えない。利用者が状況を見て判断できる | リストごとに毎日／手動を選ぶ（当初要件） |
| チェック状態を `checkedAt` と `lastResetAt` から導出する | 共有時に競合しにくい・最終チェック日時が自然に得られる・自動リセットを後から足せる（6.2） | `checked: boolean` を保存し、リセットで全件書き換える |
| チェック時刻は `max(now, lastResetAt + 1ミリ秒)` | 端末間・端末の時計のずれで `now <= lastResetAt` になっても、タップしたらチェックが付くようにする（6.1） | `checkedAt = now` のまま（時計がずれるとタップしても何も起きない） |
| リセット時刻は `max(now, 全持ち物の checkedAt)` | 相手の端末の時計が進んでいた・時計を戻す前のチェックが `now` より未来でも、リセットボタンで必ず全部外れるようにする（6.1） | `lastResetAt = now` のまま（未来のチェックがリセット後も残る） |
| リスト・持ち物の書き込みは RPC だけ。書き込み RPC は `SECURITY DEFINER` で世帯を関数内で確かめる | 直接の INSERT / UPDATE や RPC で、同じ世帯の別のメンバーを `checked_by` / `last_reset_by` に入れられた（レビュー指摘）。直接の書き込みを禁止すると INVOKER の RPC も書けなくなるため DEFINER にした（9.4） | INVOKER のまま、トリガーで「誰が」を確かめる |
| `checked_by` / `last_reset_by` は時刻が変わったときだけ、本人の ID なら受け付ける。変わらなければ保存済みの値を残す | 他人になりすました記録を残せないようにする。相手のチェックが付いた行の名前変更などで相手の記録を消さない（9.4） | 送られた値を世帯のメンバーなら何でも受け付ける（当初） |
| 空白だけの名前を DB の CHECK 制約でも拒否 | ドメインが拒否する値が DB に入ると、そのリストがどの端末でも読めなくなる（9.3） | クライアントで読むときに直す |
| Realtime の DELETE 通知が RLS で絞られないことは受け入れる | 届くのは UUID と時刻だけ。新規登録を止めればログインできるのは夫婦だけ（9.5、supabase-setup.md） | DELETE を購読しない（相手の削除が届かない）、replica identity を変える（効果がない） |
| 2人が初めてログインしたら Supabase で新規登録を止める | 公開の anon key があれば誰でもアカウントを作り、コードのメールを送らせられる（特に自分の Gmail を SMTP にしている場合、迷惑メールの踏み台・Gmail の停止の恐れ）。止めた後に未登録のアドレスでコードを送ると「このメールアドレスは登録されていません」と出す | CAPTCHA（任意で併用できる）、招待制のサインアップを自作 |
| 「共有に移す」の記録はアカウントごと | 同じ端末で別のアカウントが世帯を作ったときにも案内を出す（9.9・9.11） | 端末で1つ（当初） |
| `join_household` の試行回数の確認はユーザーごとのアドバイザリーロックで直列化 | 同時に呼ぶと「数える→記録する」の間をすり抜けられた（9.4） | 試行の表に一意制約を付ける |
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
| 定期実行が60日で止められないよう、ワークフロー自身が enable の API を呼ぶ | 利用者は普段リポジトリを触らず、アプリを使ってもリポジトリの「動き」にならないため。空のコミットを定期的に積む方法より履歴が汚れず、公開（deploy.yml）も走らない | 止まる前のメールで手動で再開、定期的な空コミット |
| 一時停止の防止は GitHub Actions の定期実行で `keepalive()` を呼ぶ | 無料プランは1週間通信がないと Paused になり、長期休みのあとにアプリが使えなくなるため。費用がかからず、利用者の操作も要らない。中身を返さない専用の関数にし、anon に許すのはこの関数の実行だけにする（9.15） | 有料プラン（月25ドル）、気づいたら管理画面で Restore |
| 第2段階のログインはメールの6桁コード、招待は招待コード入力 | Q15。iPhone ではメール内のリンクが Safari 本体で開き、ホーム画面版にログイン状態が渡らないため。コード入力ならアプリ内で完結する（5.6） | マジックリンク、Apple でサインイン |
| 複製は ID 採番を外から渡す `Checklist.duplicate` で、チェックはすべて外した新しいリストを作る（2026-11-29 実装） | Q11。データ形式・DB の変更なしで追加できる。共有モードは新しいリストとして既存の upsert で保存できる（5.5） | テンプレートを別エンティティとして持つ、チェック状態もコピーする |
| 複製の既定の名前は「〇〇のコピー」で、30文字を超えるなら元の名前を切り詰める | そのまま「複製する」を押しても検証で失敗しないようにする。文字数はリスト名の検証と同じくコードポイントで数える（5.5） | 末尾に「(2)」などの番号、空欄にして入力させる |
| 複製後は新しいリストの S2 へ進み、確認ダイアログは出さない | すぐ使えるのはチェック画面。元のリストは変わらず、不要なら新しいリストを消せばよい（5.5） | S1 に戻る、S3 へ進む、確認ダイアログ |
| 効果音（チェックで「ポン」、準備OKで「ピロリン」）を表示が変わったときに鳴らす。外す・リセット・相手の変更では鳴らさない（2026-11-29。2026-12-04 に「保存の成功後」から変更） | 目を離していてもチェックが付いたと分かる。楽観的更新（Q16）で表示はすぐ変わるので、音も表示に合わせる。保存に失敗したら表示が戻りエラーが出るので誤解は残らない。相手の変更で鳴ると、いつ鳴るか分からず驚かせる（4.6） | 保存の成功後に鳴らす（応答を待つぶん遅れる）、外したときも別の音、相手の変更でも鳴らす |
| 効果音は Web Audio API で鳴らす。ポンは合成、ピロリンは利用者の用意した mp3（2026-11-29 変更。当初はどちらも合成） | ポンはファイルの読み込みが要らず音量・長さをコードで調整できる。ピロリンは利用者が気に入った音を使いたいという要望。ファイルも同じ AudioContext で鳴らせば iOS の prime・ambient の扱いが変わらない（4.6） | mp3 を `<audio>` で鳴らす（iOS で同時再生・音量の扱いが別になり、ambient に従わないことがある）、両方とも合成のまま |
| ピロリンの mp3 はチェック画面を開いたときに fetch し（効果音が ON のときだけ）、最初の `prime()` で decode して覚える。鳴らす時点で読み込み中なら最大 0.5秒待ち、間に合わない・失敗したときは合成音で代用。音量は固定の `READY_SAMPLE_GAIN = 0.18` | 最初のタップで読み始めると、開いて最初のタップで準備OKになったとき必ず合成音になっていた（2026-12-06 変更）。ON のときだけ読むので OFF の人には通信が発生しない。待つのは最大 0.5秒にして、鳴るのが遅れすぎないようにする。0.18 はピークをポン（約0.16）にそろえ、平均の大きさも合成のピロリンとほぼ同じになる値（4.6） | 最初の `prime()` で読み始め、待たずに合成音（2026-12-06 まで）、読み込み完了まで無制限に待つ、ファイルを正規化し直す |
| mp3 を Service Worker のプリキャッシュに含める（`globPatterns` に `mp3`） | 約22KB と小さく、オフラインでも同じ音で鳴らせる（4.6・4.5） | キャッシュしない（オフラインでは合成音） |
| 効果音の判定 `checkFeedback` は `ui/format` の純粋な関数、プレーヤーと設定はインターフェース（application）＋インフラの実装 | 業務ルールはドメインの問い合わせに任せ、表示専用の判断は UI 側に置く方針。ブラウザ依存（AudioContext・localStorage）はインフラに閉じ込め、テストでは偽物を使う（4.6） | アプリケーション層の `ChecklistService` が音の種類を返す、UI で直接 AudioContext を使う |
| 効果音の ON/OFF は端末ごと（localStorage）・既定 ON | 音を鳴らしたいかは人・場面ごとに違い、夫婦で揃える必要がない。共有モードでも DB を変えずに済む（4.6） | 世帯で共有する設定、既定 OFF |
| iOS では `navigator.audioSession.type = 'ambient'`、タップの処理で保存の前に `prime()` | iOS は AudioContext をユーザー操作の中でしか開始できない。ambient にすると音楽を止めず、消音スイッチにも従う（4.6） | 保存の後で AudioContext を作る（iOS で鳴らない）、`playback`（消音中も鳴る） |
| 共有モードは環境変数（`VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY`）があるときだけ（9.10） | テスト・開発・未設定のビルドは第1段階のまま動く。第2段階を少しずつ main に入れられる | 設定画面で切り替える、ブランチを分ける |
| 保存は前回読んだ内容との差分を RPC `save_checklist` で1トランザクション（9.4, 9.9） | 行単位の後勝ちを守る（相手が同時にチェックした別の持ち物を古い値で上書きしない）。リスト行と持ち物が中途半端に保存されない | 集約全体を毎回 upsert（相手の変更を消す）、行ごとに別々の API 呼び出し |
| 相手が削除したリストへの保存はエラー（復活させない）、削除した持ち物へのチェックは復活を許す | リストが持ち物1つだけで復活するのは不自然。持ち物は最後の操作が勝つ（後勝ち）で十分 | どちらも復活／どちらもエラー |
| （当初・変更済み）データの書き込み RPC は `SECURITY INVOKER`、世帯管理だけ `SECURITY DEFINER` | RLS を常に効かせ、手書きの権限チェックを最小にする。→ 直接の INSERT / UPDATE を禁止するため、書き込み RPC も DEFINER に変更（下の「書き込みは RPC だけ」の行） | 全部 DEFINER で関数内で権限チェック |
| `items` にも `household_id`、整合は複合外部キーで保証 | RLS と Realtime のフィルタを結合なしで書ける | RLS で checklists と結合 |
| `checked_by` / `last_reset_by` は `household_members.id` への複合外部キー（消えたら null） | 他の世帯のメンバーを指せない。メンバーを消しても記録は「不明」として残る | `auth.users.id` を直接持つ |
| Realtime は「どのリストが変わったか」だけ使って取り直す | payload の形式差や RLS 下の DELETE の制約に左右されない。UI の作り（通知→再取得）を変えない | payload を直接キャッシュに反映 |
| 復帰・再接続・オンライン復帰で全部取り直す | iPhone はバックグラウンドで WebSocket が止まり、その間の通知が失われる | 取り直さない（相手の変更が見えないまま） |
| 楽観的更新をする（2026-12-04 変更。当初はしない） | 実機で遅く感じることがあった（Q16）。タップ直後に表示を変え、失敗したら元に戻してエラーを出せば、表示と保存内容のずれは一瞬で済む | サーバーの応答を待ってから表示を変える |
| オフライン時は直前に読み込んだ内容を表示し、変更はエラー | 5.3 の「読み取りのみ続けてよい」を、リポジトリのキャッシュで UI を変えずに実現 | エラー画面にする |
| 招待コードは31種の英数字6文字・最新1つだけ有効・失敗は1時間10回まで | 口頭や LINE で伝えやすく、読み間違えやすい文字（0/O, 1/I/L）がない。総当たりを防ぐ | 長いランダム文字列、リンク |
| 「共有に移す」は追加（同じ ID は飛ばす）で、ローカルは消さない | 何度押しても安全。Safari 本体とホーム画面版の両方から移せる。失敗しても元データが残る | 全置き換え、移したらローカルを消す |
| 自分ひとり・リスト0件の世帯からは招待で移れる | 間違えて「新しく世帯を作る」を押した人を救う。データを失う心配がない場合に限る | 退出機能を作る、移れない |
| 世帯から抜ける・ほかのメンバーを外すを設定画面に置く（2026-12-04、Q17）。最後の1人は抜けられない | 夫婦2人でも、間違えて参加した・端末を替えたなどで困る場面がある。最後の1人が抜けると世帯とデータが宙に浮くので、残す | 画面を作らず Supabase で行を消す、最後の1人が抜けたら世帯ごと消す |
| ほかのメンバーを外せるのは世帯の代表だけ。代表は世帯を作った人で、その人が抜けたら、いちばん先に入った人（2026-12-04、Q18） | 招待した側（作った人）が世帯を管理するほうが分かりやすく、参加した人に作った人を外されない。代表を列に持たずその時のメンバーから決めるので、代表が抜けても外せる人がいなくならない | だれでも外せる（当初の案）、作った人だけで代わりを決めない、代表を選び直す画面を作る |
| ログアウトはこの端末だけ | 1台でログアウトしても他の端末（相手ではなく自分の別端末）は使い続けられる | 全端末からログアウト |
| 持ち物のアイコンは ID の文字列（`Item.icon`）で持ち、画像と一覧は UI 層（`src/ui/item-icons/`）に置く。ドメインは形式だけ検証する（2026-11-29） | 画像・名前は表示の都合で、業務ルールではない。一覧にあるかまで検証すると、新しい版で足したアイコンが古い版で「壊れたデータ」になり読み飛ばされる（5.7） | 画像そのもの（data URL）を保存する、ドメインで一覧を持つ |
| アイコンはいらすとやの固定の画像から選ぶ。写真の撮影・自由な画像は使わない | 子どもに分かりやすい絵柄がそろう。データが小さく、Supabase に画像を置かずに済む（Storage・容量・RLS が不要）（5.7） | カメラで撮った写真、絵文字 |
| `save_checklist` は持ち物の JSON に `icon` キーが無ければ保存済みのアイコンを残す | 公開後しばらくは相手の iPhone が古いアプリのまま動き、`icon` を送らない。キーの有無で区別すれば、古いアプリのチェックで新しいアプリが付けたアイコンが消えない（5.7） | 無ければ `null`（古いアプリが触るたびにアイコンが消える）、別の RPC に分ける |
| アイコン選択はシートを重ねず、同じシートの中身を切り替える | `<dialog>` を重ねるとフォーカス・スクロールの扱いが複雑になり、iPhone の画面では狭い。名前・数量の入力も保たれる（5.7） | 別のシート・全画面のページ |
| 追加のとき、名前が一覧のラベルか別名を含んだら（部分一致・表記ゆれを吸収）アイコンを自動で選ぶ | 「長袖Tシャツ」「くつした」「ソックス」でもアイコンが付き、手間が減る。違うアイコンが付いたら利用者が選び直す（2026-12-03 に完全一致から部分一致、2026-12-04 に表記ゆれ・別名・後ろの語の優先を追加）。自分で選んだ後は変えない（5.7） | 完全一致だけ、形態素解析（辞書が重い）、自動では選ばない |
| アイコンはダークモードでも明るいタイルの上に表示する | 透過 PNG の黒い線が暗い背景で見えなくなるため（5.7） | ダーク用の画像を別に用意する |
| anon key は GitHub の Variables（Secrets ではない） | 公開してよい鍵で、どのみちビルドした JS に入る。守りは RLS | Secrets（意味がなく、ログで値が見えないだけ） |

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

- **Q16. チェックの反応の速さ** → 実機で**遅く感じる時がある**ため、**楽観的更新を入れる**（2026-12-04）。タップ直後に表示を変えて効果音を鳴らし、保存に失敗したら元に戻してエラーを出す。あわせて、Realtime がつながっていて変更の通知が来ていないリストは保存前の取得（往復1回）を省く（9.9・9.13）。
- **Q17. 世帯からの退出・メンバーの削除** → **追加する**（2026-12-04）。アプリの設定（S5）の「世帯」に、ほかのメンバーの「外す」と「世帯から抜ける」（どちらも確認ダイアログ）。最後の1人は抜けられない。外された・抜けた人は世帯の準備（H1）に戻り、知らせを出す。その人の記録（チェックした人など）は名前が出なくなる（9.4・9.12）。
- **Q18. メンバーを外せる人** → **世帯を作った人だけ**にする（2026-12-04）。作った人が抜けたら、残っている中でいちばん先に入った人が代わる（この人たちを「代表」と呼ぶ）。設定の「世帯」で代表に「代表」の印を付け、代表でない人には「外す」を出さず「メンバーを外せるのは、世帯の代表（世帯を作った人）の「○○」だけです。」と出す（9.4・9.12）。
- **Q19. 曜日ごとの持ち物** → **追加する**（2026-12-05）。持ち物ごとに「毎日」か「曜日（複数可）」。対象日はアドバイスと同じく12時で今日／明日を切り替え、お休みの日は飛ばさない。対象日に使わない持ち物は隠さず薄く表示し、曜日の印を付けて、進捗・準備OKの数から外す（5.9）。
- **Q20. 今回だけの持ち物** → **追加する**（2026-12-05）。使う日に［日付］（1日だけ）を足す。日付の既定は対象日。チェック画面ではその日（対象日）だけ表示し、ほかの日は隠す（薄く出さない）。持ち物の編集では日付の印を付けて全部出す。日付が過ぎたら表示せず、次のリセットで削除する（自動では消さない）。アドバイスのシートの「明日の情報」から「持ち物に追加」で、内容と日付を入れた追加シートを開き、直してから保存する（5.10）。
- **Q21. アドバイスから足した持ち物がすぐ出ない** → **日付は持って行く日のまま、いつ出るかを知らせる。資料の中身から前もって足せるようにする**（2026-12-06）。お休み明けのアドバイス（日曜の朝なら月曜の分）から足した持ち物は、チェック画面の対象日がその日になる日曜の12時まで出ない。追加シートの日付の説明を「前の日の12時からチェック画面に出ます」とし、追加してまだ出ないときはチェック画面に「今日 12時からこの画面に出ます」と知らせる。前の晩に知っても間に合わない物（買う物・書く物）のために、資料の中身（S10）の日付のある項目からも「持ち物に追加」できるようにする（5.10）。
- **Q22. 一覧のリストの並べ替え** → **追加する**（2026-12-06）。並び順は夫婦で共有する（リストに並び順を持たせ、共有モードは Supabase に保存）。一覧画面の左上の「並べ替え」で並べ替えモードにし、カードの↑↓で動かす（アプリ設定には置かない。右上の⚙の左は幅が足りないので左上にした）。新しいリストは末尾（5.11）。
- **Q23. リセットの「元に戻す」** → **追加する**（2026-12-12。Claude からの提案に「改善をお願いします」と回答）。確認ダイアログは残し、リセットの直後に下の固定バーの上へ［元に戻す］を 15 秒出す。持ち物をタップしたら消す。共有モードでは、相手の「誰が」は戻せず記録なしになる（5.12）。
- **Q24. 1回だけスキップ** → **追加する**（2026-12-13）。持ち物の行の長押しで［今回はスキップ］。準備OKの数から外し、次のリセットで外れる。初回だけ（この端末で一度使うまで）一覧の下に案内を出す（5.13）。
- **Q25. 子どもモード** → **追加する**（2026-12-13）。使うかどうかは世帯で共有（アプリ設定でオン・オフ）。入るのは［子どもモード］を押した端末だけ。戻るのは［おとな］の2秒長押し。読み上げは子どもモードのときだけ（5.14）。→ その後、**持ち物の名前の読み上げは不要と判断して削除**（2026-12-12。タップの効果音は大人の表示と同じ）。
- **Q26. スタンプ帳** → **追加する**（2026-12-13）。世帯で1日1個（どれかのリストが準備OKになった日。対象日の分）。夫婦で共有する。絵柄はその日の車両、10個ごとにお祝い（車両がスタンプで増えていく方式はやめ、パレードは全部の車両を走らせたまま）。台紙は準備OKのシートと一覧から開く（5.15）。
- **Q27. 前回の準備のままの「準備OK」**（2026-12-12。Claude からの提案 A-1 に「お願いします」と回答）→ 前の晩に準備したリストが、次の日の夕方も大きな「準備OK」と［アドバイス］のまま出ていた（［アドバイス］を押すと、まだ準備していない次の対象日のアドバイスを作ってしまう）。いちばん新しいチェック・スキップが対象日の区切り（前の日の12時）より前で準備OKなら、「準備OK」の代わりに「前回の準備のままです」と［リセットして準備を始める］を出し、アドバイスは出さない。一覧のカードは「前回のまま」。自動ではチェックを外さない。確認ダイアログは今までどおり出す（Q6。リセットのあとは「元に戻す」も出る）（5.16）。
- **Q28. 通知（プッシュ通知）**（2026-12-12。Claude からの提案 A-4 に回答）→ **作るなら3種類**（準備がまだ・今回だけの持ち物の予告・相手が準備OKにした）。通知を許可していてもアプリの中でオン・オフできるようにする。普段使わないリストがあるので**通知するリストは既定でオフ**。**設定は世帯で共通**。予告は Claude のおすすめどおり前の日の12時。「〇日まで通知を止める」は作らない。明日が休日・祝日のときは、アドバイスと同じお休みの日の決め方で「準備がまだ」を送らない（今回だけの持ち物がある日は送る。予告はお休みでも送る）（5.17）。
- **Q29. リストごとの通知する日**（2026-12-13。平日用と土日用でリストを分けて使っているとの話から）→ **追加する**。通知するリストごとに、「準備がまだ」を送る準備する日の曜日と「祝日」を選べるようにする（既定はすべて。Claude のおすすめどおり）。土日用のリストは、平日の分が届いたり、「土日祝日はお休みの日とみなす」で土日の分が届かなかったりしていた。祝日は曜日より優先する。予告・相手が準備OKにしたは対象外（5.17）。
- **Q30. 通知が届く日の表示**（2026-12-13。平日用を月〜金にしたら日曜の夜に届いたとの話から）→ **表示する**。ボタンの曜日は準備する日（持って行く日）で、20:30 の通知は前の日に届く。「を送る日」という見出しが届く日と読めたので、見出しを「「準備がまだ」で知らせる日（持って行く日）」にし、選んだ日と時刻から計算した通知が届く日をボタンの下に出す。意味（準備する日で決める）は変えない（5.17）。
- **Q31. 時間割の形**（2026-12-27。5.18）→ **教科×曜日の表**。何時間目かは持たない（持ち物の準備には要らず、保存形式も変えずに済む）。
- **Q32. 教科の持ち物の単位**（2026-12-27。5.18）→ **1教科＝持ち物1件**（「国語」）。分けたい物は持ち物の編集で足す。
- **Q33. 時間割・たたむのスイッチの共有**（2026-12-27。5.18）→ **世帯で共有する**（Supabase のマイグレーションを公開の前に適用する）。小学校で使うのはまだ先なので、リストごとにオン・オフでき、既定はオフにする。
- **Q34. 長期休みに止めるもの**（2026-12-27。5.17。Q28 で作らないとした「〇日まで止める」の見直し）→ **「準備がまだ」の通知だけ**。アドバイス・スタンプは普段どおり。今回だけの持ち物がある日は通知する。
- **Q35. お休みの期間の単位**（2026-12-27。5.17）→ **リストごと**（小学校は夏休みでも保育園や習い事は続くため）。
- **Q36. したくタイマーの時間**（2026-12-27。5.19）→ **始めるときに 5分・10分・15分から選ぶ**。
- **Q37. 電車図鑑**（2026-12-27。スタンプでもらった車両を集める案。10種類なので3週間ほどで埋まってしまうのが気になるとの話から）→ **追加する**（5.20）。スタンプと図鑑の車両を**33種類に増やす**（アドバイスの電車パレードには、そのうちドクターイエロー・ロマンスカー GSE・MSE の3つだけを足して13種類にする）。種類を増やしたので、メダルは はじめの案の1・5・10回から**1回で銅・3回で銀・5回で金**に変えた。あわせて、スタンプをタップすると車両の名前を出す（5.15）。スーパービュー踊り子とロマンスカー GSE・MSE はいらすとやに絵が無いので、自分で描いた（`docs/vehicles.md`）。
- **Q38. バックアップに入れるもの**（2026-12-27。Q-A12 の見直し）→ **全部入れる**（5.21）。スタンプ・登録した資料・設定を足す。復元は、リスト・資料・設定は全置き換え、スタンプは消さずに足す（「一度押したスタンプは消さない」ため、実装時に決めた）。

#### 未回答
- なし

---

## 9. 第2段階の詳細設計（夫婦共有・Supabase）

この章は第2段階（世帯での共有）を実装するための詳細設計。決定済みの方針（5.3〜5.6）はそのまま守り、実装に必要なテーブル・関数・クラス・画面をここで確定する。利用者が行う Supabase 側の設定手順は [`docs/supabase-setup.md`](./supabase-setup.md) にまとめる。

### 9.1 方針のまとめ

決定済み（変更しない）:
- オンライン前提。Supabase のデータを正とし、送信待ちキュー・論理削除は持たない（5.3）
- 世帯（household）単位で全リストを共有。競合は行単位の後勝ち（5.3）
- 誰がチェック／リセットしたか（`checkedBy` / `lastResetBy`）を記録・表示。操作者は `now` と同じく引数で注入（5.4）
- ログインはメールの6桁コード（Supabase Auth のメール OTP）、招待は招待コード（24時間・1回限り）（5.6）
- 第1段階のローカルのリストを世帯に移せる（5.6）。複製（5.5）は第2段階でも作らない

この章で新たに決めたこと（理由は 8.1）:
1. **モードは環境変数で決まる**。`VITE_SUPABASE_URL` と `VITE_SUPABASE_ANON_KEY` がビルド時に両方あれば「共有モード」、どちらもなければ今までどおりの「ローカルモード」（9.10）
2. **保存は差分だけを RPC `save_checklist` で1トランザクションにまとめて送る**。前回読み込んだ内容と比べて変わった行だけを書くので、相手が同時に触った別の持ち物を古い値で上書きしない（9.4）
3. **リスト・持ち物の書き込みは RPC だけ**（`checklists` / `items` への直接の INSERT / UPDATE は権限を外す。読み込みとリストの削除は Data API から直接、RLS の下で）。書き込み RPC（`save_checklist`・全置き換え・取り込み）と世帯管理（作成・招待・参加）は `SECURITY DEFINER` で、世帯は関数の中で呼び出した人の世帯に固定する（9.4。当初は書き込み RPC を `SECURITY INVOKER` にして RLS に任せていたが、レビュー指摘への対応で変更）
4. **`items` にも `household_id` を持たせる**。RLS と Realtime のフィルタを結合なしで書くため。複合外部キーで「持ち物の世帯 = リストの世帯」を保証する（9.3）
5. **Realtime の通知は「どのリストが変わったか」だけに使い、内容は取り直す**（9.5）
6. 招待コードは紛らわしい文字を除いた31種の英数字6文字（表示は `K7Q-4MZ`）。発行すると同じ世帯の未使用コードは無効になる（最新の1つだけ有効）。参加の失敗は1時間に10回まで（9.4）
7. 表示名は1〜10文字。設定画面から変更できる
8. 「この端末のリストを共有に移す」は**追加**（同じ ID のリストがすでにあれば飛ばす）。何度実行しても安全で、ローカルのデータは成功後も消さない（9.11）
9. 間違えて自分で世帯を作ってしまった人は、その世帯が「自分ひとり・リスト0件」なら招待コードで別の世帯に移れる（9.4 `join_household`）
10. オフラインのときは、リポジトリが直前に読み込んだ内容を返して表示を続ける（変更は `OfflineError`）（9.13）
11. ログアウトはこの端末だけ（`signOut({ scope: 'local' })`）。他の端末のログインは切らない

### 9.2 追加・変更するファイル

1章のディレクトリ構成に「（第2段階）」として追記した。まとめると:

```
supabase/
├── config.toml                          # `npx supabase init` で作成。ローカル開発・テスト用（9.14）
├── migrations/
│   ├── 20261128000100_households.sql    # 世帯・メンバー・招待・参加試行、private スキーマと補助関数
│   ├── 20261128000200_checklists.sql    # checklists / items、RLS
│   ├── 20261128000300_functions.sql     # RPC
│   └── 20261128000400_realtime.sql      # Realtime の publication 登録
└── tests/
    ├── 01_rls.test.sql                  # pgTAP（9.14）
    ├── 02_household.test.sql
    ├── 03_save_checklist.test.sql
    ├── 04_replace_import.test.sql
    └── local-shim/                      # Docker なしで素の Postgres に流すための代用品と実行スクリプト（9.14）
        ├── README.md
        ├── shim.psql
        └── run.sh

.github/workflows/db-test.yml            # supabase/** が変わったら `supabase test db`（9.14）

src/
├── domain/
│   ├── household/Member.ts (+test)      # MemberId, HouseholdId, Member, normalizeDisplayName
│   ├── household/InviteCode.ts (+test)  # parseInviteCode, formatInviteCode
│   ├── account/EmailAddress.ts (+test)  # parseEmailAddress
│   └── account/OtpCode.ts (+test)       # parseOtpCode
├── application/
│   ├── errors.ts                        # UserFacingError, OfflineError, RemoteServiceError
│   ├── CurrentMemberProvider.ts
│   ├── ConnectionStatus.ts              # ConnectionStatusSource（interface）
│   ├── auth/AuthGateway.ts              # interface・AuthState
│   ├── auth/AuthService.ts (+test)
│   ├── auth/errors.ts
│   ├── household/HouseholdGateway.ts    # interface・Membership・Invite
│   ├── household/HouseholdService.ts (+test)
│   ├── household/LocalUploadStateStore.ts # interface
│   ├── household/errors.ts
│   └── SharedSessionController.ts (+test)
├── compositionShared.ts                 # 共有モードの組み立て（createAppRuntime が動的 import）
├── vite-env.d.ts                        # ImportMetaEnv（VITE_SUPABASE_*）
├── infrastructure/
│   ├── supabase/
│   │   ├── config.ts (+test)            # readSupabaseConfig
│   │   ├── supabaseClient.ts            # createSupabaseClient
│   │   ├── rows.ts                      # 行の型
│   │   ├── SupabaseRowMapper.ts (+test)
│   │   ├── checklistDiff.ts (+test)
│   │   ├── errors.ts (+test)            # RemoteCallError と変換
│   │   ├── request.ts / realtime.ts     # 呼び出しの共通処理・postgres_changes の購読（9.9 実装で決めた細部）
│   │   ├── ChecklistRemoteApi.ts        # interface（リポジトリが使う通信部分）
│   │   ├── SupabaseChecklistRemoteApi.ts (+test)
│   │   ├── SupabaseChecklistRepository.ts (+test)
│   │   ├── SupabaseAuthGateway.ts (+test)
│   │   └── SupabaseHouseholdGateway.ts (+test)
│   ├── BrowserLifecycle.ts              # 復帰・オンライン復帰の通知
│   ├── BrowserConnectionStatus.ts
│   ├── LocalUploadStateStorage.ts (+test)
│   └── TextShareGateway.ts              # 招待コードのコピー・共有
├── testing/
│   ├── FakeChecklistRemoteApi.ts
│   ├── FakeSupabaseClient.ts            # rpc / channel / removeChannel の偽物
│   ├── FakeAuthGateway.ts
│   └── FakeHouseholdGateway.ts
└── ui/
    ├── shared/                          # 共有モードの入口（ルーターの外）
    │   ├── SharedAppGate.tsx
    │   ├── GatePage.tsx                 # ゲートの画面の枠（PageHeader・BottomActionBar）
    │   ├── LoginFlow.tsx                # A1 → A2 の切り替え
    │   ├── LoginEmailPage.tsx           # A1
    │   ├── LoginCodePage.tsx            # A2
    │   ├── HouseholdSetup.tsx           # H1 → H2 / H3 の切り替え
    │   ├── HouseholdChoicePage.tsx      # H1
    │   ├── CreateHouseholdPage.tsx      # H2
    │   ├── JoinHouseholdPage.tsx        # H3
    │   ├── LocalUploadPrompt.tsx        # M1
    │   ├── SharedStartupError.tsx       # E1（と起動中の画面 SharedStarting）
    │   └── MembersProvider.tsx          # メンバー一覧を1か所で読んで配る
    ├── pages/InvitePage.tsx             # S6
    ├── pages/SharedSettingsSections.tsx # S5 の共有モードの項目（世帯・共有に移す・アカウント）
    ├── components/LastResetLabel.tsx
    ├── components/ConnectionBanner.tsx
    ├── components/DisplayNameSheet.tsx  # D4
    ├── format/formatCheckCaption.ts (+test)
    ├── format/loginErrorMessage.ts / resendCooldown.ts / inviteText.ts / uploadResultMessage.ts (+test)
    └── hooks/useMemberNames.ts / useConnectionStatus.ts / useSharedSessionState.ts / useLeaveOnListNotFound.ts

src/dev/fakeSharedRuntime.ts             # 開発専用の偽物の共有モード（9.14「画面の確認」。本番ビルドには入らない）
```

変更する既存ファイル: `Item.ts` `Checklist.ts`（+テスト）、`validation.ts`、`ChecklistDto.ts` `ChecklistMapper.ts` `migrations.ts`（+テスト）、`ChecklistService.ts`（+テスト）、`composition.ts`（+テスト）、`main.tsx` `App.tsx`、`ItemRow.tsx` `ChecklistPage.tsx` `ListIndexPage.tsx` `AppSettingsPage.tsx`、`errorMessage.ts`（+テスト）、`.github/workflows/deploy.yml`、`.gitignore`（`.env*.local` を追加）、`package.json`（`@supabase/supabase-js` 2系を追加）。

### 9.3 データベース（テーブル・インデックス・RLS）

5.3 の概要を確定版にしたもの。SQL は `supabase/migrations/` に置き、ファイル名の順に適用する。**一度適用したマイグレーションファイルは書き換えず、変更は新しいファイルで足す**。

#### 決めごと
- **ID**: `checklists.id` / `items.id` はアプリ（`crypto.randomUUID()`）が採番するので `default` を付けない。`households` / `household_members` はサーバーで `gen_random_uuid()`。
- **`updated_at`**: `checklists` / `items` の `created_at` / `updated_at` はドメインの値（端末の時計）をそのまま保存し、トリガーで上書きしない。集約の一部として往復させる値であり、競合は「後から届いた書き込みが勝つ」で決まるので時刻の比較には使わない（端末の時計のずれによるチェック・リセットの不具合は、6.1 のチェック時刻・リセット時刻の繰り上げで防ぐ）。サーバー側で管理する `household_members.updated_at` は RPC の中で `now()` を入れる。
- **業務ルールの二重チェック**: 名前の長さ・数量の範囲などは CHECK 制約にも書く（ドメインで検証済みだが、壊れたデータを入れない最後の砦）。文字数は Postgres の `char_length`（コードポイント数）で、JS 側の `[...s].length` と一致する。
- **`MemberId` は `household_members.id`**（`auth.users.id` ではない）。`checked_by` / `last_reset_by` は「同じ世帯のメンバー」への複合外部キーにし、メンバー行が消えたら `null`（「不明」扱いで日時のみ表示）にする（`on delete set null (列)` は Postgres 15 以上。Supabase は対応済み）。
- 1人のユーザーが属せる世帯は1つ（`household_members.user_id` が unique）。
- **空白だけの名前は DB でも拒否する**（`20261128000500_review_fixes.sql`）。`checklists.name` / `items.name` / `household_members.display_name` に「JavaScript の `String.prototype.trim()` が除く空白（全角空白・ノーブレークスペースなどを含む）以外の文字を1つ以上含む」CHECK 制約を足す。ドメインは前後の空白を除いて空ならエラーにするので、DB に空白だけの名前があるとそのリストはどの端末でも読めなくなる（読み飛ばされる）ため。制約を足す前に、既存の空白だけの名前は「（名前なし）」に直す。`private.normalize_display_name` も同じ空白の集合で前後を除くように直す。

#### `supabase/migrations/20261128000100_households.sql`

```sql
create extension if not exists pgcrypto with schema extensions;

-- RLS から呼ぶ補助関数を置く。Data API（PostgREST）には公開しない
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

create table public.households (
  id uuid primary key default gen_random_uuid(),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.household_members (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  user_id uuid not null unique references auth.users (id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 10),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (household_id, id)                       -- 複合外部キーの参照先
);
create index household_members_household_id_idx on public.household_members (household_id);

create table public.household_invites (
  code text primary key check (code ~ '^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$'),
  household_id uuid not null references public.households (id) on delete cascade,
  created_by uuid not null references public.household_members (id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz,
  used_by uuid references public.household_members (id) on delete set null
);
create index household_invites_household_id_idx on public.household_invites (household_id);

-- 招待コードの総当たり対策（失敗した試行だけ記録する）
create table public.household_join_attempts (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  attempted_at timestamptz not null default now()
);
create index household_join_attempts_user_idx on public.household_join_attempts (user_id, attempted_at);

-- 自分の世帯 ID（属していなければ null）。SECURITY DEFINER なので household_members の RLS を通らず、
-- household_members のポリシーから呼んでも再帰しない
create function private.my_household_id() returns uuid
language sql stable security definer set search_path = ''
as $$ select household_id from public.household_members where user_id = auth.uid() $$;

-- 表示名の前後の空白（全角空白を含む）を除き、1〜10文字でなければエラー
create function private.normalize_display_name(p_name text) returns text
language plpgsql immutable set search_path = ''
as $$
declare v text := regexp_replace(coalesce(p_name, ''), '^[[:space:]　]+|[[:space:]　]+$', '', 'g');
begin
  if char_length(v) < 1 or char_length(v) > 10 then
    raise exception using errcode = 'P0001', message = 'invalid_display_name';
  end if;
  return v;
end $$;

-- 世帯のメンバーでなければ null（バックアップ復元で他の世帯のメンバー ID が来たときなど）
create function private.member_or_null(p_household_id uuid, p_member_id uuid) returns uuid
language sql stable security invoker set search_path = ''
as $$ select id from public.household_members where household_id = p_household_id and id = p_member_id $$;

revoke all on function private.my_household_id(), private.normalize_display_name(text),
  private.member_or_null(uuid, uuid) from public;
grant execute on function private.my_household_id(), private.member_or_null(uuid, uuid) to authenticated;

alter table public.households enable row level security;
alter table public.household_members enable row level security;
alter table public.household_invites enable row level security;        -- ポリシーなし = 直接は読み書き不可
alter table public.household_join_attempts enable row level security;  -- 同上

create policy households_select on public.households
  for select to authenticated using (id = (select private.my_household_id()));
create policy household_members_select on public.household_members
  for select to authenticated using (household_id = (select private.my_household_id()));

-- 書き込みは RPC だけ。Supabase の既定の権限（anon / authenticated に全権限）を絞る
revoke all on table public.households, public.household_members,
  public.household_invites, public.household_join_attempts from anon, authenticated;
grant select on table public.households, public.household_members to authenticated;
```

#### `supabase/migrations/20261128000200_checklists.sql`

```sql
create table public.checklists (
  id uuid primary key,
  household_id uuid not null references public.households (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 30),
  last_reset_at timestamptz,
  last_reset_by uuid,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  unique (household_id, id),
  foreign key (household_id, last_reset_by)
    references public.household_members (household_id, id) on delete set null (last_reset_by),
  check (last_reset_by is null or last_reset_at is not null)
);
create index checklists_household_created_idx on public.checklists (household_id, created_at, id);

create table public.items (
  id uuid primary key,
  household_id uuid not null,
  checklist_id uuid not null,
  name text not null check (char_length(name) between 1 and 30),
  quantity integer not null check (quantity between 1 and 99),
  sort_order double precision not null
    check (sort_order > '-Infinity'::float8 and sort_order < 'Infinity'::float8), -- NaN も除外される
  checked_at timestamptz,
  checked_by uuid,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  -- 持ち物の世帯 = リストの世帯 を保証する
  foreign key (household_id, checklist_id)
    references public.checklists (household_id, id) on delete cascade,
  foreign key (household_id, checked_by)
    references public.household_members (household_id, id) on delete set null (checked_by),
  check (checked_by is null or checked_at is not null)
);
create index items_checklist_id_idx on public.items (checklist_id);
create index items_household_id_idx on public.items (household_id);

alter table public.checklists enable row level security;
alter table public.items enable row level security;

create policy checklists_select on public.checklists for select to authenticated
  using (household_id = (select private.my_household_id()));
create policy checklists_insert on public.checklists for insert to authenticated
  with check (household_id = (select private.my_household_id()));
create policy checklists_update on public.checklists for update to authenticated
  using (household_id = (select private.my_household_id()))
  with check (household_id = (select private.my_household_id()));
create policy checklists_delete on public.checklists for delete to authenticated
  using (household_id = (select private.my_household_id()));

create policy items_select on public.items for select to authenticated
  using (household_id = (select private.my_household_id()));
create policy items_insert on public.items for insert to authenticated
  with check (household_id = (select private.my_household_id()));
create policy items_update on public.items for update to authenticated
  using (household_id = (select private.my_household_id()))
  with check (household_id = (select private.my_household_id()));
create policy items_delete on public.items for delete to authenticated
  using (household_id = (select private.my_household_id()));

revoke all on table public.checklists, public.items from anon, authenticated;
grant select, insert, update, delete on table public.checklists, public.items to authenticated;
```

- 読み込み（`select`）とリストの削除（`delete`）は Data API から直接、RLS の下で行う。作成・更新・全置き換え・取り込みは 9.4 の RPC で行う。
- **`20261128000500_review_fixes.sql` で `checklists` / `items` の `insert` / `update` の権限と、そのポリシー（`*_insert` / `*_update`）を外した**（`select` / `delete` は残す）。直接書けると `checked_by` / `last_reset_by` に同じ世帯の別のメンバーを入れられるため。書き込み RPC はそれに合わせて `SECURITY DEFINER` にし、どの文も呼び出した人の世帯（`household_members.user_id = auth.uid()`）に絞る（9.4）。
- `(select private.my_household_id())` と括弧で囲むのは、行ごとではなく1回だけ評価させるため（Supabase 推奨の書き方）。
- 2026-11-29: `20261129000700_item_icons.sql` で `items` に `icon text`（null 可、CHECK `icon is null or icon ~ '^[a-z0-9-]{1,40}$'`）を足した（5.7）。RLS・権限は変更なし。

### 9.4 RPC（関数）と原子性

#### エラーの約束
- 業務上のエラーは `raise exception using errcode = 'P0001', message = '<コード>'` で返す。クライアント（`infrastructure/supabase/errors.ts`）は `message` を見て型付きのエラーに変える。
  - `not_authenticated` / `not_in_household` / `already_in_household` / `invalid_display_name` / `household_full` / `checklist_not_found` / `invalid_payload` / `last_member`・`cannot_remove_self`（Q17、下の「世帯から抜ける・外す」）
- 例外を出すとトランザクションごと巻き戻るため、**記録を残したい失敗（招待コード違い）は例外にせず結果の JSON で返す**（`join_household`）。
- 引数・戻り値の JSON のキーは列名と同じスネークケース。日時は ISO 8601 文字列。

#### 原子性の考え方
- RPC 1回 = 1トランザクション（PostgREST が関数呼び出しをトランザクションで包む）。途中で例外になれば全部巻き戻る。
- リストの保存は「リスト行＋変わった持ち物の upsert＋消した持ち物の delete」を `save_checklist` 1回で行う。持ち物だけ保存されてリスト行が古い、のような中途半端な状態にならない。
- 全置き換え（バックアップ復元）は `replace_all_checklists` 1回で「世帯の全リスト削除→全部挿入」。失敗したら元のまま（3章 `replaceAll` の約束どおり）。
- リストの削除は Data API の `delete` 1文（持ち物は外部キーの `on delete cascade`）で原子的。
- 世帯の作成・参加は「世帯行＋メンバー行」「メンバー行＋招待の使用済み化」を1関数で行う。同時に2回押されても `household_members.user_id` の unique 制約で2つ目は失敗する。

#### 世帯から抜ける・外す（2026-12-04 追加、Q17。`supabase/migrations/20261206001300_leave_household.sql`）
- `leave_household()`: 自分のメンバー行を消す。世帯のメンバーが自分だけなら `last_member`（世帯とデータを宙に浮かせない）。世帯に入っていなければ `not_in_household`。
- `remove_household_member(p_member_id uuid)`: 同じ世帯の別のメンバーの行を消す。自分の ID なら `cannot_remove_self`（抜けるときは `leave_household`）、`null` なら `invalid_payload`。別の世帯の ID・無い ID は何もしない（ほかの世帯の有無を漏らさない）。
- どちらも `security definer`。2人が同時に互いを外す・抜けると0人になり得るので、世帯ごとの `pg_advisory_xact_lock` で1つずつ実行する。`authenticated` だけが実行できる。
- 消したメンバーの記録（`checked_by` / `last_reset_by` / `created_by` / `updated_by` など）は外部キーの `on delete set null` で空になり、画面では名前が出なくなる。その人が発行した招待コードは `on delete cascade` で消える（使えなくなる）。リスト・登録情報は世帯に残る。
- テストは `supabase/tests/13_leave_household.test.sql`。
- **外せるのは代表だけ（2026-12-04、Q18。`20261207001400_household_owner.sql`）**: 代表 = 世帯を作った人（`households.created_by` のユーザーのメンバー行）。その人がもう世帯にいなければ、`created_at`・`id` の順でいちばん先のメンバー。列には持たず `private.household_owner_id(household_id)` で毎回決める。`remove_household_member` はロックを取ったあと、自分が代表でなければ `not_household_owner`（`NotHouseholdOwnerError`）。`list_household_members` の戻り値に `is_owner boolean` を足した（戻り値の列が変わるので作り直し）。アプリは `is_owner` の無い古いサーバーでは代表を `null` とし、「外す」を出さない。テストは `supabase/tests/14_household_owner.test.sql`。

#### `supabase/migrations/20261128000300_functions.sql`

```sql
-- ===== 世帯の管理（SECURITY DEFINER: RLS を越えて招待を検証・メンバーを追加するため） =====

create function public.create_household(p_display_name text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_name text := private.normalize_display_name(p_display_name);
  v_household uuid;
  v_member uuid;
begin
  if v_uid is null then raise exception using errcode = 'P0001', message = 'not_authenticated'; end if;
  if exists (select 1 from public.household_members where user_id = v_uid) then
    raise exception using errcode = 'P0001', message = 'already_in_household';
  end if;
  insert into public.households (created_by) values (v_uid) returning id into v_household;
  insert into public.household_members (household_id, user_id, display_name)
    values (v_household, v_uid, v_name) returning id into v_member;
  return jsonb_build_object('household_id', v_household, 'member_id', v_member, 'display_name', v_name);
end $$;

-- 招待コードを発行する。同じ世帯の未使用コードは無効にし（最新の1つだけ有効）、古い記録も掃除する
create function public.create_invite() returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; -- 0 O 1 I L を除く31文字
  v_member public.household_members;
  v_expires timestamptz := now() + interval '24 hours';
  v_bytes bytea;
  v_code text;
begin
  select * into v_member from public.household_members where user_id = auth.uid();
  if not found then raise exception using errcode = 'P0001', message = 'not_in_household'; end if;
  delete from public.household_invites where household_id = v_member.household_id and used_at is null;
  delete from public.household_invites where expires_at < now() - interval '7 days';
  loop
    v_bytes := extensions.gen_random_bytes(6);
    v_code := '';
    for i in 0..5 loop
      v_code := v_code || substr(v_alphabet, (get_byte(v_bytes, i) % 31) + 1, 1);
    end loop;
    begin
      insert into public.household_invites (code, household_id, created_by, expires_at)
        values (v_code, v_member.household_id, v_member.id, v_expires);
      exit;
    exception when unique_violation then
      -- まれな衝突。作り直す
    end;
  end loop;
  return jsonb_build_object('code', v_code, 'expires_at', v_expires);
end $$;

-- 招待コードで参加する。戻り値の status: 'joined' | 'invalid_invite' | 'too_many_attempts'
create function public.join_household(p_code text, p_display_name text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_name text := private.normalize_display_name(p_display_name);
  v_code text := upper(regexp_replace(coalesce(p_code, ''), '[^0-9A-Za-z]', '', 'g'));
  v_invite public.household_invites;
  v_current public.household_members;
  v_member uuid;
begin
  if v_uid is null then raise exception using errcode = 'P0001', message = 'not_authenticated'; end if;
  delete from public.household_join_attempts where attempted_at < now() - interval '1 day';
  if (select count(*) from public.household_join_attempts
      where user_id = v_uid and attempted_at > now() - interval '1 hour') >= 10 then
    return jsonb_build_object('status', 'too_many_attempts');
  end if;

  select * into v_invite from public.household_invites
    where code = v_code and used_at is null and expires_at > now()
    for update;
  if not found then
    insert into public.household_join_attempts (user_id) values (v_uid);
    return jsonb_build_object('status', 'invalid_invite');     -- 例外にしない（試行の記録を残すため）
  end if;

  select * into v_current from public.household_members where user_id = v_uid;
  if found then
    if v_current.household_id = v_invite.household_id then
      return jsonb_build_object('status', 'joined', 'household_id', v_current.household_id,
        'member_id', v_current.id, 'display_name', v_current.display_name);
    end if;
    -- 間違えて自分で世帯を作った場合の救済: 自分ひとり・リスト0件の世帯なら消して参加し直せる
    if exists (select 1 from public.household_members where household_id = v_current.household_id and id <> v_current.id)
       or exists (select 1 from public.checklists where household_id = v_current.household_id) then
      raise exception using errcode = 'P0001', message = 'already_in_household';
    end if;
    delete from public.households where id = v_current.household_id;  -- メンバー行も cascade で消える
  end if;

  if (select count(*) from public.household_members where household_id = v_invite.household_id) >= 10 then
    raise exception using errcode = 'P0001', message = 'household_full';
  end if;
  insert into public.household_members (household_id, user_id, display_name)
    values (v_invite.household_id, v_uid, v_name) returning id into v_member;
  update public.household_invites set used_at = now(), used_by = v_member where code = v_invite.code;
  return jsonb_build_object('status', 'joined', 'household_id', v_invite.household_id,
    'member_id', v_member, 'display_name', v_name);
end $$;

create function public.update_my_display_name(p_display_name text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_name text := private.normalize_display_name(p_display_name);
  v_member uuid;
begin
  update public.household_members set display_name = v_name, updated_at = now()
    where user_id = auth.uid() returning id into v_member;
  if v_member is null then raise exception using errcode = 'P0001', message = 'not_in_household'; end if;
  return jsonb_build_object('member_id', v_member, 'display_name', v_name);
end $$;

-- ===== 読み取り（SECURITY INVOKER: RLS の範囲で読む） =====

-- 自分の所属。属していなければ null
create function public.get_my_membership() returns jsonb
language sql stable security invoker set search_path = ''
as $$
  select jsonb_build_object('household_id', m.household_id, 'member_id', m.id, 'display_name', m.display_name)
  from public.household_members m where m.user_id = auth.uid()
$$;

create function public.list_household_members()
returns table (member_id uuid, display_name text, joined_at timestamptz)
language sql stable security invoker set search_path = ''
as $$
  select m.id, m.display_name, m.created_at from public.household_members m
  where m.household_id = (select private.my_household_id())
  order by m.created_at, m.id
$$;

-- ===== リストの書き込み（SECURITY INVOKER: checklists / items の RLS がそのまま効く） =====

-- 1リスト分の変更を1トランザクションで保存する。
-- p_mode: 'upsert'（新しいリスト。再送されても重複しない）| 'update'（リスト行も変わった）| 'items_only'（持ち物だけ）
-- p_checklist: {id, name, last_reset_at, last_reset_by, created_at, updated_at}（items_only でも id は必須）
-- p_upsert_items: 追加・変更した持ち物 [{id, name, quantity, sort_order, checked_at, checked_by, created_at, updated_at}]
-- p_delete_item_ids: 削除した持ち物の ID
create function public.save_checklist(
  p_mode text, p_checklist jsonb, p_upsert_items jsonb, p_delete_item_ids uuid[]
) returns void
language plpgsql security invoker set search_path = ''
as $$
declare
  v_household uuid := (select private.my_household_id());
  v_id uuid := (p_checklist ->> 'id')::uuid;
begin
  if v_household is null then raise exception using errcode = 'P0001', message = 'not_in_household'; end if;
  if v_id is null then raise exception using errcode = 'P0001', message = 'invalid_payload'; end if;

  if p_mode = 'upsert' then
    insert into public.checklists (id, household_id, name, last_reset_at, last_reset_by, created_at, updated_at)
      select v_id, v_household, r.name, r.last_reset_at,
             private.member_or_null(v_household, r.last_reset_by), r.created_at, r.updated_at
      from jsonb_populate_record(null::public.checklists, p_checklist) r
    on conflict (id) do update set
      name = excluded.name, last_reset_at = excluded.last_reset_at,
      last_reset_by = excluded.last_reset_by, updated_at = excluded.updated_at;
  elsif p_mode = 'update' then
    update public.checklists c set
      name = r.name, last_reset_at = r.last_reset_at,
      last_reset_by = private.member_or_null(v_household, r.last_reset_by), updated_at = r.updated_at
    from jsonb_populate_record(null::public.checklists, p_checklist) r
    where c.id = v_id;
    -- 相手が削除していた（または見えない）。復活させない
    if not found then raise exception using errcode = 'P0001', message = 'checklist_not_found'; end if;
  elsif p_mode = 'items_only' then
    perform 1 from public.checklists where id = v_id for update;
    if not found then raise exception using errcode = 'P0001', message = 'checklist_not_found'; end if;
  else
    raise exception using errcode = 'P0001', message = 'invalid_payload';
  end if;

  delete from public.items where checklist_id = v_id and id = any (coalesce(p_delete_item_ids, '{}'));

  insert into public.items (id, household_id, checklist_id, name, quantity, sort_order,
                            checked_at, checked_by, created_at, updated_at)
    select r.id, v_household, v_id, r.name, r.quantity, r.sort_order,
           r.checked_at, private.member_or_null(v_household, r.checked_by), r.created_at, r.updated_at
    from jsonb_populate_recordset(null::public.items, coalesce(p_upsert_items, '[]'::jsonb)) r
  on conflict (id) do update set
    name = excluded.name, quantity = excluded.quantity, sort_order = excluded.sort_order,
    checked_at = excluded.checked_at, checked_by = excluded.checked_by, updated_at = excluded.updated_at
    where public.items.checklist_id = excluded.checklist_id;
end $$;

-- 世帯の全リストを置き換える（バックアップ復元）。p_checklists: [{...リスト行, items: [...持ち物行]}]
create function public.replace_all_checklists(p_checklists jsonb) returns void
language plpgsql security invoker set search_path = ''
as $$
declare v_household uuid := (select private.my_household_id());
begin
  if v_household is null then raise exception using errcode = 'P0001', message = 'not_in_household'; end if;
  if jsonb_typeof(p_checklists) is distinct from 'array' then
    raise exception using errcode = 'P0001', message = 'invalid_payload';
  end if;
  delete from public.checklists where household_id = v_household;   -- 持ち物は cascade
  insert into public.checklists (id, household_id, name, last_reset_at, last_reset_by, created_at, updated_at)
    select r.id, v_household, r.name, r.last_reset_at,
           private.member_or_null(v_household, r.last_reset_by), r.created_at, r.updated_at
    from jsonb_populate_recordset(null::public.checklists, p_checklists) r;
  insert into public.items (id, household_id, checklist_id, name, quantity, sort_order,
                            checked_at, checked_by, created_at, updated_at)
    select r.id, v_household, (c ->> 'id')::uuid, r.name, r.quantity, r.sort_order,
           r.checked_at, private.member_or_null(v_household, r.checked_by), r.created_at, r.updated_at
    from jsonb_array_elements(p_checklists) c
    cross join lateral jsonb_populate_recordset(null::public.items, coalesce(c -> 'items', '[]'::jsonb)) r;
end $$;

-- ローカルのリストを世帯に追加する（9.11）。同じ ID のリストがすでにあれば飛ばす（何度実行しても安全）
create function public.import_checklists(p_checklists jsonb) returns jsonb
language plpgsql security invoker set search_path = ''
as $$
declare
  v_household uuid := (select private.my_household_id());
  v_ids uuid[];
begin
  if v_household is null then raise exception using errcode = 'P0001', message = 'not_in_household'; end if;
  if jsonb_typeof(p_checklists) is distinct from 'array' then
    raise exception using errcode = 'P0001', message = 'invalid_payload';
  end if;
  with inserted as (
    insert into public.checklists (id, household_id, name, last_reset_at, last_reset_by, created_at, updated_at)
      select r.id, v_household, r.name, r.last_reset_at,
             private.member_or_null(v_household, r.last_reset_by), r.created_at, r.updated_at
      from jsonb_populate_recordset(null::public.checklists, p_checklists) r
    on conflict (id) do nothing
    returning id
  )
  select coalesce(array_agg(id), '{}') into v_ids from inserted;

  insert into public.items (id, household_id, checklist_id, name, quantity, sort_order,
                            checked_at, checked_by, created_at, updated_at)
    select r.id, v_household, (c ->> 'id')::uuid, r.name, r.quantity, r.sort_order,
           r.checked_at, private.member_or_null(v_household, r.checked_by), r.created_at, r.updated_at
    from jsonb_array_elements(p_checklists) c
    cross join lateral jsonb_populate_recordset(null::public.items, coalesce(c -> 'items', '[]'::jsonb)) r
    where (c ->> 'id')::uuid = any (v_ids)
  on conflict (id) do nothing;

  return jsonb_build_object('imported', cardinality(v_ids),
                            'skipped', jsonb_array_length(p_checklists) - cardinality(v_ids));
end $$;

-- 実行権限: ログインしたユーザーだけ（関数は既定で PUBLIC に実行権限が付くので外す）
revoke execute on function
  public.create_household(text), public.create_invite(), public.join_household(text, text),
  public.update_my_display_name(text), public.get_my_membership(), public.list_household_members(),
  public.save_checklist(text, jsonb, jsonb, uuid[]), public.replace_all_checklists(jsonb),
  public.import_checklists(jsonb)
from public, anon;
grant execute on function
  public.create_household(text), public.create_invite(), public.join_household(text, text),
  public.update_my_display_name(text), public.get_my_membership(), public.list_household_members(),
  public.save_checklist(text, jsonb, jsonb, uuid[]), public.replace_all_checklists(jsonb),
  public.import_checklists(jsonb)
to authenticated;
```

補足:
- `save_checklist` の `'update'` / `'items_only'` は対象リストが無ければ `checklist_not_found`。相手が削除したリストに、こちらの古い画面から書き込んでリストが「持ち物1つだけの状態で復活」するのを防ぐ。クライアントはこれを `ChecklistNotFoundError` にし、一覧へ戻す（9.9）。
- 一方、相手が削除した**持ち物**を同時にチェックした場合は upsert で復活する。行単位の後勝ち（最後の操作がチェック）として受け入れる。
- `checked_by` / `last_reset_by` が世帯のメンバーでなければ `null` にして保存する（他の世帯で書き出したバックアップを復元したとき等）。エラーにはしない。
- `replace_all_checklists` で、ID が**他の世帯**のリスト・持ち物と重なると主キー違反（`23505`）で全体が失敗する（同じバックアップを2つの世帯で復元した場合。現実にはほぼ起きない）。クライアントは「このバックアップは別の世帯で使われているため復元できませんでした」と表示する。`import_checklists` は同じ場合に黙って飛ばす（`skipped` に数える）。
- 招待コードは 31^6 ≒ 8.9億通り。有効期限24時間・最新1つだけ有効・失敗は1時間10回までなので総当たりは現実的でない。`get_byte % 31` のわずかな偏りは問題にしない。
- 世帯の人数上限は10人（夫婦＋祖父母などを想定した安全弁）。

> 2026-11-29: `20261129000700_item_icons.sql` で `items.icon` を足し、この3つの書き込み RPC を `create or replace` した（5.7）。`save_checklist` は持ち物の JSON に `icon` キーが無ければ保存済みの `icon` を残す（古いアプリとの互換）。

#### レビュー指摘への対応（`supabase/migrations/20261128000500_review_fixes.sql`）
上の SQL は当初の版。適用済みのファイルは書き換えず、次の変更を新しいマイグレーションで `create or replace` する。
- **書き込み RPC を `SECURITY DEFINER` に**（`save_checklist` / `replace_all_checklists` / `import_checklists`）。直接の INSERT / UPDATE を禁止したため（9.3）。RLS は効かなくなるので、世帯は関数の中で確かめる。
  - `'upsert'` でリスト ID が他の世帯のリストと同じ → `on conflict do update ... where household_id = 自分の世帯` で更新されず、`42501`（`checklist_of_another_household`）で全体が失敗する（以前の RLS 違反と同じエラーコード）。
  - `'update'` / `'items_only'` は自分の世帯のリストだけを探し、無ければ `checklist_not_found`（以前と同じ）。
  - 持ち物は対象リスト（自分の世帯と確認済み）の中だけで削除・更新する。他のリストの持ち物 ID は以前どおり黙って飛ばす。
- **`checked_by` / `last_reset_by` は呼び出した本人のときだけ受け付ける**（`save_checklist`）。
  - その行の `checked_at`（リストは `last_reset_at`）が保存済みの値から**変わったとき**: 送られた値が自分のメンバー ID ならそれを、そうでなければ `null` を保存する。
  - **変わらないとき**: 送られた値は無視し、保存済みの値を残す（相手のチェックを含む行の名前だけ変えた、など）。
  - 新しい行: 自分のメンバー ID なら保存、そうでなければ `null`。
  - 後勝ちで相手のチェック（`checked_at`）を古い画面の値で書き戻した場合は「誰が」が `null`（不明）になる。まれで、日時は残るので受け入れる。
  - `replace_all_checklists`（バックアップ復元。5.21 からは `restore_backup` の中で呼ぶ）と `import_checklists`（第1段階のリストの取り込み）は従来どおり「世帯のメンバーなら残す」。復元はバックアップに記録された「誰が」を戻すのが目的で、全リストを置き換えられる人に対して「誰が」だけを守る意味がないため。
- **`join_household` の試行回数の確認を直列化**: 数える前に `pg_advisory_xact_lock(hashtext(<auth.uid()>::text))` を取る。同じユーザーが同時に何十回も呼んで「10回まで」をすり抜けないようにする。
- `private.normalize_display_name` と名前の CHECK 制約（9.3）。
- ID が**他の世帯**の行と重なったときの `save_checklist`（pgTAP で確認済み。UUID なので現実にはほぼ起きない）:
  - `'upsert'` のリスト ID が他の世帯のリストと同じ → `on conflict do update` が RLS に当たり `42501` で全体が失敗する（他の世帯の行は変わらない）。
  - 持ち物 ID が他のリスト（同じ世帯・他の世帯とも）の持ち物と同じ → `where public.items.checklist_id = excluded.checklist_id` により、その持ち物だけ黙って飛ばす（元の持ち物は移動も変更もされない）。`p_delete_item_ids` に他のリストの持ち物 ID があっても消さない。

### 9.5 Realtime（相手の変更の受け取り）

#### `supabase/migrations/20261128000400_realtime.sql`

```sql
alter publication supabase_realtime add table public.checklists, public.items, public.household_members;
```

（ダッシュボードの「Enable Realtime」と同じ。replica identity は既定のまま＝DELETE の通知には主キーだけが入る。）

- **DELETE の通知は RLS で絞られない**（Supabase Realtime の仕様）。ログインしている人なら、他の世帯のリスト・持ち物・メンバーが消えたときの**主キー（UUID）と時刻**を受け取れてしまう。名前などの中身は届かない。受け入れて変更しない（8.1）。`docs/supabase-setup.md` の手順で2人がログインした後に新規登録を止めるので、ログインできるのは夫婦だけになり、実際には他人に漏れない。

#### 購読の内容
`SupabaseChecklistRemoteApi.subscribe(householdId, handlers)` は、チャンネル `household:<householdId>` に次の `postgres_changes` を登録する。

| テーブル | イベント | フィルタ | `ChecklistChangeEvent` への対応 |
|---|---|---|---|
| `checklists` | `INSERT` / `UPDATE` | `household_id=eq.<id>` | `{ type: 'saved', id: new.id }` |
| `checklists` | `DELETE` | なし（DELETE はフィルタできない） | `{ type: 'deleted', id: old.id }`。ただしリポジトリのキャッシュにある ID のときだけ（他の世帯の削除通知は ID しか届かず、無視する） |
| `items` | `INSERT` / `UPDATE` | `household_id=eq.<id>` | `{ type: 'saved', id: new.checklist_id }` |
| `items` | `DELETE` | 購読しない | 持ち物の削除は必ずリストの `updatedAt` も進める（`removeItem`）ので、同じトランザクションの `checklists` の UPDATE で届く |
| `household_members` | `*` | `household_id=eq.<id>` | `ChecklistChangeEvent` ではなく、メンバー一覧の購読（`HouseholdGateway.subscribeMembers`）に通知 |

- 通知の中身（行の値）は使わず、**どのリストが変わったかだけ**を `subscribe` のリスナーに伝える。画面は今までどおり `useChecklist` / `useChecklists` が取り直す。これで payload の日時形式の違いや、RLS 下の DELETE で主キーしか来ない制約に左右されない。
- **まとめて通知**: Realtime 由来の通知は 100ms ためて、同じ ID は最後の1つにまとめる。ためた中に異なるリストが4つ以上あれば `{ type: 'replacedAll' }` 1つにする（相手のバックアップ復元などで一覧を何十回も取り直さないため）。
- **自分の保存**: RPC が成功したらリポジトリはすぐ自分で `saved` / `deleted` / `replacedAll` を通知する（Realtime を待たない。切れていても画面が更新される）。少し後に Realtime からも同じ通知が来て1回余分に取り直すが、害はないので重複は除かない。
- **チャンネルの開閉**: 最初のリスナーが付いたときに開き、最後のリスナーが外れたら閉じる（`LocalStorageChecklistRepository` の storage イベントと同じ作り）。

#### 再接続と取り直し
iPhone ではホーム画面アプリがバックグラウンドに回ると WebSocket が止まり、その間の通知は失われる。次のときに `{ type: 'replacedAll' }` を出して全部取り直す。
- チャンネルの状態が `CHANNEL_ERROR` / `TIMED_OUT` / `CLOSED` の後に、再び `SUBSCRIBED` になったとき（supabase-js が自動で再接続する）
- アプリが前面に戻ったとき（`visibilitychange` で `visible`、`pageshow`）
- `online` イベント（通信が戻った）
- 前面復帰とオンライン復帰は `BrowserLifecycle.onResume(listener)` にまとめ、2秒以内の重複は1回にする。

### 9.6 ドメイン層の変更

#### `src/domain/household/Member.ts`（新規）

```ts
export type HouseholdId = string;
export type MemberId = string;          // household_members.id

/** 表示名の最大文字数（コードポイント単位） */
export const DISPLAY_NAME_MAX_LENGTH = 10;

/** 前後の空白を除いた表示名。1〜10文字でなければ ValidationError（field: 'displayName'） */
export function normalizeDisplayName(name: unknown): string;

/** 世帯のメンバー（値オブジェクト） */
export class Member {
  private constructor(readonly id: MemberId, readonly displayName: string);
  static create(params: { id: MemberId; displayName: string }): Member; // 検証する
  equals(other: Member): boolean;
}
```

- `validation.ts` の `normalizeName(name, label, maxLength = NAME_MAX_LENGTH, field = 'name')` に引数を足し、`normalizeDisplayName` から使う（文言「表示名を入力してください」「表示名は10文字以内にしてください」）。
- `validation.ts` に `validateMemberIdOrNull(id, field)`（`null` か空でない文字列）を足し、`Item` / `Checklist` の `restore`・`check`・`reset` の `by` の検証に使う。`ItemSnapshot.checkedBy` / `ChecklistSnapshot.lastResetBy` は省略できない（`null` を明示する）。

#### `src/domain/household/InviteCode.ts`（新規）

```ts
export const INVITE_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const INVITE_CODE_LENGTH = 6;
/** 入力を正規化する（NFKC で全角→半角、大文字化、空白・ハイフン除去）。6文字の招待コードでなければ ValidationError（field: 'inviteCode'、「招待コードは6文字です」） */
export function parseInviteCode(input: string): string;
/** "K7Q4MZ" → "K7Q-4MZ"（表示用） */
export function formatInviteCode(code: string): string;
```

#### `src/domain/account/EmailAddress.ts` / `OtpCode.ts`（新規）

```ts
/** NFKC・前後空白除去・小文字化。形式（/^[^\s@]+@[^\s@]+\.[^\s@]+$/、254文字以内）が違えば ValidationError（field: 'email'、「メールアドレスの形式が正しくありません」） */
export function parseEmailAddress(input: string): string;

export const OTP_CODE_LENGTH = 6;
/** NFKC で全角数字→半角、空白・ハイフン除去。6桁の数字でなければ ValidationError（field: 'code'、「6桁の数字を入力してください」） */
export function parseOtpCode(input: string): string;
```

- `parseInviteCode` / `parseOtpCode` の「ハイフン」は `-` のほか、日本語入力で入りやすい `‐` `–` `—` `−` `ー` なども除く。

#### `Item` の変更

| 追加・変更 | 内容 |
|---|---|
| プロパティ `checkedBy: MemberId \| null` | チェックした人。未チェック・記録なしは `null` |
| `ItemSnapshot.checkedBy` | 追加 |
| `check(at: Date, by: MemberId \| null = null): Item` | `checkedAt = at`、`checkedBy = by`、`updatedAt = at` |
| `uncheck(now): Item` | `checkedAt = null`、`checkedBy = null` |
| `restore` | `checkedBy` は `null` か空でない文字列。`checkedAt` が `null` なのに `checkedBy` があれば `ValidationError`（field: `checkedBy`） |

#### `Checklist` の変更

```ts
/** 「いつ・誰が」。by が null は記録なし（第1段階のデータ・ローカルモード・退会したメンバー） */
export interface ActionRecord { at: Date; by: MemberId | null }
```

| 追加・変更 | 内容 |
|---|---|
| プロパティ `lastResetBy: MemberId \| null` | 最後にリセットした人 |
| `ChecklistSnapshot.lastResetBy` | 追加。`restore` で `lastResetAt` が `null` なのに `lastResetBy` があれば `ValidationError` |
| `toggleItem(itemId, now, by: MemberId \| null = null)` | チェックするときは `item.check(max(now, lastResetAt + 1ms), by)`。外すときは `uncheck(now)`（`checkedBy = null`） |
| `reset(now, by: MemberId \| null = null)` | `lastResetAt = max(now, 全持ち物の checkedAt)`（6.1）、`lastResetBy = by` |
| `lastChecked(): ActionRecord \| null` | チェック済みの持ち物のうち `checkedAt` が最大のもの。同時刻なら並び順で先の持ち物 |
| `lastCheckedAt(): Date \| null` | 残す。`lastChecked()?.at ?? null` |
| `lastReset(): ActionRecord \| null` | `lastResetAt` が `null` なら `null` |
| `checkOf(itemId): ActionRecord \| null` | その持ち物が**今チェック済みなら** `{ at: checkedAt, by: checkedBy }`、そうでなければ `null`（リセット前の古いチェックは返さない）。持ち物の行の「7:30 パパ」に使う |

- `by` を省略できるのは、ローカルモード（記録しない）と既存テストのため。`ChecklistService` は常に明示的に渡す。
- ドメインは `by` が世帯のメンバーかを検証しない（メンバー一覧を知らない。サーバー側で 9.4 のとおり扱う）。

テストに追加するケース（`Item.test.ts` / `Checklist.test.ts`）:
- `toggleItem(…, by)` で `checkedBy` が入り、外すと `null` に戻る。`by` 省略時は `null`
- `reset(now, by)` で `lastResetBy` が入る。`lastReset()` が `{ at, by }` を返す。リセットしていなければ `null`
- `lastChecked()` が最新のチェックの `by` を返す。リセット後は `null`。同時刻は並び順で先
- `checkOf()` はチェック済みなら記録、未チェック・リセット前のチェックなら `null`
- `restore`: `checkedAt = null` で `checkedBy` あり → エラー、`lastResetAt = null` で `lastResetBy` あり → エラー
- `Member` / `normalizeDisplayName`: 空・空白のみ・11文字でエラー、全角空白の除去、10文字（絵文字を含む）OK
- `parseInviteCode`: `k7q-4mz`・全角・空白入りを正規化、`O`・`0`・`1`・`I`・`L` を含むとエラー、5文字・7文字でエラー
- `parseOtpCode`: 全角数字・`123 456` を正規化、5桁・英字でエラー。`parseEmailAddress`: 大文字・前後空白・全角 `＠` を正規化

### 9.7 保存形式 v2（localStorage・バックアップ）

- （2026-11-29 に v3 へ。持ち物の `icon`、5.7。以下は v2 を足したときの内容）
- `CURRENT_SCHEMA_VERSION = 2`。localStorage のキーは **`mochimono-check:v1` のまま**（キー名の v1 は保存場所の世代で、`schemaVersion` とは別。キーを変えると移行前のデータが見つからなくなる）。
- `ChecklistDto.ts`: `StorageRootV2` / `ChecklistDtoV2`（`lastResetBy: string | null` を追加）/ `ItemDtoV2`（`checkedBy: string | null` を追加）。`StorageRoot` などの別名は V2 を指す。V1 の型は移行のテスト用に残す。
- `migrations.ts`: `MIGRATIONS[1]` を追加。

```ts
1: (root) => ({
  ...root,
  schemaVersion: 2,
  checklists: Array.isArray(root.checklists)
    ? root.checklists.map((c) => isRecord(c)
        ? { ...c, lastResetBy: null,
            items: Array.isArray(c.items) ? c.items.map((i) => (isRecord(i) ? { ...i, checkedBy: null } : i)) : c.items }
        : c)          // 壊れたリストはそのまま残し、ChecklistMapper の検証で1件ずつ読み飛ばす（5.2 のまま）
    : root.checklists,
}),
```

- `ChecklistMapper`: v2 では `lastResetBy` / `checkedBy` のキーが必須（値は `null` か文字列）。`toDto` は両方書く。
- 読み込み時に v1 を v2 に移行するのはメモリ上だけで、次に保存したときに v2 で書かれる（今までどおり）。新しいアプリで v2 になったデータを古いキャッシュのアプリが開いた場合は、5.2 の `NewerDataVersionError` の流れになる。
- バックアップファイルも v2。v1 のバックアップは移行して読み込める。共有モードで書き出したバックアップにはメンバー ID が入る。ローカルモードで復元しても ID は残るが名前は表示されない（ローカルモードは名前を出さない）。共有モードで復元すると、その世帯のメンバーでない ID は `null` になる（9.4）。
- ローカルモードでは `CurrentMemberProvider` が `null` を返すので、`checkedBy` / `lastResetBy` は常に `null`（第1段階と同じ動き）。

テスト: v1 → v2 の移行（null が入る、壊れたリストは残る）、v2 の往復変換、`checkedBy` が文字列でない・キーが無いときに読み飛ばす、v1 のバックアップを読み込める、v3 は `NewerSchemaVersionError`。

### 9.8 アプリケーション層

#### 共通のエラー `src/application/errors.ts`

```ts
/** message をそのまま画面に出してよいエラーの基底 */
export class UserFacingError extends Error {}
/** 通信できない。operation で文言を変える */
export class OfflineError extends UserFacingError {
  constructor(readonly operation: 'read' | 'write', options?: { cause?: unknown });
  // write:「オフラインのため保存できませんでした」 read:「オフラインのため読み込めませんでした」
}
/** サーバーの想定外のエラー（5xx・権限など）。「通信でエラーが起きました。時間をおいてもう一度お試しください」 */
export class RemoteServiceError extends UserFacingError {}
```

- インフラ層の実装（Supabase リポジトリ・ゲートウェイ）がこれらを投げる。ドメインの `ChecklistRepository` のコメントに「実装は `OfflineError` / `RemoteServiceError` を投げうる」と追記する（ドメインは import しない）。
- `auth/errors.ts`: `InvalidOtpCodeError`（「コードが違うか、有効期限が切れています」）、`OtpRateLimitError`（「送信が多すぎます。しばらく待ってからもう一度お試しください」）。
- `household/errors.ts`: `InvalidInviteCodeError`（「招待コードが違うか、有効期限が切れています」）、`TooManyJoinAttemptsError`（「招待コードの入力が多すぎます。1時間ほど待ってからお試しください」）、`AlreadyInHouseholdError`（「すでに別の世帯に参加しています。その世帯にリストがあるため移れません」）、`HouseholdFullError`（「この世帯はこれ以上参加できません」）、`BackupIdConflictError`（9.4 の `23505`）。すべて `UserFacingError` のサブクラス。
- `ui/format/errorMessage.ts` は `UserFacingError` なら `message` を返すように1行足す。

#### `CurrentMemberProvider`（`src/application/CurrentMemberProvider.ts`）

```ts
export interface CurrentMemberProvider {
  /** 今操作している人。ローカルモードでは null */
  currentMemberId(): MemberId | null;
}
export const NO_CURRENT_MEMBER: CurrentMemberProvider;          // 常に null
export class FixedCurrentMemberProvider implements CurrentMemberProvider {
  constructor(memberId: MemberId);
}
```

`ChecklistService` のコンストラクタに5番目の引数 `members: CurrentMemberProvider = NO_CURRENT_MEMBER` を足し、`toggleItem` は `c.toggleItem(itemId, now, this.members.currentMemberId())`、`reset` は `c.reset(now, this.members.currentMemberId())` を呼ぶ。他のメソッドは変えない。テスト: 固定のメンバーで `checkedBy` / `lastResetBy` が入る、既定では `null`。

#### `ConnectionStatusSource`（`src/application/ConnectionStatus.ts`）

```ts
export type ConnectionStatus = 'online' | 'offline';
export interface ConnectionStatusSource {
  getStatus(): ConnectionStatus;
  subscribe(listener: (status: ConnectionStatus) => void): () => void;
}
```

#### 認証 `AuthGateway` / `AuthService`

```ts
// src/application/auth/AuthGateway.ts
export type AuthState =
  | { status: 'unknown' }                                   // 起動直後（保存済みセッションの確認中）
  | { status: 'signedOut' }
  | { status: 'signedIn'; userId: string; email: string };

export interface AuthGateway {
  /** 端末に保存されたセッションを読み、今の状態を返す（期限切れなら更新を試みる） */
  restoreSession(): Promise<AuthState>;
  /** コードをメールで送る（ユーザーがいなければ作る）。OtpRateLimitError / OfflineError */
  sendCode(email: string): Promise<void>;
  /** コードを確かめてログインする。InvalidOtpCodeError / OfflineError */
  verifyCode(email: string, code: string): Promise<void>;
  /** この端末だけログアウト。通信に失敗しても端末のセッションは消す */
  signOut(): Promise<void>;
  /** ログイン・ログアウト・トークン更新の失敗（＝ログアウト扱い）を通知 */
  onStateChange(listener: (state: AuthState) => void): () => void;
}

// src/application/auth/AuthService.ts
export class AuthService {
  constructor(gateway: AuthGateway);
  getState(): AuthState;
  subscribe(listener: (state: AuthState) => void): () => void;
  /** 起動時に1回呼ぶ */
  start(): Promise<void>;
  /** parseEmailAddress で正規化してから送る。正規化したアドレスを返す（コード入力画面に表示） */
  sendCode(email: string): Promise<string>;
  /** parseOtpCode で正規化してから確かめる */
  verifyCode(email: string, code: string): Promise<void>;
  signOut(): Promise<void>;
}
```

#### 世帯 `HouseholdGateway` / `HouseholdService`

```ts
// src/application/household/HouseholdGateway.ts
export interface Membership { householdId: HouseholdId; member: Member }
export interface Invite { code: string; expiresAt: Date }   // code は正規化済み6文字

export interface HouseholdGateway {
  getMyMembership(): Promise<Membership | null>;                     // RPC get_my_membership
  createHousehold(displayName: string): Promise<Membership>;         // RPC create_household
  createInvite(): Promise<Invite>;                                   // RPC create_invite
  joinHousehold(code: string, displayName: string): Promise<Membership>; // RPC join_household。status を各エラーに変える
  listMembers(): Promise<MemberList>;                                // RPC list_household_members。{ members, ownerId }（ownerId は代表。Q18）
  updateMyDisplayName(displayName: string): Promise<Member>;         // RPC update_my_display_name
  leaveHousehold(): Promise<void>;                                   // RPC leave_household。last_member は LastMemberError（Q17）
  removeMember(memberId: MemberId): Promise<void>;                   // RPC remove_household_member（Q17）。代表でなければ NotHouseholdOwnerError（Q18）
  importChecklists(checklists: readonly Checklist[]): Promise<{ imported: number; skipped: number }>; // RPC import_checklists
  subscribeMembers(householdId: HouseholdId, listener: () => void): () => void; // Realtime household_members（DELETE は絞り込めないので世帯を問わず受けて通知する）
}

// src/application/household/LocalUploadStateStore.ts
export type LocalUploadState = { status: 'none' } | { status: 'done' | 'dismissed'; at: Date };
export interface LocalUploadStateStore { load(): LocalUploadState; save(state: LocalUploadState): void }

// src/application/household/HouseholdService.ts
export class HouseholdService {
  constructor(
    gateway: HouseholdGateway,
    localChecklists: ChecklistRepository,      // この端末の LocalStorageChecklistRepository（読むだけ）
    uploadState: LocalUploadStateStore,
    clock: Clock,
  );
  getMyMembership(): Promise<Membership | null>;
  createHousehold(displayName: string): Promise<Membership>;          // normalizeDisplayName してから
  joinHousehold(code: string, displayName: string): Promise<Membership>; // parseInviteCode・normalizeDisplayName してから
  issueInvite(): Promise<Invite>;
  listMembers(): Promise<MemberList>;
  renameMe(displayName: string): Promise<Member>;
  subscribeMembers(householdId: HouseholdId, listener: () => void): () => void;

  /** 世帯を作った直後に自動で「移しますか？」を出すか。ローカルにリストがあり、まだ移していない・断っていなければ件数 */
  localUploadOffer(): Promise<{ checklistCount: number } | null>;
  /** 設定画面用。ローカルに残っているリストの件数（0 なら項目を出さない）。読めなければ 0 */
  localChecklistCount(): Promise<number>;
  /** ローカルの全リストを世帯に追加する。成功したら 'done' を記録。ローカルのデータは消さない */
  uploadLocalChecklists(): Promise<{ imported: number; skipped: number }>;
  /** 「移さない」を記録（自動の案内を二度と出さない。設定画面からはいつでも移せる） */
  dismissLocalUploadOffer(): void;
}
```

- ローカルの読み込みで `NewerDataVersionError` などが出たら、案内は出さない（`localUploadOffer` は `null`、件数は 0）。

#### 起動からの流れ `SharedSessionController`（`src/application/SharedSessionController.ts`）

認証状態と所属を組み合わせて「今どの画面を出すか」を決める。UI はこの状態を見るだけにする。

```ts
export type SharedSessionState =
  | { status: 'starting' }                                       // セッション・所属の確認中
  | { status: 'signedOut' }                                      // A1 / A2
  | { status: 'needsHousehold'; email: string }                  // H1〜H3
  | { status: 'ready'; email: string; membership: Membership; justCreated: boolean } // アプリ本体（justCreated なら M1 を先に出す）
  | { status: 'error'; error: unknown };                         // 起動時に所属を読めなかった（オフラインなど）

export class SharedSessionController {
  constructor(auth: AuthService, household: HouseholdService);
  getState(): SharedSessionState;
  subscribe(listener: (state: SharedSessionState) => void): () => void;
  start(): Promise<void>;          // auth.start() → signedIn なら getMyMembership()
  retry(): Promise<void>;          // error から再試行（「再読み込み」ボタン・online イベント）
  createHousehold(displayName: string): Promise<void>;           // 成功で ready（justCreated: true）
  joinHousehold(code: string, displayName: string): Promise<void>; // 成功で ready（justCreated: false）
  finishLocalUpload(): void;       // M1 を閉じた（justCreated: false にする）
  updateMembership(member: Member): void; // 表示名を変えたとき
}
```

- 認証状態が `signedOut` になったら（ログアウト・トークン更新失敗）、どの状態からでも `signedOut` にする。
- テスト（`FakeAuthGateway` / `FakeHouseholdGateway`）: 未ログイン → `signedOut`、ログイン済み・所属なし → `needsHousehold`、所属あり → `ready`、所属の取得がオフライン → `error` → `retry` で `ready`、作成で `justCreated: true`、ログアウトで `signedOut`。

#### 実装で決めた細部（9.16 ステップ3）
- `UserFacingError` のコンストラクタは `(message, options?)`。`RemoteServiceError` と各サブクラス（`InvalidOtpCodeError` など）は文言が固定なので `(options?: { cause })` だけを受ける。`BackupIdConflictError` の文言は 9.4 の「このバックアップは別の世帯で使われているため復元できませんでした」。
- `AuthService.start()` は `restoreSession()` の失敗をそのまま投げ、状態は `unknown` のまま（呼び直せる）。`SharedSessionController` はこれも `error` にし、`retry()` で `auth.start()` からやり直す（所属の取得の失敗なら `getMyMembership()` だけやり直す）。
- `AuthService.start()` の読み込み中にゲートウェイの通知が来ていたら、`restoreSession()` の結果より通知を優先する（古い結果で上書きしない）。`verifyCode()` の成功後に通知が来ていなければ `restoreSession()` で読み直す。同じ状態の通知（トークン更新）は購読者に知らせない。
- `SharedSessionController` は同じユーザーの `signedIn`（トークン更新）では所属を読み直さない。非同期の結果は世代番号で古いものを捨てる（読み込み中にログアウトしたら `signedOut` のまま）。`createHousehold` / `joinHousehold` は `needsHousehold` 以外で呼ぶと（プログラムの誤りとして）`Error` を投げ、通信しない。失敗したら状態は変えずにエラーを投げる。
- `HouseholdService.uploadLocalChecklists()` はローカルが0件なら RPC を呼ばずに `done` を記録して `{ imported: 0, skipped: 0 }` を返す。ローカルを読めない（`NewerDataVersionError` など）ときはそのエラーを投げ、何も記録しない。
- テスト用の `LocalUploadStateStore` は `src/testing/fakes.ts` の `InMemoryLocalUploadStateStore`。

### 9.9 インフラ層

#### Supabase クライアント
- `src/infrastructure/supabase/config.ts`

```ts
export interface SupabaseConfig { url: string; anonKey: string }
/** 両方が空でない文字列なら設定を返し、両方とも空なら null（ローカルモード）。片方だけならエラーを投げる（設定漏れ） */
export function readSupabaseConfig(env: { VITE_SUPABASE_URL?: string; VITE_SUPABASE_ANON_KEY?: string }): SupabaseConfig | null;
```

- `src/infrastructure/supabase/supabaseClient.ts`: `createSupabaseClient(config): SupabaseClient`

```ts
createClient(config.url, config.anonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: false,            // HashRouter の #/... をトークンとして解析させない。OTP なので URL は使わない
    storageKey: 'mochimono-check:auth',   // localStorage のキー
  },
});
```

- anon key（または新しい「Publishable key」）は**公開してよい鍵**で、権限は RLS と関数の実行権限で守る。`service_role` / Secret key はアプリに入れない。

#### 行の型と変換（`rows.ts` / `SupabaseRowMapper.ts`）

```ts
export interface ChecklistRow { id: string; household_id: string; name: string; last_reset_at: string | null;
  last_reset_by: string | null; created_at: string; updated_at: string }
export interface ItemRow { id: string; household_id: string; checklist_id: string; name: string; quantity: number;
  sort_order: number; checked_at: string | null; checked_by: string | null; icon: string | null; // icon は 5.7
  created_at: string; updated_at: string }
export interface ChecklistWithItemsRow extends ChecklistRow { items: ItemRow[] }

export const SupabaseRowMapper = {
  fromRow(row: unknown): Checklist;                                   // 形式・業務ルール違反は CorruptDataError
  toChecklistRow(checklist: Checklist, householdId: string): ChecklistRow;
  toItemRow(item: Item, checklistId: string, householdId: string): ItemRow;
  toChecklistWithItemsRow(checklist: Checklist, householdId: string): ChecklistWithItemsRow; // 全置き換え・取り込み用
};
```

- PostgREST は `timestamptz` を `2026-11-28T07:30:00.123+00:00` の形で返す。5.2 と同じ ISO 8601 の検証（タイムゾーン付き）で読める。書くときは `toISOString()`。
- 読めない行は読み飛ばして `console.warn`（サーバーのデータは消さない）。`takeSkippedDataReport()` は常に `null`。

#### 差分（`checklistDiff.ts`）

```ts
export interface SaveChecklistPayload {
  mode: 'upsert' | 'update' | 'items_only';
  checklist: ChecklistRow;
  upsertItems: ItemRow[];
  deleteItemIds: string[];
}
/** base（前回読んだ・書いた内容）と next の差分。base が null なら新規（upsert・全持ち物）。変更がなければ null */
export function diffChecklist(base: Checklist | null, next: Checklist, householdId: string): SaveChecklistPayload | null;
```

- 持ち物の `icon` の違いも持ち物の変更として送る（5.7）。
- リスト行の変更: `name` / `lastResetAt` / `lastResetBy` / `updatedAt` のどれかが違えば `'update'`、同じなら `'items_only'`。
- 持ち物: base に無い、またはスナップショットのどれかの値が違うものを `upsertItems`、base にあって next に無いものを `deleteItemIds`。
- テスト: 新規、チェック1件だけ（`items_only`・1行）、名前変更（`update`・持ち物0行）、持ち物の削除（`update`＋削除1件）、並べ替えの振り直し（変わった行だけ）、変更なし → `null`。

#### 通信部分（`ChecklistRemoteApi.ts` / `SupabaseChecklistRemoteApi.ts`）

```ts
export interface ChecklistRemoteApi {
  fetchAll(householdId: string): Promise<unknown[]>;             // 行（未検証）
  fetchOne(id: string): Promise<unknown | null>;
  saveChecklist(payload: SaveChecklistPayload): Promise<void>;   // rpc('save_checklist', { p_mode, p_checklist, p_upsert_items, p_delete_item_ids })
  deleteChecklist(id: string): Promise<void>;                    // from('checklists').delete().eq('id', id)
  replaceAll(rows: ChecklistWithItemsRow[]): Promise<void>;      // rpc('replace_all_checklists', { p_checklists })
  subscribe(householdId: string, handlers: RemoteChangeHandlers): () => void; // 9.5
}
export interface RemoteChangeHandlers {
  onChecklistChanged(id: string): void;
  onChecklistDeleted(id: string): void;
  onItemChanged(checklistId: string): void;
  onStatus(status: 'subscribed' | 'disconnected'): void;
}
```

- 取得は `from('checklists').select('id, household_id, name, last_reset_at, last_reset_by, created_at, updated_at, items(id, household_id, checklist_id, name, quantity, sort_order, checked_at, checked_by, icon, created_at, updated_at)')` に `.eq('household_id', id).order('created_at').order('id')`（1件は `.eq('id', id).maybeSingle()`）。
- 失敗は `errors.ts` の `RemoteCallError { kind: 'network' | 'server'; code: string | null; message: string }` にして投げる。
  - `network`: `fetch` の `TypeError`（Chrome「Failed to fetch」、Safari「Load failed」）、`navigator.onLine === false`、HTTP ステータス 0
  - `server`: それ以外。PostgREST のエラーの `code`（`P0001` / `23505` など）と `message`（9.4 のコード）を持つ
- `toAppError(e: RemoteCallError, operation)`: `network` → `OfflineError`、`checklist_not_found` → `ChecklistNotFoundError`（ID は呼び出し側で付ける）、それ以外 → `RemoteServiceError`（`cause` に元のエラー）。ゲートウェイ用には `invalid_display_name` → `ValidationError`（field: `displayName`）、`already_in_household` → `AlreadyInHouseholdError` なども変換する。
- `SupabaseChecklistRemoteApi` は supabase-js を呼ぶだけの薄い層にし、単体テストはしない（9.14 の結合テストと実機で確認）。

#### `SupabaseChecklistRepository`（`ChecklistRepository` の実装）

```ts
export class SupabaseChecklistRepository implements ChecklistRepository {
  constructor(api: ChecklistRemoteApi, householdId: HouseholdId, options?: {
    lifecycle?: ResumeEventSource;   // BrowserLifecycle。前面復帰・オンライン復帰
    logger?: Pick<Console, 'warn'>;
    coalesceMs?: number;             // 既定 100（テストでは 0）
  });
}
```

| メソッド | 動き |
|---|---|
| `findAll()` | `api.fetchAll` → `fromRow`（読めない行は飛ばす）→ 作成日時順。結果でキャッシュを丸ごと入れ替え、「一覧を読めた」印を付ける |
| `findById(id)` | 保存中のリスト、または「新しい」リスト（Realtime がつながっていて、読んだ・書いたあとに変更の通知が来ていない）ならキャッシュを返す（通信しない。Q16）。それ以外は `api.fetchOne` → キャッシュを更新（無ければキャッシュから消す） |
| `save(c)` | `diffChecklist(cache.get(id) ?? null, c)` → `null` なら何もしない。**先に**キャッシュを `c` にして `saved` を通知し（楽観的更新、Q16）、`api.saveChecklist` を待つ。失敗したらキャッシュを元に戻して `saved` を通知してから投げる。`checklist_not_found` ならキャッシュから消して `deleted` を通知し、`ChecklistNotFoundError` を投げる。保存中に Realtime の通知が来ていたら、保存の完了後にもう一度 `saved` を通知する（画面に読み直してもらう） |
| `delete(id)` | `api.deleteChecklist` → キャッシュから消して `deleted` を通知 |
| `replaceAll(cs)` | `api.replaceAll` → キャッシュを入れ替えて `replacedAll` を通知。`23505` は `BackupIdConflictError` |
| `subscribe(l)` | 9.5。最初のリスナーでチャンネルと `lifecycle` を購読、最後で解除 |
| `takeSkippedDataReport()` | 常に `null` |

- **キャッシュ**（`Map<ChecklistId, Checklist>`）は「このリポジトリが最後に読んだ・書いた内容」。差分の基準（base）と、オフライン時の表示（9.13）と、DELETE 通知の絞り込みに使う。`ChecklistService.modify` は保存の直前に必ず `findById` で最新を読むので、差分は「この操作で変えた行」だけになる。
- **取得を省く（2026-12-04、Q16）**: Realtime の購読がつながっている間は、相手の変更は必ず通知で届く。そこで読んだ・書いたリストに「新しい」印を付け、そのリストの通知（`saved` / `deleted`。`replacedAll` は全部）が来た・切れた・前面に戻った・購読を閉じたら印を外す。印のあるリストの `findById` は通信しないので、1タップの往復は保存の1回だけになる。保存中のリストの `findById` / `findAll` は保存中の内容を返す（続けてタップしたとき、前のタップの結果に重ねる）。
- **オフラインの読み込み**: `fetchAll` が `network` で失敗したとき、一覧を読めたことがあればキャッシュを返す（なければ `OfflineError('read')`）。`findById` も同様に、キャッシュにあれば返す。書き込みは常に `OfflineError('write')`。
- テスト（`FakeChecklistRemoteApi`: メモリ上の行・呼ばれた payload の記録・通信失敗の切り替え・Realtime 通知を手で起こせる）:
  - 往復: `save` → `findById` で同じ内容（`checkedBy` / `lastResetBy` を含む）
  - 2つのリポジトリ（夫婦の2台）で同じリストの別の持ち物を続けてチェックしても、両方のチェックが残る（差分保存）
  - 相手が削除したリストに保存 → `ChecklistNotFoundError`、`deleted` 通知
  - Realtime の通知の対応表（9.5）どおりに `saved` / `deleted` を出す。キャッシュに無い ID の DELETE は無視。4件以上は `replacedAll` にまとまる
  - `disconnected` → `subscribed` と、`lifecycle` の復帰で `replacedAll`
  - オフライン: 読み込み済みならキャッシュを返す・保存は `OfflineError('write')`、未読み込みなら `OfflineError('read')`
  - 最後のリスナーを外すとチャンネルが閉じる

#### ゲートウェイ
- `SupabaseAuthGateway`（`AuthGateway` の実装）: 依存は `Pick<SupabaseClient['auth'], 'getSession' | 'signInWithOtp' | 'verifyOtp' | 'signOut' | 'onAuthStateChange'>`（テストでは偽物を渡す）。
  - `sendCode`: `signInWithOtp({ email, options: { shouldCreateUser: true } })`。エラーのステータス 429 / コード `over_email_send_rate_limit` → `OtpRateLimitError`。コード `signup_disabled` / `otp_disabled` / `user_not_found`（Supabase で新規登録を止めていて、まだ登録されていないアドレス）→ `UnregisteredEmailError`（「このメールアドレスは登録されていません。…」）。`shouldCreateUser` は `true` のまま（新規登録できるかは Supabase の設定「Allow new users to sign up」で決める。setup 手順で2人のログイン後に止める）
  - `verifyCode`: `verifyOtp({ email, token, type: 'email' })`。コード `otp_expired` / ステータス 400・403 → `InvalidOtpCodeError`
  - `signOut`: `signOut({ scope: 'local' })`
  - `onAuthStateChange` の `SIGNED_IN` / `TOKEN_REFRESHED` / `USER_UPDATED` → `signedIn`、`SIGNED_OUT` → `signedOut`、`INITIAL_SESSION` は `restoreSession` の結果と同じ
- `SupabaseHouseholdGateway`（`HouseholdGateway` の実装）: 依存は `Pick<SupabaseClient, 'rpc' | 'channel' | 'removeChannel'>`。RPC の戻り値（スネークケースの JSON）を `Membership` / `Member` / `Invite` に変える。`join_household` の `status` が `invalid_invite` → `InvalidInviteCodeError`、`too_many_attempts` → `TooManyJoinAttemptsError`。`importChecklists` は `SupabaseRowMapper.toChecklistWithItemsRow` で変換して `import_checklists` を呼ぶ。
- `BrowserLifecycle`（`ResumeEventSource` の実装）: `visibilitychange`（visible）・`pageshow`・`online` を2秒以内は1回にまとめて通知。インターフェース `export interface ResumeEventSource { onResume(listener: () => void): () => void }` も同じファイルに置く（インフラ層の中だけで使う）。
- `BrowserConnectionStatus`（`ConnectionStatusSource` の実装）: `navigator.onLine` と `online` / `offline` イベント。
- `LocalUploadStateStorage`（`LocalUploadStateStore` の実装）: キー `mochimono-check:local-upload:<ユーザー ID>`（アカウントごと）、値 `{"status":"done","at":"<ISO>"}`。読めなければ `{ status: 'none' }`。`load(userId)` / `save(userId, state)`。当初はキー `mochimono-check:local-upload`（端末で1つ）だったが、同じ端末で別のアカウントが世帯を作ったときに案内が出なかったため、アカウントごとに分けた。古いキーは読まない（案内がもう一度出ることがあるが、移しても同じ ID は飛ばすので害はない）。
- `TextShareGateway`: `copy(text)`（`navigator.clipboard.writeText`）、`share(text)`（`navigator.share({ text })`、使えなければ `'unsupported'` を返し、UI はコピーだけ出す）。

#### 実装で決めた細部（9.16 ステップ5）
- 未検証の JSON から値を取り出す補助関数は `infrastructure/serialization/fieldReaders.ts` にまとめ、`ChecklistMapper` と `SupabaseRowMapper` で共用する。
- `supabase/request.ts`（`request(run)`: 結果の `error` と投げられた例外を `RemoteCallError` にする。`navigator.onLine === false` なら通信せずに `network` で失敗させる。GET は supabase-js が数回再試行して待たされるため）と `supabase/realtime.ts`（`subscribePostgresChanges(client, topic, bindings, onStatus)`: `SUBSCRIBED` → `subscribed`、それ以外 → `disconnected`。解除後の通知は呼ばない）を、リポジトリの通信部分とゲートウェイで共用する。
- `SupabaseChecklistRemoteApi` も RPC の引数と Realtime の対応表（9.5）だけは、`src/testing/FakeSupabaseClient.ts`（`rpc` / `channel` / `removeChannel` の偽物）で単体テストする。
- `SupabaseChecklistRepository`:
  - チャンネルは最後のリスナーが外れてから `closeDelayMs`（既定 5000ms）たってから閉じる。画面の切り替えでは前の画面の購読解除→次の画面の購読が続くので、そのたびに開き直して通知を取りこぼさないため。
  - Realtime の DELETE 通知ではキャッシュから消さない（通知を出すだけ）。消すと、その直後の保存が差分の基準なし＝`upsert` になり、相手が消したリストを復活させてしまう。キャッシュに残しておけば `update` / `items_only` で `checklist_not_found` になる。
  - オフラインの `findById` はキャッシュにあれば返し、無ければ `OfflineError('read')`（一覧を読めていても `null` にはしない。相手が作ったばかりのリストかもしれないため）。
  - 最初の `SUBSCRIBED` では取り直さない。`disconnected` の後の `SUBSCRIBED` だけ `replacedAll`。
- `SupabaseAuthGateway`:
  - `INITIAL_SESSION` は通知しない。supabase-js は通信できずにトークンを更新できなかったときも `INITIAL_SESSION`（session = null）を出し、ログアウトと見分けられないため。起動時の状態は `restoreSession()` で決める。
  - `restoreSession()`: `getSession()` のエラーが通信の失敗（`AuthRetryableFetchError` のステータス 0）なら `OfflineError('read')` を投げる（E1 から再試行できる。セッションは端末に残っている）。それ以外のエラー（更新の拒否など）は `signedOut`。
  - `restoreSession()` の待ち時間は 8 秒まで（`restoreTimeoutMs`）。期限切れのトークンをサーバーに届かず更新できないとき、supabase-js は約30秒再試行してから失敗するので、それを待たずに `OfflineError('read')` にして E1 を出す。後で更新できれば `TOKEN_REFRESHED`（`signedIn`）の通知で `SharedSessionController` が所属の確認に進む。
  - `sendCode` / `verifyCode` の通信の失敗は `OfflineError('write')`（文言は「オフラインのため保存できませんでした」になるので、ログイン画面では必要なら画面側で言い換える）。429 または `code` に `rate_limit` を含むもの（`over_email_send_rate_limit` / `over_request_rate_limit`）は `OtpRateLimitError`。`verifyCode` の `otp_expired`・400・403 は `InvalidOtpCodeError`。それ以外は `RemoteServiceError`。
  - `signOut()` は supabase-js の `signOut({ scope: 'local' })` が通信の前に端末のセッションを消すので、エラーは無視する。
- `SupabaseHouseholdGateway`:
  - RPC の業務エラーは `toAppError` で変換する（`invalid_display_name` は `ValidationError('表示名は1〜10文字で入力してください', 'displayName')`）。戻り値の形が違えば `RemoteServiceError`。`listMembers` の読めない行は読み飛ばして警告する。
  - `importChecklists` の行の `household_id` には、最後に分かった自分の世帯 ID（`getMyMembership` / `createHousehold` / `joinHousehold` の結果。無ければ `get_my_membership` を呼ぶ）を入れる。サーバーは自分の世帯で上書きするが、`jsonb_populate_recordset` が uuid として読める値でないと失敗するため。
  - `subscribeMembers` のチャンネルは `household-members:<householdId>`（リストの `household:<householdId>` とは別）。つながり直したときもリスナーを呼ぶ（切れている間の変更を読み直す）。
- `TextShareGateway` は `copy` / `share` に加えて `canShare()`（「LINE などで送る」ボタンを出すか）を持つ。`share` は利用者が閉じたら `'cancelled'`。
- `LocalUploadStateStorage.save({ status: 'none' })` は `{"status":"none"}` を書く（`removeItem` を使わず、第1段階と同じ `getItem` / `setItem` だけの保存先で動くように）。保存できなくても（容量制限など）投げずに警告だけにする（取り込み自体は成功しているため）。

### 9.10 モードの切り替えと組み立て（`composition.ts`）

```ts
export type AppRuntime =
  | { mode: 'local'; services: Services }
  | { mode: 'shared'; shared: SharedRuntime };

export interface SharedRuntime {   // 実装は src/compositionShared.ts（下の「実装で決めた細部」）
  session: SharedSessionController;
  auth: AuthService;
  household: HouseholdService;
  connection: ConnectionStatusSource;
  share: TextShareGateway;
  /** 所属が決まったら、その世帯用のサービスを作る（ChecklistService などは Services と同じ形） */
  createHouseholdServices(membership: Membership): Services;
}

export interface CreateAppRuntimeOptions extends CreateServicesOptions {
  supabase: SupabaseConfig | null;      // main.tsx で readSupabaseConfig(import.meta.env) を渡す
}
export function createAppRuntime(options: CreateAppRuntimeOptions): Promise<AppRuntime>; // 共有モードは動的 import
```

- `supabase` が `null` → `{ mode: 'local', services: createServices(options) }`。**第1段階と完全に同じ**（`createServices` は変えない。テスト・開発はこちら）。
- `supabase` がある → 共有モード。
  - `createSupabaseClient` → `SupabaseAuthGateway` / `SupabaseHouseholdGateway` / `SupabaseChecklistRemoteApi`
  - `HouseholdService` には、この端末の `LocalStorageChecklistRepository`（第1段階と同じキー。読むだけ）を渡す
  - `createHouseholdServices(membership)`: `SupabaseChecklistRepository(api, membership.householdId, { lifecycle })` と新しい `SerialExecutor` で `ChecklistService(repo, clock, ids, serial, new FixedCurrentMemberProvider(membership.member.id))` と `BackupService(repo, clock, serializer, serial)` を作る
- `Services` に `shared?: { membership: Membership; household: HouseholdService; auth: AuthService; session: SharedSessionController; connection: ConnectionStatusSource; share: TextShareGateway }` を足す。ローカルモードでは `undefined`。UI は `useServices().shared` の有無で共有モードの表示を出し分ける。
- `main.tsx`: `const runtime = createAppRuntime({ supabase: readSupabaseConfig(import.meta.env) })` → `<App runtime={runtime} />`。`App` は `local` なら今のまま、`shared` なら `<SharedAppGate shared={runtime.shared}>` の中で `ServiceProvider` と `RouterProvider` を描画する。
- 開発で共有モードを試すときは `.env.local` に2つの変数を書く（`.gitignore` に `.env*.local` を追加）。書かなければローカルモード。
- `composition.test.ts` に追加: `supabase: null` ならローカルモード、設定があれば共有モード（偽の URL で作るだけ。通信はしない）。`readSupabaseConfig` のテスト: 両方あり・両方なし・空文字・片方だけ（エラー）。

#### 実装で決めた細部（9.16 ステップ6）
- **`createAppRuntime` は非同期**（`Promise<AppRuntime>`）。共有モードの組み立ては `src/compositionShared.ts` の `createSharedRuntime(options)` に分け、`createAppRuntime` から動的 `import()` で読む。supabase-js（約240kB）を別のチャンクにして、ローカルモードでは読み込まない（ビルドの「500kB を超えるチャンク」の警告も出ない）。`main.tsx` は `createAppRuntime(...).then(...)` で描画し、共有モードなら `runtime.shared.session.start()` を1回だけ呼ぶ（StrictMode の二重実行を避けるため React の外で呼ぶ）。
- `Services.shared` の型は `SharedServices`（`membership` / `household` / `auth` / `session` / `connection` / `share`）。`membership` はサービスを作ったときの値なので、表示名の最新は `session` の状態（`updateMembership` 後）か `household.listMembers()` で読む。
- `CreateAppRuntimeOptions` には差し替え用（テスト）に `lifecycle` / `connection` / `share` / `uploadState` も足した。既定はブラウザの実装。
- `App` は `runtime` を受け取り、`local` なら今までどおり、`shared` なら `SharedAppGate`（`src/ui/shared/SharedAppGate.tsx`）を描画する。ゲートは `useSharedSessionState(session)`（`useSyncExternalStore`）で状態を読み、状態ごとの画面を `GateScreens`（`Starting` / `SignedOut` / `NeedsHousehold` / `StartupError` / `LocalUpload`）から出す。ステップ6では仮の画面だったが、ステップ7・9 で本物に差し替えた（9.12「実装で決めた細部」）。`ready` では所属（世帯 ID・メンバー ID）ごとに1回だけ `createHouseholdServices` を呼び（`key` で作り直す）、`ServiceProvider` と `RouterProvider` を描画する。`error` の間は `connection` が `online` になったら自動で `retry()` する。
- 型 `ImportMetaEnv` に2つの変数を `src/vite-env.d.ts` で宣言する。
- `vite.config.ts` でも、本番ビルド（`vite build`）のときに2つの変数の片方だけが設定されていればエラーにする（CI の確認と同じ。手元のビルドでも気づけるように）。

### 9.11 第1段階のデータの引き継ぎ

- 共有モードに切り替わっても、この端末の localStorage（`mochimono-check:v1`）は**読むだけで書き換えない・消さない**。
- 世帯を**作った直後**（`justCreated`）に、ローカルにリストがあり、ログインしているアカウントの `LocalUploadState` が `none` なら M1「この端末のリストを共有に移しますか？」を1回だけ出す。
  - 「移す」→ `uploadLocalChecklists()`（RPC `import_checklists`）。成功したら `done` を記録して一覧へ。失敗したら何も記録せず、エラーと「もう一度」を出す（ローカルは元のまま）
  - 「移さない」→ `dismissed` を記録して一覧へ
- 招待で参加した人には自動では出さない。どちらの人も、ローカルにリストが残っていればアプリ設定（S5）の「この端末のリストを共有に移す（n件）」からいつでも移せる（Safari 本体とホーム画面版の両方にデータがある場合など）。同じ ID のリストは飛ばすので、2回押しても重複しない。結果は「3件を共有に移しました」（飛ばした分があれば「（2件はすでに共有済みでした）」を添える）。
- 移したリストの `checkedBy` / `lastResetBy` は `null`（記録なし）。チェック状態・最終チェック日時はそのまま引き継ぐ。
- 共有をやめたくなったら GitHub の Variables を消して再デプロイすればローカルモードに戻り、手元の localStorage のデータ（移す前の状態）が見える（supabase-setup.md の「元に戻すには」）。

### 9.12 UI

#### 画面の追加

| # | 画面 | 場所 | 主な内容 |
|---|---|---|---|
| A1 | ログイン（メール） | ゲート | 「メールアドレスに6桁のコードを送ります。パスワードは不要です」。入力欄（`type="email"` `autoComplete="email"` `inputMode="email"`）。下部の固定バーに「コードを送る」 |
| A2 | ログイン（コード） | ゲート | 「◯◯@example.com に届いた6桁のコードを入力してください」。入力欄（`inputMode="numeric"` `autoComplete="one-time-code"` `pattern="[0-9]*"`、`maxLength` は付けない＝空白入りの貼り付けも受けて正規化）。6桁そろったら自動で確認。「ログイン」、「コードを再送する」（送信後60秒は無効表示で残り秒数）、「メールアドレスを変える」 |
| H1 | 世帯の準備 | ゲート | 「家族とリストを共有するための“世帯”を用意します」。大きなボタン2つ「新しく世帯を作る」「招待コードで参加する」。下に小さく「ログアウト」 |
| H2 | 世帯を作る | ゲート | 表示名（placeholder「パパ」、説明「チェックした人として表示される名前です」）→「作る」 |
| H3 | 招待コードで参加 | ゲート | 招待コード（placeholder「K7Q-4MZ」、`autoCapitalize="characters"` `autoComplete="off"` `autoCorrect="off"`）、表示名 →「参加する」 |
| M1 | 共有に移す確認 | ゲート | 「この端末のリスト（3件）を共有に移しますか？」「移したあとも、この端末のデータは消えません」。「移す」「移さない」 |
| E1 | 起動エラー | ゲート | 「オフラインのため読み込めませんでした」＋「再読み込み」。`online` イベントで自動で再試行 |
| S5 | アプリ設定（追加） | `#/settings` | 共有モードのみ: 「世帯」（メンバー一覧「パパ（あなた）」「ママ」、「表示名を変える」→D4、「招待コードを発行」→S6）、「この端末のリストを共有に移す（n件）」（ローカルにあるときだけ）、「アカウント」（メールアドレス、「ログアウト」→確認ダイアログ）。「データの保存について」の文を「リストは世帯のメンバーと共有され、インターネット上（Supabase）に保存されます」に替える。バックアップは両モードで残す |
| S6 | 招待コード | `#/settings/invite` | 「コードを発行する」ボタン（開いただけでは発行しない。前のコードが無効になるため）。発行後は大きく等幅で `K7Q-4MZ`、「有効期限：明日 7:30 まで・1回だけ使えます」、「コピー」「LINE などで送る」（`share` の文面: 「持ち物チェックの招待コード：K7Q-4MZ（24時間有効）\nhttps://<user>.github.io/mochimono-check/」）、「新しいコードを発行」 |
| D4 | 表示名の変更 | S5 上のシート | 表示名 →「保存」 |

- ゲート（A1〜E1）はルーターの外で `SharedAppGate` が `SharedSessionState` に応じて出し分ける（URL は変えない。ログイン後は開いていたハッシュの画面がそのまま出る）。各画面は第1段階と同じ部品（`PageHeader` / `TextField` / `BottomActionBar`）で作り、主要ボタンは下部の固定バーに置く。
- ログアウトの確認: 「ログアウトしますか？」「もう一度使うときは、メールに届くコードでログインします」。
- バックアップ復元の確認文は、共有モードでは世帯のものが置き換わることと「パートナーの端末にも反映されます」を入れる（文言は 5.21）。

#### 実装で決めた細部（9.16 ステップ7: ゲート）
- ゲートはルーターの外なので、`PageHeader` の戻るボタンは `back: { onBack, label }`（前の手順に戻る）も受け取れるようにした（アプリ本体は今までどおり `{ parent, label }`）。各画面は `GatePage`（`PageHeader`＋`main.page__content`＋`BottomActionBar`）で作り、送信ボタンは下部の固定バーに置いて `form` 属性でフォームと結ぶ。
- `TextField` に `type` / `inputMode` / `autoComplete` / `autoCapitalize` / `autoCorrect` / `spellCheck` / `pattern` / `enterKeyHint` / `hint`（入力欄の下の説明）/ `variant="code"`（大きく等幅）を任意で足した。省略時は第1段階と同じ属性になる（ローカルモードの見た目は変わらない。Playwright で S1〜S3・S5 のスクリーンショットが第1段階と1画素も違わないことを確認）。
- A1・A2 の画面の切り替え（メール→コード→メールを変える）は `LoginFlow` の状態、H1〜H3 は `HouseholdSetup` の状態で持つ（`SharedSessionState` は変えない）。
- A2: 6桁そろったかは、ドメインの `isCompleteOtpCode(input)`（`OtpCode.ts`。`parseOtpCode` が通るか）で判定し、そろった瞬間に1回だけ自動で確かめる（失敗したら、入力を変えてそろい直すか「ログイン」で再試行）。再送の待ち時間は `resendRemainingSeconds(sentAt, now)`（`ui/format/resendCooldown.ts`、60秒）で、ボタンに「コードを再送する（42秒後）」と出す。
- `sendCode` / `verifyCode` の `OfflineError` は「保存できませんでした」になるので、`loginErrorMessage(error, 'send' | 'verify')` で「オフラインのためコードを送れませんでした（確かめられませんでした）。インターネットにつながっているか確かめてください」に言い換える。
- H1 の「ログアウト」は確認ダイアログを出さない（失うものがなく、すぐにログインし直せるため）。
- M1（`LocalUploadPrompt`）は `ready` かつ `justCreated` のときに `GateScreens.LocalUpload` として出す。開くと `localUploadOffer()` を読み、`null`（ローカルに無い・移した・断った）なら何も出さずに `finishLocalUpload()`。「移す」が成功したら結果は出さずにそのまま一覧へ（移したリストが一覧に並ぶ）。失敗したらエラーを出し、ボタンを「もう一度」にする。
- E1 には「インターネットにつながると、自動でもう一度読み込みます」を添える。

#### 「誰が」の表示
- `useMemberNames(): ReadonlyMap<MemberId, string> | null`（`ui/hooks`）: 共有モードでは `household.listMembers()` を読み、`subscribeMembers` と前面復帰で読み直す。ローカルモードでは `null`。
- チェック画面（S2）の上部:
  - `LastCheckedLabel` に `memberName={名前 ?? null}` を渡す →「最終チェック：今日 7:30（パパ）」（部品は第1段階で用意済み）
  - `LastResetLabel`（新規）→「リセット：今日 6:50（ママ）」。共有モードで `lastReset()` があるときだけ出す
- 持ち物の行: `ItemRow` に任意の `caption?: string` を足し、ラベルの下に小さく表示（読み上げは「着替え ×3、7:30 パパ」）。共有モードでチェック済みのときだけ `formatCheckCaption(checkOf(id).at, now, 名前)` を渡す。
  - `formatCheckCaption(at, now, name: string | null)`: 今日なら「7:30 パパ」、それ以外は `formatRelativeDateTime` の結果に名前を付ける「昨日 21:10 ママ」「11/25 8:00 ママ」。名前が `null`（記録なし・メンバー不明）なら日時だけ。
- リスト一覧（S1）のカード: `LastCheckedLabel`（compact）に名前を渡す。
- 名前が引けない ID（退会したメンバーなど）は名前を省略する。

#### 実装で決めた細部（9.16 ステップ8: 誰がの表示）
- メンバー一覧は画面ごとに読まず、`MembersProvider`（`ui/shared`。`App` の `MainApp` が共有モードのときだけ `RouterProvider` を包む）が `useMembersLoader` で1か所で読み、`MembersContext` で配る。`useMemberNames()` はそこから `Map` を作るだけ。`useMembers()` は `{ members, reload }`（設定画面の一覧・表示名の変更後の読み直し）。読めなかったとき（オフラインなど）は前の一覧のまま。ローカルモードは Context の既定値（`members: null`）なので名前は出ない。
- ID から名前を引くのは `memberNameOf(names, by)`（`formatCheckCaption.ts`）。記録なし・引けない ID・ローカルモードは `null`（名前を省略）。
- 「誰が」の表示（`memberName` / `LastResetLabel` / `ItemRow` の `caption`）は `useServices().shared` があるときだけ渡す。`ItemRow` は `caption` が無ければ第1段階と同じ DOM を描く（あるときだけラベルと caption を縦に並べる。caption には取り消し線を付けない）。読み上げは間に visually-hidden の「、」を入れて「着替え ×3、7:30 パパ」。
- `ConnectionBanner` は `RootLayout` が置くが、表示場所は各画面のヘッダーの直下（`PageHeaderBannerContext` で `PageHeader` に渡し、`position: sticky` でヘッダーの下に固定）。`RootLayout` の先頭に置くと、ヘッダーの safe-area の余白と二重になり、スクロールするとヘッダーに隠れるため。ローカルモードでは Context が `null` で何も描かない。
- `errorMessage` は ステップ3で `UserFacingError` に対応済み（変更なし）。
- リストの画面（S2〜S4）の操作が `ChecklistNotFoundError` で失敗したら、`useLeaveOnListNotFound()` で一覧へ置き換える（エラーは出さない）。`ChecklistService` は保存の前に `findById` で読み直すので、相手が消したリストは保存の前に「無い」と分かり、その場合リポジトリの `deleted` 通知（9.9）は出ないため。

#### 実装で決めた細部（9.16 ステップ9: 設定）
- S5 の共有モードの項目は `SharedSettingsSections.tsx`（`HouseholdSection` / `LocalUploadSection` / `AccountSection`）。「世帯」のカードは、メンバー一覧（代表の行に「代表」の印。自分が代表なら自分以外の行に「外す」、Q18）→代表についての一文→「表示名を変える」→「招待コードを発行」→「世帯から抜ける」（赤枠。2026-12-04 追加、Q17）。外す・抜けるは確認ダイアログ（抜けるとき最後の1人なら、ダイアログ内に「あなたが世帯の最後の1人のため、抜けられません」）。抜けた・外された（`SharedSessionController` が ready の間メンバーの変更を購読し、通知で所属を確かめ直す）ら H1 に戻り、上に「世帯から抜けました。」／「世帯から外されました。」を出す。並びは「世帯」→「この端末のリストを共有に移す」→「効果音」（4.6、2026-11-29 追加）→バックアップ2つ→「データの保存について」→「アカウント」（ログアウトは一番下）。ローカルモードは第1段階の並びの先頭に「効果音」が加わるだけ。
- 「世帯」のメンバー一覧は `useMembers()`。自分には「あなた」のバッジを付け、自分の表示名は `session` の状態（`updateMembership` 後の最新）から出す。一覧を読めていない間は自分だけを出す。
- D4 で保存したら `household.renameMe` → `session.updateMembership(member)` → `useMembers().reload()`、「表示名を「◯◯」に変えました」。
- 「この端末のリストを共有に移す」の結果の文言は `uploadResultMessage`: 「3件のリストを共有に移しました」「1件のリストを共有に移しました（2件はすでに共有済みでした）」、全部飛ばしたら「3件のリストはすべて共有済みでした」。ローカルは消さないので、移したあとも項目は残る（2回押しても重複しない）。
- 共有モードでは「バックアップから復元する」の説明も世帯のものを置き換えると分かる文にする（5.21。確認ダイアログにはファイル名を添える）。
- ログアウトは確認ダイアログのあと、一覧（`#/`）に置き換えてから `auth.signOut()`（次にログインしたときは一覧から始まる）。
- S6: 「コピー」は表示用のコード（`K7Q-4MZ`）だけをコピーする（相手はそのまま貼り付けられる。`parseInviteCode` がハイフンを除く）。「LINE などで送る」は `share.canShare()` のときだけ出し、文面は `inviteShareText(code, アプリの URL)`。URL は `new URL(import.meta.env.BASE_URL, location.origin)`。有効期限は `formatInviteExpiry`（「今日 / 明日 7:30」、それ以降は日付）。「新しいコードを発行」の下に「新しく発行すると、前のコードは使えなくなります」。ローカルモードで `#/settings/invite` を開いたらアプリの設定へ置き換える。

#### オフライン・エラーの表示
- `ConnectionBanner`（`RootLayout` の先頭、共有モードのみ）: `connection` が `offline` の間「オフラインです。最後に読み込んだ内容を表示しています（変更は保存できません）」（`role="status"`）。
- 操作の失敗は今までどおり各画面のエラー表示（`errorMessage`）に出る。オフラインなら「オフラインのため保存できませんでした」。

### 9.13 エラーとオフラインのまとめ

| 状況 | 動き | 表示 |
|---|---|---|
| オフラインでチェック・編集 | `OfflineError('write')`。何も変わらない | 「オフラインのため保存できませんでした」 |
| オフラインで画面を開く（読み込み済み） | キャッシュを表示 | バナー「オフラインです…」 |
| オフラインで起動 | 所属を読めない | E1「オフラインのため読み込めませんでした」＋再読み込み |
| 相手が削除したリストを操作 | `ChecklistNotFoundError`。`deleted` 通知（保存で `checklist_not_found`）か、操作の失敗（`ChecklistService` の読み直しで無い）を `useLeaveOnListNotFound` が受けて一覧へ戻る | （一覧に戻る） |
| ログインの期限切れ・更新失敗 | `signedOut` | A1 |
| サーバーの想定外のエラー | `RemoteServiceError` | 「通信でエラーが起きました。時間をおいてもう一度お試しください」 |

- チェック・編集は**タップ直後に画面に反映する（楽観的更新、2026-12-04 変更。8.2 Q16）**。リポジトリがキャッシュを先に変えて `saved` を通知し、保存に失敗したら元に戻して通知し直す。エラーの表示は上の表のとおり（オフラインなら「オフラインのため保存できませんでした」）で、表示はタップ前に戻る。

### 9.14 テスト方針

- **ドメイン・アプリケーション**: これまでどおり Vitest。9.6〜9.8 のケース。アプリケーション層は `InMemoryChecklistRepository`・固定の Clock / IdGenerator・`FakeAuthGateway` / `FakeHouseholdGateway`（`src/testing/`）で書く。
- **インフラ**: `SupabaseRowMapper`（往復変換・壊れた行）、`checklistDiff`、`errors.ts`（`TypeError: Load failed` → network など）、`SupabaseChecklistRepository`（`FakeChecklistRemoteApi`）、`SupabaseAuthGateway` / `SupabaseHouseholdGateway`（supabase-js の `auth` / `rpc` の形をまねた偽物）、`LocalUploadStateStorage`。**`npm test` は実際の Supabase に接続しない**。
- **SQL・RLS**: pgTAP で `supabase/tests/*.test.sql` を書き、Supabase CLI のローカル環境（Docker が必要）で実行する。

```
npx supabase start        # ローカルの Postgres・Auth・Realtime を Docker で起動（初回は数分）
npx supabase db reset     # migrations を最初から適用
npx supabase test db      # supabase/tests の pgTAP を実行
```

  - ユーザーの切り替えは各テスト内で `insert into auth.users (id, email) …` してから `set local role authenticated; select set_config('request.jwt.claims', json_build_object('sub', '<uuid>', 'role', 'authenticated')::text, true);`。
  - 確認すること: 他の世帯のリスト・持ち物・メンバーが見えない／書けない（select / insert / update / delete・`save_checklist`・`replace_all_checklists`）、未ログイン（`anon`）は何もできない、`household_invites` を直接読めない、世帯の作成（2回目は `already_in_household`）、招待（期限切れ・使用済み・発行し直した古いコードは `invalid_invite`、11回目は `too_many_attempts`、自分ひとり・0件の世帯からは移れる・リストがあれば移れない）、`save_checklist` の3つのモード（`update` / `items_only` で無いリストは `checklist_not_found`、削除と追加が1トランザクション、途中の CHECK 違反で全部巻き戻る）、`checked_by` に他の世帯のメンバーを入れると `null` になる、`replace_all_checklists` の途中失敗で元のまま、`import_checklists` の2回目は全部 `skipped`。
  - CI: `.github/workflows/db-test.yml` を追加し、`supabase/**` が変わったときに `supabase/setup-cli@v1` → `supabase db start` → `supabase test db` を実行する（GitHub の ubuntu ランナーは Docker が使える）。
  - Docker が使えない環境では `supabase/tests/local-shim/run.sh` で流す。使い捨てのクラスタに、`auth.users` / `auth.uid()` / `anon` / `authenticated` / `service_role` / public の既定の権限 / `supabase_realtime` の代用品（`shim.psql`）→ migrations を適用し、`pg_prove` で全テストを実行する（必要なもの・使い方は `supabase/tests/local-shim/README.md`）。代用品なので最終確認は CI の `supabase test db`。
  - テストの補助関数（`tests` スキーマ）は各テストファイルの中で作り、ファイルの最後の `rollback` で消える。`supabase test db` はファイルごとに別のトランザクションで流すため、補助関数は各ファイルに同じものを書く。
  - 並べた結果を比べるときは `order by … collate "C"` にする（Supabase とローカルで既定の照合順序が違っても結果が変わらないように）。
  - 参考: 9.3〜9.5 の SQL は、実装時に `local-shim/run.sh`（素の Postgres 16）で pgTAP 225件が通ることを確認した。設計時にも素の Postgres 16（`auth.users` / `auth.uid()` / `anon` / `authenticated` / `supabase_realtime` を仮に作ったもの）で適用でき、世帯の作成・招待・参加、RLS による他の世帯の遮断、`save_checklist` の3モード（無いリストは `checklist_not_found`、CHECK 違反で全部巻き戻る）、`import_checklists` の2回目が全件 `skipped`、`replace_all_checklists` の失敗で元のまま、を確認済み。Supabase 本体での確認は pgTAP で行う。
- **結合テスト（任意）**: `src/infrastructure/supabase/SupabaseChecklistRemoteApi.integration.test.ts`。環境変数 `SUPABASE_TEST_URL` / `SUPABASE_TEST_ANON_KEY` があるときだけ実行（`describe.skipIf`）。ローカルの Supabase に2ユーザーでログインし、保存・取得・Realtime の通知を確かめる（ローカルのメール受信箱 Mailpit `http://127.0.0.1:54324` を使わず、`supabase.auth.signUp` ＋ `config.toml` の `enable_confirmations = false` で作る）。
- **画面の確認（開発専用の偽物の共有モード）**: Supabase なしで共有モードの画面（ゲート・誰がの表示・設定）を確かめるため、`src/dev/fakeSharedRuntime.ts` を置く。`VITE_FAKE_SHARED=1 npm run dev` のときだけ `main.tsx` が動的 `import()` で読み、`SharedRuntime` を `src/testing/` の偽物（`FakeAuthGateway`・`FakeHouseholdGateway` を継承した取り込み付きの偽物・`FakeChecklistRemoteApi`＋本物の `SupabaseChecklistRepository`）で組み立てる。
  - 条件は `import.meta.env.DEV && import.meta.env.VITE_FAKE_SHARED === '1'`。本番ビルドでは `DEV` が `false` に置き換わって分岐ごと消えるので、偽物は本番の成果物に入らない（`npm run build` の `dist` に含まれないことを確認済み）。
  - ログインはどのメールアドレスでもコード `123456`。招待コード `K7Q-4MZ` で「パパ」の世帯（リスト「保育園」入り）に参加できる。ブラウザの offline（DevTools・Playwright の `setOffline`）で通信が全部失敗する。データはメモリだけで、再読み込みで最初に戻る。
  - `window.__fakeShared` でパートナーの操作をまねる: `addPartner(name)`・`partnerToggle(itemName)`・`partnerReset(listName)`・`partnerDeleteList(listName, { notify })`（`notify: false` は Realtime の通知を取りこぼした状態）。
  - そのため `FakeHouseholdGateway` に `seedMember(householdId, name)`・`membersOf(householdId)` を足し、`membership` を `protected` にした。
- **利用者が実機で確認すること**（自動テストでは確かめられない）:
  1. iPhone のホーム画面版で、メールのコードがキーボード上に候補表示され、タップで入力できる
  2. ホーム画面版を閉じて開き直してもログインしたまま（数日後も）
  3. 2台（夫婦）で同じリストを開き、片方のチェックが数秒以内にもう片方に出る。名前「（パパ）」「7:30 パパ」が正しい
  4. 片方をバックグラウンドにして、もう片方でチェック → 前面に戻すと反映されている
  5. 機内モードでチェック →「オフラインのため保存できませんでした」、表示は残る。機内モードを切ると元に戻る
  6. 招待コードの発行 → LINE で送る → 相手が参加できる。同じコードは2回使えない
  7. 「この端末のリストを共有に移す」で第1段階のリストが全部移る。移した後もチェック状態・最終チェック日時が同じ
  8. チェックの反応の速さ（遅く感じるか。8.2 Q16）

### 9.15 デプロイと設定

- `.github/workflows/deploy.yml` の build ジョブに次を足す（Variables が未設定なら空文字になり、ローカルモードでビルドされる）。

```yaml
      - name: Check Supabase variables
        env:
          URL: ${{ vars.VITE_SUPABASE_URL }}
          KEY: ${{ vars.VITE_SUPABASE_ANON_KEY }}
        run: |
          if [ -n "$URL$KEY" ] && { [ -z "$URL" ] || [ -z "$KEY" ]; }; then
            echo "::error::VITE_SUPABASE_URL と VITE_SUPABASE_ANON_KEY は両方設定してください"; exit 1
          fi
      - run: npm run build
        env:
          VITE_SUPABASE_URL: ${{ vars.VITE_SUPABASE_URL }}
          VITE_SUPABASE_ANON_KEY: ${{ vars.VITE_SUPABASE_ANON_KEY }}
```

- `npm test` / `npm run lint` のステップには渡さない（テストはローカルモードと偽物だけで動く）。
- 値は Secrets ではなく **Variables** に入れる。anon key は公開してよい鍵で、どのみちビルドした JS に入って誰でも見られるため（守りは RLS）。
- マイグレーションの適用は CI では行わず、利用者が手で行う（SQL Editor に貼る、または `npx supabase db push`）。順番は「マイグレーション適用 → Auth 設定 → Variables 登録 → 再デプロイ」。手順は [`docs/supabase-setup.md`](./supabase-setup.md)。
- 夫婦2人が一度ずつログインしたら、Supabase の **Allow new users to sign up** をオフにする（[`docs/supabase-setup.md`](./supabase-setup.md) 手順10。8.1）。
- Service Worker は Supabase への通信をキャッシュしない（`workbox.globPatterns` はビルド成果物だけ。変更不要）。

#### 一時停止の防止（`keepalive.yml`）

Supabase の無料プランは、1週間ほど通信がないとプロジェクトが一時停止（Paused）する。長期休みなどでアプリを使わない期間があっても止まらないよう、GitHub Actions から定期的に通信する。

- マイグレーション `20261128000600_keepalive.sql` で `public.keepalive() returns boolean`（`select true` を返すだけ、`SECURITY INVOKER`・`stable`）を作り、`anon` と `authenticated` に実行を許す。テーブルには触れず、何のデータも返さない。anon に許すのはこの関数の実行だけ（テーブルの権限は変えない）。
- `.github/workflows/keepalive.yml`: `schedule`（2日おき、UTC 03:17）と `workflow_dispatch`。Variables の `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` を使い、`POST {URL}/rest/v1/rpc/keepalive` を `apikey` ヘッダー付きで呼ぶ（鍵が JWT 形式の anon key なら `Authorization: Bearer` も付ける。`sb_publishable_` の鍵は `apikey` だけ）。
  - Variables が未設定（ローカルモードのまま）なら何もせず成功で終わる。
  - 応答が 2xx でなければ失敗にする。プロジェクトがすでに一時停止している・鍵が違うなどのとき、GitHub から失敗のメールが届いて気づける。
- GitHub は、公開リポジトリに60日間コミットなどの動きがないと、定期実行のワークフローを自動で無効にする（その前にメールが届く）。利用者は普段リポジトリを触らないため、同じワークフローの別ジョブ `stay-enabled` が2日おきに `PUT /repos/{owner}/{repo}/actions/workflows/keepalive.yml/enable`（`GITHUB_TOKEN`、`permissions: actions: write`）を呼び、60日の数え直しをさせる（広く使われている方法だが GitHub の仕様に依存する）。
  - Supabase の Variables が未設定でもこのジョブは動く。Supabase への通信（`ping` ジョブ）が失敗しても影響しない。
  - 効かなくなった場合も、無効にされる前に GitHub からメールが届くので、Actions の画面で **Enable workflow** を押せば戻る。手順は [`docs/supabase-setup.md`](./supabase-setup.md)。
- pgTAP（`supabase/tests/06_keepalive.test.sql`）で、anon が実行できること・true を返すこと・anon のテーブル権限が増えていないことを確かめる。

### 9.16 実装の順番（第2段階）

7章と同じく、各ステップで「動く／テストが通る」状態にしてコミットする。ステップ1〜6は Variables を設定しなければ見た目も動きも第1段階のままなので、途中で main に入れても困らない。

| # | 内容 | 完了条件 |
|---|---|---|
| 1 | **ドメイン**: `Member`・`InviteCode`・`EmailAddress`・`OtpCode`、`Item` / `Checklist` の `checkedBy` / `lastResetBy`・`lastChecked` / `lastReset` / `checkOf`＋テスト（9.6） | ドメインのテストが全部通る |
| 2 | **保存形式 v2**: DTO・Mapper・`MIGRATIONS[1]`＋テスト（9.7） | 第1段階のデータ・バックアップがそのまま読める |
| 3 | **アプリケーション**: `errors.ts`、`CurrentMemberProvider` を `ChecklistService` に、`AuthService`・`HouseholdService`・`SharedSessionController` とインターフェース・偽物＋テスト（9.8） | 偽物でログイン〜世帯作成〜共有に移すまでテストで確認できる |
| 4 | **SQL**: `supabase init`、migrations 4本、pgTAP、`db-test.yml`（9.3〜9.5, 9.14） | `supabase test db` が通る（CI でも） |
| 5 | **インフラ**: `config`・`supabaseClient`・`rows`・`SupabaseRowMapper`・`checklistDiff`・`errors`・`SupabaseChecklistRemoteApi`・`SupabaseChecklistRepository`・ゲートウェイ・`BrowserLifecycle` など＋テスト（9.9） | 偽物を使った単体テストが通る |
| 6 | **組み立て**: `createAppRuntime`、`main.tsx` / `App.tsx`、`deploy.yml`、`.gitignore`（9.10, 9.15） | 変数なしで第1段階と同じに動く。`.env.local` を書くとゲートが出る（画面は仮でよい） |
| 7 | **UI: ゲート** A1・A2・H1〜H3・E1（9.12） | ローカルの Supabase（またはテスト用プロジェクト）でログイン・世帯作成・参加ができる |
| 8 | **UI: 誰がの表示**: `useMemberNames`・`LastCheckedLabel` / `LastResetLabel` / `ItemRow` の caption・`formatCheckCaption`＋テスト、`ConnectionBanner`、`errorMessage` | 2つのブラウザで相手のチェックと名前が見える |
| 9 | **UI: 設定**: S5 の追加・S6・D4・ログアウト・M1 と「共有に移す」（9.11, 9.12） | 招待から参加・移行まで画面で一通りできる |
| 10 | **本番の準備（利用者）**: `docs/supabase-setup.md` の手順 → Variables → 再デプロイ → 9.14 の実機確認 | 夫婦の iPhone 2台で共有できる |

### 9.17 第2段階でやらないこと
- オフライン時の送信待ち・あとから同期（Q8）
- リストごとの共有範囲の設定、複数の世帯への所属
- メールアドレスの変更、アカウントの削除の画面
- リストの複製（5.5）
- プッシュ通知
