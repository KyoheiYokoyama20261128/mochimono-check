# 明日のアドバイス・園の資料・電車パレード 設計書

- 作成日: 2026-12-01
- 対象: 既存の持ち物チェックアプリ（`docs/design.md`）に追加する3つの機能
  1. 園の資料（献立表・おたより・年間行事予定の PDF）の登録
  2. 明日のアドバイス（天気＋予定＋給食から作る）
  3. 電車パレード（準備OKのごほうびアニメーション）
- 更新: 2026-12-01 Q-A1 の回答を反映。共有モードでは園の資料・予定・献立、アドバイスの設定、生成したアドバイスを **Supabase に世帯単位で保存**し、夫婦のどちらでも管理画面（S8）から一覧の参照・登録・削除ができるようにした（1章・2.6・5章・6章・7章・8章）。ローカルモードは従来どおり localStorage
- 状態: **設計のみ（未実装）**。実装は 7章の順番で進める。未確定事項は 8章。
- 保存先はリストと同じくモードで切り替える。**共有モード（Supabase の設定あり）は世帯で共有**、ローカルモードは端末の localStorage（2章）。
- 既存の方針（TypeScript strict + Vite + React、`ui → application → domain ← infrastructure`、リポジトリの抽象化、Vitest、`now` の注入、イミュータブルなドメイン）をそのまま引き継ぐ。既存の設計書と食い違う点はない（既存のデータ形式・テーブルは変更しない）。

---

## 0. 全体の流れ

```
[チェック画面 S2] 全部チェック → isReady() が true
        │
        ├─ 準備OKバナー（既存）
        ├─ 電車パレード（機能3）            ← 画面上部
        └─ 明日のアドバイス（機能2）         ← その下
              │
              │ AdviceService.getOrCreate(now)
              ├─ 保存済み（その日付の分）があれば → それを表示（再生成しない）
              └─ なければ
                   ├─ 天気: OpenMeteoWeatherGateway（JMA モデル）
                   ├─ 予定: SchoolCalendar（機能1で登録）からクラスで絞り込み
                   ├─ 給食・おやつ: SchoolCalendar の献立
                   ├─ AdviceContext を組み立て
                   ├─ WeatherAdvisor
                   │     FallbackAdvisor
                   │       ├─ GeminiAdvisor（中継サーバー経由。失敗・上限なら↓）
                   │       └─ RuleBasedAdvisor
                   └─ 保存して表示

[園の資料 S8] PDF を選ぶ
   献立表   : pdf.js で文字と位置を抽出 → ルールで {日付, 献立, おやつ}（AI なし）
   おたより : pdf.js でページを画像に → 中継サーバー → Gemini → 予定の JSON
   年間予定 : おたよりと同じ（12か月分）
   → 取り込み確認画面 S9 で一覧を確認・修正 → 保存
```

### 0.1 この設計で守る約束（要約）
| 約束 | どこで守るか |
|---|---|
| Gemini の API キーはフロントに置かない | Cloudflare Workers のシークレット（3章）。フロントが知るのは中継サーバーの URL だけ |
| AI に送るのは天気・予定・給食の内容だけ。名前は「〇〇」に置き換える | ドメインの `AdviceContext.toExternalPayload(masker)` だけが送信内容を作る（1.1）。テストで固定 |
| アドバイスは日付ごとに1回だけ生成・保存 | `AdviceService` が保存済みを先に探す。同じ日付の同時生成は1つにまとめる（1.3） |
| Gemini が使えないときもアドバイスは出る | `FallbackAdvisor` が `RuleBasedAdvisor` に自動で切り替える（1.3） |
| AI の読み間違いをそのまま保存しない | 取り込み結果は必ず確認画面 S9 を通してから保存（5章） |
| 天気の出典表示 | アドバイス欄に「天気データ：Open-Meteo」（CC BY 4.0）を常に表示（5章） |
| 視差効果を減らす設定でアニメを止める | `prefers-reduced-motion` で停止（CSS と JS の両方、5.3） |
| 園の資料は夫婦で共有 | 共有モードでは Supabase の世帯単位のテーブル（2.6）。どちらが登録・削除しても、もう片方に Realtime で反映 |
| 実物の PDF はコミットしない | `tests/fixtures/` を `.gitignore` に追加済み。PDF を使うテストはファイルが無ければスキップ（6.4） |

---

## 1. 追加するクラス・インターフェースと責務

### 1.0 ディレクトリ（追加分）

```
mochimono-check/
├── contract/
│   └── relay.ts                     # 中継サーバーとの通信の型と検証（フロントと worker で共用。3章）
├── worker/                          # Cloudflare Workers（中継サーバー）。独立した package.json
│   ├── package.json / tsconfig.json / wrangler.toml / vitest.config.ts
│   └── src/
│       ├── index.ts                 # ルーティング（/v1/advice, /v1/extract-events）
│       ├── origin.ts                # 許可オリジンの確認・CORS ヘッダー
│       ├── dailyLimit.ts            # 1日の呼び出し回数（Workers KV）
│       ├── gemini.ts                # Gemini API の呼び出し（fetch）
│       ├── prompts.ts               # アドバイス・読み取りの指示文と responseSchema
│       └── *.test.ts
├── supabase/
│   ├── migrations/20261201000800_advice.sql          # アドバイスの設定・アドバイス（2.6）
│   ├── migrations/20261201000900_school_documents.sql # 園の資料・献立・予定（2.6）
│   └── tests/08_advice.test.sql / 09_school_documents.test.sql  # pgTAP
├── public/vehicles/                 # 電車パレードの画像（<id>.svg。仮の SVG を後で差し替え）
├── tests/fixtures/                  # 実物の PDF（コミットしない。.gitignore 済み）
└── src/
    ├── config/
    │   ├── vehicles.ts              # 車両データ（名前・画像パス・色。機能3）
    │   └── adviceDefaults.ts        # 地点（調布市の緯度経度）・時間帯などの設定値
    ├── domain/
    │   ├── school/                  # 園の予定・献立（機能1）
    │   │   ├── SchoolCalendar.ts    # 集約ルート：資料・献立・予定
    │   │   ├── SchoolDocument.ts    # 登録した資料1件（種類・対象の月/年度）
    │   │   ├── SchoolEvent.ts       # 予定1件
    │   │   ├── DailyMenu.ts         # 1日の給食・おやつ
    │   │   ├── ClassProfile.ts      # 子どものクラス（クラス名・区分）と対象の判定
    │   │   ├── YearMonth.ts         # 年月の値オブジェクト・年度の解決
    │   │   ├── menuTableParser.ts   # 献立表の文字（位置付き）→ DailyMenu の下書き
    │   │   ├── eventDrafts.ts       # AI の読み取り結果（下書き）の検証・正規化
    │   │   ├── SchoolCalendarRepository.ts
    │   │   └── *.test.ts
    │   ├── weather/
    │   │   ├── DailyForecast.ts     # 明日の天気（値オブジェクト）
    │   │   └── weatherCode.ts       # WMO 天気コード → 晴れ/くもり/雨/雪 の分類
    │   ├── advice/
    │   │   ├── AdviceContext.ts     # アドバイスの材料（天気・予定・給食）と外部送信用の形
    │   │   ├── Advice.ts            # 3行のアドバイス（服装・持ち物・ひとこと）と元情報
    │   │   ├── WeatherAdvisor.ts    # インターフェース
    │   │   ├── RuleBasedAdvisor.ts  # ルール判定（4章）
    │   │   ├── adviceRules.ts       # ルールの表と閾値
    │   │   ├── targetDate.ts        # 「明日」の決定
    │   │   ├── AdviceRepository.ts
    │   │   └── *.test.ts
    │   └── privacy/
    │       ├── NameMasker.ts        # 名前リストの語を「〇〇」に置き換える
    │       └── NameMasker.test.ts
    ├── application/
    │   ├── advice/
    │   │   ├── AdviceService.ts           # 保存済みを探す→材料集め→生成→保存
    │   │   ├── FallbackAdvisor.ts         # 主（Gemini）が失敗したら副（ルール）
    │   │   ├── WeatherGateway.ts          # インターフェース（実装は Open-Meteo）
    │   │   ├── AdviceSettingsService.ts
    │   │   ├── AdviceSettingsRepository.ts  # インターフェース（設定はドメインの業務ルールではないのでここ）
    │   │   └── *.test.ts
    │   └── school/
    │       ├── SchoolDocumentImportService.ts # PDF → 下書き → 確認 → 保存
    │       ├── SchoolCalendarService.ts       # 一覧・削除・明日の予定の取得
    │       ├── PdfTextExtractor.ts            # インターフェース（位置付きの文字）
    │       ├── PdfPageRenderer.ts             # インターフェース（ページ→JPEG）
    │       ├── EventExtractionGateway.ts      # インターフェース（画像→予定の下書き）
    │       └── *.test.ts
    ├── infrastructure/
    │   ├── weather/OpenMeteoWeatherGateway.ts (+ OpenMeteoMapper.ts)
    │   ├── pdf/PdfJsTextExtractor.ts / PdfJsPageRenderer.ts  # pdfjs-dist（取り込み画面でだけ動的 import）
    │   ├── relay/RelayClient.ts               # 中継サーバーへの fetch（タイムアウト・エラー変換）
    │   ├── relay/GeminiAdvisor.ts             # WeatherAdvisor の実装
    │   ├── relay/GeminiEventExtractionGateway.ts
    │   ├── repository/LocalStorageSchoolCalendarRepository.ts
    │   ├── repository/LocalStorageAdviceRepository.ts
    │   ├── repository/LocalStorageAdviceSettingsRepository.ts
    │   ├── repository/InMemory*.ts            # テスト用
    │   ├── supabase/SupabaseSchoolCalendarRepository.ts / SupabaseAdviceRepository.ts /
    │   │   SupabaseAdviceSettingsRepository.ts（+ 行の型・Mapper・RemoteApi。既存の supabase/ と同じ作り）
    │   └── serialization/school/*, advice/*   # DTO・Mapper・migrations（既存と同じ作り）
    └── ui/
        ├── components/TrainParade.tsx / AdvicePanel.tsx / AdviceBasis.tsx / MonthlyNotices.tsx
        ├── hooks/useAdvice.ts / usePrefersReducedMotion.ts / useSchoolCalendar.ts
        └── pages/AdviceSettingsPage.tsx / SchoolDocumentsPage.tsx（S8）/ SchoolDocumentPage.tsx（S10）/ SchoolImportReviewPage.tsx（S9）
```

- ESLint の層の制限（`domain/` から外を import しない、`new Date()` 禁止など）は新しいディレクトリにもそのまま効く。`config/` は定数だけのファイルで、どの層からも読んでよい（ドメインは閾値を自分で持つので `config/` を読まない）。
- `contract/relay.ts` は型と純粋な検証関数だけ（ブラウザ・Workers の API を使わない）。`tsconfig.app.json` の `include` に `contract` を足す。

### 1.1 ドメイン層

#### 園の予定（`domain/school/`）

**`ClassProfile`（値オブジェクト）**
| プロパティ | 型 | 説明 |
|---|---|---|
| `className` | `string` | 例「さくら」。1〜20文字、前後空白除去。「組」は付けても付けなくてもよい（照合は部分一致） |
| `division` | `'infant' \| 'toddler'` | 乳児／幼児。表示名は「乳児」「幼児」 |

| メソッド | 説明 |
|---|---|
| `matchKeywords(): string[]` | `[className（「組」を除いた形）, 区分の表示名, '各クラス', '全体']` |
| `isTargetOf(targets: string[]): boolean` | **対象の記載が無い（空配列・空白だけ）なら true**。どれかの対象文字列にキーワードのどれかが含まれれば true。全角・半角とスペースを正規化してから比べる |

**`YearMonth`（値オブジェクト）**: 年月。`of(year, month)`、`contains(LocalDate)`、`toString()`=`"2026-12"`、`fiscalYearOf()`。年度の解決 `resolveFiscalYearMonth(fiscalYear, month)`（4〜12月は `fiscalYear` 年、1〜3月は `fiscalYear + 1` 年）。

**`SchoolDocument`（エンティティ）**: 登録した資料1件。
| プロパティ | 型 | 説明 |
|---|---|---|
| `id` | string | UUID |
| `kind` | `'menu' \| 'letter' \| 'annual'` | 献立表／おたより／年間行事予定 |
| `period` | `YearMonth`（menu・letter）／`number`（annual = 年度） | 何月分・何年度分か。利用者が取り込み時に選ぶ（PDF から推測した値を初期値にする） |
| `fileName` | string | 元の PDF のファイル名（表示用。PDF 本体は保存しない） |
| `createdBy` / `updatedBy` | `MemberId \| null` | 誰が登録・最後に直したか（共有モードだけ。ローカルモードは `null`。操作者は `now` と同じく引数で注入、design.md 5.4 と同じ） |
| `createdAt` / `updatedAt` | Date | |

**`SchoolEvent`（エンティティ）**
| プロパティ | 型 | 説明 |
|---|---|---|
| `id` | string | UUID |
| `documentId` | string | どの資料から取り込んだか |
| `date` | `LocalDate \| null` | `null` は日付のない予定（抜き打ちの避難訓練など） |
| `month` | `YearMonth` | 日付のない予定を「今月のお知らせ」に出す月。日付があれば `date` の月 |
| `category` | `'event' \| 'belonging' \| 'submission' \| 'other'` | 行事／持ち物／提出物／その他 |
| `targets` | `string[]` | 対象クラス（書かれていたまま。例 `["さくら組", "幼児"]`）。無ければ空配列 |
| `content` | string | 内容。1〜200文字 |
| `createdAt` / `updatedAt` | Date | |

**`DailyMenu`（エンティティ）**
| プロパティ | 型 | 説明 |
|---|---|---|
| `id` / `documentId` | string | |
| `date` | `LocalDate` | |
| `lunch` | string | 献立（料理名を「、」でつないだもの）。0〜200文字 |
| `snack` | string | おやつ。0〜100文字 |
| `createdAt` / `updatedAt` | Date | |

**`SchoolDocumentEntry`（値オブジェクト）**: 資料1件とその中身（献立か予定）。保存・置き換えの単位。
- `SchoolDocumentEntry.createMenu(params, menus, actor, now)` / `createEvents(params, events, actor, now)` で検証して作る（中身の件数上限: 献立 31件、予定 200件）。
- `revise(contents, actor, now)`: 確認画面で直した内容で作り直す（`id`・`createdAt`・`createdBy` は保つ）。

**`SchoolCalendar`（集約ルート・読み取り用）**: 世帯（またはこの端末）の全資料・予定・献立を持ち、問い合わせに答える。データが小さいので丸ごと読み込む。
| メソッド | 説明 |
|---|---|
| `static of(entries: SchoolDocumentEntry[])` | |
| `withEntry(entry)` | 同じ `kind`・同じ `period` の資料（または同じ `id`）があれば丸ごと置き換え、無ければ追加した新しいインスタンス（再取り込み＝修正版のおたより等）。ローカル実装と、置き換えの確認ダイアログを出すかの判定（`conflictingEntry(kind, period)`）に使う |
| `withoutDocument(documentId)` | 資料と中身を除いた新しいインスタンス |
| `menuOn(date): DailyMenu \| null` | 同じ日の献立が複数あれば `updatedAt` が新しい資料のもの |
| `eventsOn(date, profile): SchoolEvent[]` | その日の予定をクラスで絞り込み（`profile.isTargetOf`）、重複をまとめる（下記）。並びは 行事→持ち物→提出物→その他 |
| `undatedNoticesFor(month, profile): SchoolEvent[]` | `date === null` で `month` が一致し、クラスの対象のもの（「今月のお知らせ」） |
| `documents(): SchoolDocument[]` | 種類・期間の新しい順 |

- 重複のまとめ方: おたよりと年間予定に同じ行事が載ることがあるため、**同じ日付・同じ種類で、内容を正規化（空白・記号除去）して一致するもの**は1件にし、おたより（より新しい情報）を残す（8章 Q-A9）。
- 業務ルール（絞り込み・重複・置き換えの対象）はすべてここに書き、テストする。共有モードの置き換えは DB の RPC が同じ規則（同じ世帯・種類・期間は1件）で原子的に行う（2.6）。

**`menuTableParser.ts`（純粋関数）**
```ts
export interface PositionedText { page: number; x: number; y: number; width: number; height: number; text: string }
export interface MenuDraft { date: LocalDate; lunch: string; snack: string; warnings: string[] }
export function parseMenuTable(texts: PositionedText[], period: YearMonth): { drafts: MenuDraft[]; unreadDates: number[] };
```
- pdf.js が返す「位置付きの文字」から表を組み立てる。手順（実物の PDF を見て調整する。8章 Q-A3）:
  1. 「1(月)」「1日」「12/1」などの**日付セル**を正規表現で探し、その x・y を行・列の基準にする。
  2. 各日付セルの下（または右）のセル範囲に入る文字を、y→x の順に集める。
  3. 見出し語（「おやつ」「午後おやつ」「10時」など）で献立とおやつを分ける。見出しの位置で区切れないときは `warnings` に残し、確認画面で直してもらう。
  4. `period` の月に存在しない日付・土日祝で空のセルは捨てる。読めなかった平日は `unreadDates` に入れて確認画面で知らせる。
- Excel から出力された PDF は文字データがあるので AI を使わない。

**`eventDrafts.ts`**: AI の読み取り結果（`contract/relay.ts` の型）をドメインの下書きに変える。
- 日付の解決: おたよりは `period`（年月）の日、年間予定は「月・日」と年度から `resolveFiscalYearMonth` で年を決める。存在しない日付は `date: null` にして `warnings` に「日付を確認してください」。
- 種類は4種のどれか以外なら `other`。内容が空の行は捨てる。文字数の上限で切る。
- 確認画面で直した後の値を `SchoolEvent` に変えるときのバリデーションもここ（`DomainError`）。

**`SchoolCalendarRepository`（インターフェース）**
```ts
export interface SchoolCalendarRepository {
  load(): Promise<SchoolCalendar>;
  /** 資料1件を保存。同じ種類・期間（または同じ id）の資料があれば中身ごと置き換える。途中で失敗したら何も変えない */
  saveEntry(entry: SchoolDocumentEntry): Promise<void>;
  /** 削除。存在しなくてもエラーにしない */
  deleteDocument(documentId: string): Promise<void>;
  /**
   * 変更通知。ローカル: 自分の保存と別タブ（storage イベント）。
   * 共有: 自分の保存と Supabase Realtime（相手の登録・削除）。通知を受けたら UI は load し直す
   */
  subscribe(listener: () => void): () => void;
}
```
- 集約を丸ごと `save` しないのは、共有モードで夫婦が別々の資料を同時に登録・削除しても互いの操作を消さないため（資料単位の後勝ち）。
- 共有モードの実装は既存と同じく `OfflineError` / `RemoteServiceError` を投げる。

#### 天気（`domain/weather/`）

**`DailyForecast`（値オブジェクト）**
| プロパティ | 型 | 説明 |
|---|---|---|
| `date` | `LocalDate` | 対象日 |
| `weather` | `'clear' \| 'cloudy' \| 'fog' \| 'drizzle' \| 'rain' \| 'snow' \| 'thunder'` | 日の天気コードを分類したもの（`weatherCode.ts`） |
| `weatherCode` | number | WMO 天気コード（元の値。表示・送信用） |
| `tempMax` / `tempMin` | number | ℃ |
| `precipitationSum` | number | mm（1日） |
| `precipitationProbabilityMax` | `number \| null` | % 。JMA モデルで取れない場合があるので `null` を許す（8章 Q-A5） |
| `windSpeedMax` | number | m/s |
| `morning` / `evening` | `{ temp: number; precipitation: number; weather } \| null` | 登園（既定 7〜9時）・お迎え（既定 16〜18時）の時間帯の平均気温・合計降水量・最も悪い天気 |
| `fetchedAt` | Date | 取得時刻 |

- `weatherCode.ts`: 0→晴れ、1〜3→くもり（1は晴れ扱い）、45/48→霧、51〜57→霧雨、61〜67・80〜82→雨、71〜77・85〜86→雪、95〜99→雷雨。表示用の日本語ラベルも返す。

#### アドバイス（`domain/advice/`）

**`AdviceContext`（値オブジェクト）**: アドバイスの材料。
```ts
export class AdviceContext {
  readonly date: LocalDate;
  readonly forecast: DailyForecast;
  readonly events: SchoolEvent[];      // 絞り込み済み（その日の分）
  readonly menu: DailyMenu | null;
  readonly isWeekend: boolean;         // 土日（祝日の扱いは 8章 Q-A8）

  /** 外部（Gemini）に送ってよい形。ここに無い情報は送らない */
  toExternalPayload(masker: NameMasker): AdviceRequestPayload;
}
```
- `toExternalPayload` は **日付（`YYYY-MM-DD` と曜日）・天気の数値と分類・予定の種類と内容・献立とおやつ** だけを返す。クラス名・区分・対象クラス・資料のファイル名・ID・緯度経度は入れない。予定の内容・献立の文字は `masker` を通す。
- 送ってよい項目の一覧はこのメソッドのテストで固定する（項目を足すときはテストと本書の 3.3 を同時に直す）。

**`Advice`（エンティティ）**
| プロパティ | 型 | 説明 |
|---|---|---|
| `date` | `LocalDate` | どの日のアドバイスか（キー） |
| `clothing` / `belongings` / `note` | string | 服装・持ち物・ひとこと。各1行（改行なし、1〜60文字） |
| `source` | `'gemini' \| 'rule'` | どちらで作ったか |
| `fallbackReason` | `'unavailable' \| 'limit' \| 'invalid' \| null` | Gemini から自動で戻したときの理由（表示はしない。調査用） |
| `basis` | `AdviceBasis` | 元になった天気・予定・献立のスナップショット（下に小さく表示する用。後から予定を直してもアドバイスと元情報が食い違わない） |
| `generatedAt` | Date | |

- `Advice.create(lines, ...)` で行の検証（空・改行・長すぎ）をする。Gemini の応答もここを通し、通らなければ `invalid` としてルールに戻す。

**`WeatherAdvisor`（インターフェース）**
```ts
export interface WeatherAdvisor {
  /** 3行のアドバイスを作る。失敗したら AdvisorError を投げる（理由つき） */
  advise(context: AdviceContext): Promise<AdviceLines>;
}
export interface AdviceLines { clothing: string; belongings: string; note: string }
export class AdvisorError extends Error { constructor(readonly reason: 'unavailable' | 'limit' | 'invalid') }
```
- リポジトリと同じく、実装を差し替えられるようドメインに置く。

**`RuleBasedAdvisor`**: `WeatherAdvisor` の実装。中身は純粋関数 `adviseByRules(context): AdviceLines` で、4章のルール表（`adviceRules.ts`）を順に評価する。外部に何も送らないので名前の置き換えは不要（元の文字のまま表示する）。

**`targetDate.ts`**: `adviceTargetDate(now): LocalDate` は端末ローカルの「明日」を返す（朝に使ったときの扱いは 8章 Q-A7）。

**`AdviceRepository`（インターフェース）**
```ts
export interface AdviceRepository {
  findByDate(date: LocalDate): Promise<Advice | null>;
  /**
   * その日付のアドバイスがまだ無ければ保存し、保存されているもの（先に保存された方）を返す。
   * 夫婦の2台がほぼ同時に作っても、両方の画面に同じアドバイスが出る。保存のたびに古いもの（保持日数を過ぎた分）を消す
   */
  saveIfAbsent(advice: Advice): Promise<Advice>;
  subscribe(listener: () => void): () => void;
}
```

#### 名前の置き換え（`domain/privacy/NameMasker.ts`）
```ts
export class NameMasker {
  static of(names: string[]): NameMasker; // 空白除去・重複除去・空を捨てる・長い順に並べる
  mask(text: string): string;            // 各名前（全角/半角・カナ/かなの揺れは 8章 Q-A11）を「〇〇」に
}
```
- 「たろう」と「たろうくん」のように重なる名前があっても長い方から置き換える。正規表現の特殊文字はエスケープする。
- 名前リストは設定（2.3・2.6。共有モードは世帯の設定、ローカルモードは端末）にだけ保存し、コードにも Git リポジトリにも書かない。

### 1.2 アプリケーション層

**`WeatherGateway`（インターフェース）**
```ts
export interface WeatherGateway {
  /** location の date の天気。取れなければ WeatherUnavailableError */
  fetchDaily(location: GeoPoint, date: LocalDate): Promise<DailyForecast>;
}
```

**`FallbackAdvisor`**（`WeatherAdvisor` の実装。組み立て用）
```ts
export class FallbackAdvisor implements WeatherAdvisor {
  constructor(private readonly primary: WeatherAdvisor, private readonly fallback: WeatherAdvisor) {}
  // primary が AdvisorError・タイムアウト・その他の例外 → fallback の結果と理由を返す
  adviseWithSource(context): Promise<{ lines: AdviceLines; source: 'gemini' | 'rule'; fallbackReason }>;
}
```
- 中継サーバーの URL（`VITE_ADVICE_RELAY_URL`）が無いビルドでは `FallbackAdvisor` を使わず `RuleBasedAdvisor` だけにする（`composition.ts` で決める。Supabase と同じ「設定が無ければ従来どおり」）。

**`AdviceService`**
```ts
export class AdviceService {
  constructor(repo: AdviceRepository, calendarRepo: SchoolCalendarRepository, settings: AdviceSettingsRepository,
              weather: WeatherGateway, advisor: FallbackAdvisor | WeatherAdvisor, clock: Clock) {}

  /** 明日のアドバイス。保存済みがあればそれ、無ければ作って保存して返す */
  getOrCreateForTomorrow(): Promise<AdviceResult>;
  /** 「今月のお知らせ」（明日の月の日付のない予定） */
  monthlyNotices(): Promise<SchoolEvent[]>;
}
type AdviceResult =
  | { status: 'ready'; advice: Advice }
  | { status: 'needsSettings' }                       // クラスが未設定
  | { status: 'weatherUnavailable'; events; menu };   // 天気が取れない（保存しない。次に開いたとき再挑戦）
```
- 段取り: ① `adviceTargetDate(clock.now())` ② 保存済みを探す ③ 設定・予定・献立・天気を集める ④ `AdviceContext` ⑤ advisor ⑥ `Advice.create` ⑦ 保存。
- **同じ日付の生成は1つにまとめる**: 生成中の Promise を日付ごとに持ち、2回目の呼び出し（準備OKのあと別の持ち物を外して付け直した等）は同じ Promise を返す。別タブ・夫婦の2台で同時に作った場合は、`saveIfAbsent` で先に保存された方が残り、後の方はそれを表示する（共有モードでは Gemini を2回呼ぶことがあるが、表示は1つにそろう）。
- 業務ルールは書かない（絞り込みは `SchoolCalendar`、文面は advisor、検証は `Advice`）。

**`AdviceSettingsService` / `AdviceSettingsRepository`**
- 設定（2.3）の読み書きと購読。共有モードでは世帯で1つの設定（夫婦のどちらが変えても同じ。後勝ち）。検証（クラス名の長さ、名前リストの件数・長さ）はドメインの `ClassProfile` / `NameMasker` を使う。

**`SchoolDocumentImportService`**
```ts
export class SchoolDocumentImportService {
  /** 献立表: 文字を抽出してルールで下書きにする（AI なし） */
  readMenu(pdf: ArrayBuffer, period: YearMonth): Promise<MenuImportDraft>;
  /** おたより・年間予定: ページを画像にして中継サーバーで読み取る */
  readEvents(pdf: ArrayBuffer, kind: 'letter' | 'annual', period: YearMonth | number): Promise<EventImportDraft>;
  /** 確認画面で直した内容を保存（同じ種類・期間の資料は置き換え） */
  saveMenu(draft: ConfirmedMenuDocument): Promise<void>;
  saveEvents(draft: ConfirmedEventDocument): Promise<void>;
  /** PDF から年月・年度を推測（初期値用。外れてもよい） */
  guessPeriod(pdf: ArrayBuffer, kind): Promise<YearMonth | number | null>;
}
```
- `PdfTextExtractor` / `PdfPageRenderer` / `EventExtractionGateway` はインターフェース。テストでは偽物を渡す。
- ページ数の上限: おたより 8ページ、年間予定 4ページ（超えたら「ページが多すぎます」）。画像は長辺 1600px の JPEG（品質 0.8）にする（8章 Q-A4）。

**`SchoolCalendarService`**: 管理画面（S8・S10）用。資料一覧（誰がいつ登録したか付き）、資料の中身の参照、資料の削除、`subscribe`。夫婦のどちらでも使える（権限の差は付けない）。
- 操作者（`actor`）は既存の `CurrentMemberProvider`（共有モード）から取り、ローカルモードは `null`。

### 1.3 インフラ層

| クラス | 責務 |
|---|---|
| `OpenMeteoWeatherGateway` | Open-Meteo の Forecast API を `fetch`（3.5）。応答を `OpenMeteoMapper` で `DailyForecast` に。タイムアウト 8秒 |
| `PdfJsTextExtractor` | `pdfjs-dist` の `getTextContent()` で `PositionedText[]` を返す |
| `PdfJsPageRenderer` | `page.render()` で canvas に描き `toBlob('image/jpeg')` → base64 |
| `RelayClient` | 中継サーバーへの `fetch`。タイムアウト（アドバイス 15秒、読み取り 60秒）、HTTP ステータス → `AdvisorError` の理由に変換（429→`limit`、その他→`unavailable`）、応答の検証は `contract/relay.ts` |
| `GeminiAdvisor` | `WeatherAdvisor` の実装。`context.toExternalPayload(masker)` を `RelayClient` で `/v1/advice` に送る |
| `GeminiEventExtractionGateway` | `EventExtractionGateway` の実装。`/v1/extract-events` |
| `Supabase*Repository` | 共有モードの実装（2.6）。読み込みはテーブルを RLS の下で select、書き込みは RPC だけ。Realtime で相手の変更を受けて `subscribe` に通知（既存の `SupabaseChecklistRepository` と同じく、通知の中身は使わず取り直す。復帰・再接続時も取り直す） |
| `LocalStorage*Repository` | ローカルモードの実装。2章の形式で保存。読み込み時に migrations、壊れたデータは読み飛ばして退避（既存の `LocalStorageChecklistRepository` と同じ作り） |
| `InMemory*Repository` | テスト用 |

- `pdfjs-dist` は大きいので、取り込み画面（S9）を開いたときだけ動的 `import()` する。pdf.js の worker ファイルも Service Worker のキャッシュに入れる（オフラインでも献立の取り込みはできる）。

### 1.4 UI 層

| コンポーネント・フック | 責務 |
|---|---|
| `TrainParade` | 車両を右→左へ順番に走らせる。タップで名前の吹き出し。視差効果を減らす設定なら止める（5.3） |
| `AdvicePanel` | 3行のアドバイス、出典「天気データ：Open-Meteo」、元情報 `AdviceBasis`、今月のお知らせ `MonthlyNotices` |
| `useAdvice(enabled)` | 準備OKになったら `AdviceService.getOrCreateForTomorrow()` を呼び、状態（読み込み中・結果・エラー）を返す |
| `usePrefersReducedMotion` | `matchMedia('(prefers-reduced-motion: reduce)')` の購読 |
| `AdviceSettingsPage` / `SchoolDocumentsPage` / `SchoolDocumentPage` / `SchoolImportReviewPage` | 5章 |
| `useSchoolCalendar` | `SchoolCalendarService` の購読（相手の登録・削除で取り直す） |

- 表示の判断（どの行を出すか、天気ラベル）はドメインの問い合わせ（`DailyForecast.weather` のラベル等）と `ui/format/` の整形関数で行い、コンポーネントにロジックを持たせない。

### 1.5 組み立て（`composition.ts`）

```ts
export interface Services {
  // …既存…
  advice: AdviceServices; // ローカルモードは localStorage、共有モードは世帯ごとに作る（createHouseholdServices の中）
}
export interface AdviceServices {
  advice: AdviceService;
  settings: AdviceSettingsService;
  school: SchoolCalendarService;
  importer: SchoolDocumentImportService;
  /** 中継サーバーがある（おたより・年間予定の読み取りと Gemini のアドバイスが使える） */
  relayAvailable: boolean;
}
```
- 環境変数 `VITE_ADVICE_RELAY_URL`（公開してよい値。秘密ではない）。無ければルールだけのアドバイスと献立の取り込みだけが動き、おたより・年間予定の取り込みボタンは「中継サーバーが設定されていません」と出して押せない。
- リポジトリの選び方はリストと同じ: ローカルモードは `LocalStorage*Repository`、共有モードは `createHouseholdServices(membership)` の中で `Supabase*Repository`（所属が決まってから作る。世帯が変われば作り直す）。差し替えは composition だけで行う（Q-A1 回答）。
- 共有モードのビルドでは localStorage のこれらのキーは使わない（追加機能は未実装なので、ローカルから共有へ移すデータは無い。ローカルモードで使っていた人が共有モードに移るときの引き継ぎは作らない。8章 Q-A20）。

---

## 2. 保存データの形式

### 2.1 方針
- **ローカルモード**は localStorage（2.2〜2.4）、**共有モード**は Supabase のテーブル（2.6）。中身の項目は同じで、Mapper だけが違う。
- 既存の `mochimono-check:v1`（リスト）とは**別のキー**に保存する。リストの保存形式（schemaVersion 3）・バックアップ・Supabase のテーブルは変更しない。
- 各キーに `schemaVersion` を持ち、形式を変えるときは各 `migrations.ts` に移行を足す（既存と同じ規則）。
- ID は UUID、日時は UTC の ISO 8601、**日付（時刻のない日）は `"YYYY-MM-DD"`、年月は `"YYYY-MM"`**（端末ローカルの暦の日。タイムゾーンで動かない）。
- 新しい形式のデータ（アプリより新しい schemaVersion）は既存と同じく読み書きを拒否してエラー表示。
- PDF 本体・ページの画像は保存しない（容量と個人情報の点から）。

### 2.2 園の資料・予定・献立 `mochimono-check:school:v1`（ローカルモード）

```json
{
  "schemaVersion": 1,
  "documents": [
    { "id": "…", "kind": "menu",   "period": "2026-12", "fileName": "12月献立表.pdf",
      "createdAt": "2026-11-30T12:00:00.000Z", "updatedAt": "2026-11-30T12:00:00.000Z" },
    { "id": "…", "kind": "letter", "period": "2026-12", "fileName": "園だより12月.pdf", "createdAt": "…", "updatedAt": "…" },
    { "id": "…", "kind": "annual", "period": 2026,      "fileName": "年間行事予定.pdf", "createdAt": "…", "updatedAt": "…" }
  ],
  "menus": [
    { "id": "…", "documentId": "…", "date": "2026-12-02",
      "lunch": "ごはん、鶏の照り焼き、ほうれん草のおひたし、みそ汁", "snack": "牛乳、おにぎり",
      "createdAt": "…", "updatedAt": "…" }
  ],
  "events": [
    { "id": "…", "documentId": "…", "date": "2026-12-02", "month": "2026-12",
      "category": "belonging", "targets": ["幼児"], "content": "上履きを持ち帰ります",
      "createdAt": "…", "updatedAt": "…" },
    { "id": "…", "documentId": "…", "date": null, "month": "2026-12",
      "category": "event", "targets": [], "content": "避難訓練（日にちは未定）",
      "createdAt": "…", "updatedAt": "…" }
  ]
}
```
- 古いデータの整理: 対象期間が13か月より前の資料は、保存のときに中身ごと消す（`SchoolCalendar.pruneBefore(month)`）。

### 2.3 設定 `mochimono-check:advice-settings:v1`（ローカルモード）

```json
{
  "schemaVersion": 1,
  "classProfile": { "className": "さくら", "division": "toddler" },
  "maskedNames": ["（子どもの名前）", "（先生の名前）"],
  "adviceChecklistIds": ["6f1c2a8e-…"],
  "useAi": true,
  "updatedAt": "2026-12-01T10:00:00.000Z"
}
```
| 項目 | 説明 |
|---|---|
| `classProfile` | 未設定は `null`。未設定のあいだはアドバイス欄に「クラスを設定してください」と設定へのリンクを出す |
| `maskedNames` | AI に送る前に「〇〇」に置き換える語。1件 1〜20文字、最大 30件 |
| `adviceChecklistIds` | アドバイスとパレードを出すリスト（「旅行」などのリストには出さない。8章 Q-A2） |
| `useAi` | Gemini を使うか（既定 true。false ならルールだけ） |

- **地点（緯度経度）はここに入れず、`src/config/adviceDefaults.ts` の設定値**にする（調布市。市役所付近 北緯 35.6506・東経 139.5407、小数2桁に丸めて送る）。時間帯（登園 7〜9時・お迎え 16〜18時）と天気の取得先のタイムゾーン `Asia/Tokyo` も同じファイル。
- ローカルモードは端末ごとの保存、共有モードは世帯で1つ（2.6 `household_advice_settings`）。バックアップファイルには含めない（8章 Q-A12）。

### 2.4 アドバイス `mochimono-check:advice:v1`（ローカルモード）

```json
{
  "schemaVersion": 1,
  "advices": [
    {
      "date": "2026-12-02",
      "clothing": "朝は5℃と冷えます。厚手の上着と手袋を",
      "belongings": "上履きを持ち帰る日です。雨の心配はありません",
      "note": "給食は鶏の照り焼き。いってらっしゃい！",
      "source": "rule",
      "fallbackReason": "limit",
      "generatedAt": "2026-12-01T12:34:00.000Z",
      "basis": {
        "weather": { "weatherCode": 1, "tempMax": 12.3, "tempMin": 4.8, "precipitationSum": 0,
                     "precipitationProbabilityMax": 10, "windSpeedMax": 3.2,
                     "morning": { "temp": 5.1, "precipitation": 0, "weatherCode": 1 },
                     "evening": { "temp": 9.0, "precipitation": 0, "weatherCode": 2 },
                     "fetchedAt": "2026-12-01T12:33:58.000Z" },
        "events": [ { "category": "belonging", "content": "上履きを持ち帰ります" } ],
        "menu": { "lunch": "ごはん、鶏の照り焼き、…", "snack": "牛乳、おにぎり" }
      }
    }
  ]
}
```
- 保持は直近 14日分。保存のたびに古いものを消す。
- `basis` はアドバイスを作った時点の写し（予定や献立を後から直しても、表示中のアドバイスとその元情報は一致する）。

### 2.5 テストすべき点（保存形式）
- Mapper の往復（保存→読み込みで同じ）、壊れた行の読み飛ばし、未来の schemaVersion の拒否。
- 日付 `"YYYY-MM-DD"` が UTC 変換でずれないこと（`TZ=Asia/Tokyo` 固定のテストで 0時台の日付を含める）。

### 2.6 共有モード（Supabase）のテーブル・RLS・RPC（Q-A1 回答）

既存の第2段階（design.md 9.3〜9.5）と同じ決めごとに従う。
- 適用済みのマイグレーションは書き換えず、新しいファイルで足す。全テーブルに RLS、pgTAP でテストする。
- 行には `household_id` を持たせ、読み込みは RLS（`household_id = private.my_household_id()`）の下で直接 select。
- **書き込みは RPC だけ**（テーブルへの直接の INSERT / UPDATE / DELETE のポリシーは作らない）。RPC は `SECURITY DEFINER` で、呼び出した人の世帯を関数の中で確かめ、その世帯の行だけを書く。`created_by` などの操作者は「呼び出した本人」以外を受け付けない。
- 夫婦のどちらでも登録・削除できる（世帯のメンバーなら誰でも。権限の差は付けない）。競合は資料単位の後勝ち。

#### `supabase/migrations/20261201000800_advice.sql`（設計の要点。実装時に確定）
```sql
-- 世帯で1つのアドバイスの設定
create table public.household_advice_settings (
  household_id uuid primary key references public.households (id) on delete cascade,
  class_name text check (class_name is null or char_length(class_name) between 1 and 20),
  division text check (division is null or division in ('infant', 'toddler')),
  masked_names text[] not null default '{}' check (cardinality(masked_names) <= 30),
  advice_checklist_ids uuid[] not null default '{}' check (cardinality(advice_checklist_ids) <= 50),
  use_ai boolean not null default true,
  updated_by uuid,
  updated_at timestamptz not null,
  foreign key (household_id, updated_by)
    references public.household_members (household_id, id) on delete set null (updated_by),
  check ((class_name is null) = (division is null))
);

-- 日付ごとのアドバイス（世帯で1日1件）
create table public.daily_advices (
  household_id uuid not null references public.households (id) on delete cascade,
  date date not null,
  clothing text not null check (char_length(clothing) between 1 and 60),
  belongings text not null check (char_length(belongings) between 1 and 60),
  note text not null check (char_length(note) between 1 and 60),
  source text not null check (source in ('gemini', 'rule')),
  fallback_reason text check (fallback_reason in ('unavailable', 'limit', 'invalid')),
  basis jsonb not null check (pg_column_size(basis) <= 16384),
  generated_at timestamptz not null,
  primary key (household_id, date)
);
```
- 名前リスト（`masked_names`）の各要素の長さ（1〜20文字）は RPC の中で確かめる。
- 設定の `advice_checklist_ids` は存在しないリストの ID が残ってもよい（表示のときに無視する。リスト削除のたびに直さない）。

| RPC | 内容 |
|---|---|
| `save_advice_settings(p_settings jsonb) returns void` | 自分の世帯の設定を upsert（後勝ち）。`updated_by` は呼び出した本人 |
| `save_daily_advice(p_advice jsonb) returns jsonb` | `insert … on conflict (household_id, date) do nothing` のあと、その日の行を返す（先に保存された方）。同じトランザクションで、その世帯の 14日より古い行を消す |

#### `supabase/migrations/20261201000900_school_documents.sql`（設計の要点）
```sql
create table public.school_documents (
  id uuid primary key,
  household_id uuid not null references public.households (id) on delete cascade,
  kind text not null check (kind in ('menu', 'letter', 'annual')),
  period text not null,             -- menu・letter は 'YYYY-MM'、annual は年度 'YYYY'
  file_name text not null check (char_length(file_name) between 1 and 200),
  created_by uuid,
  updated_by uuid,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  unique (household_id, id),
  unique (household_id, kind, period),               -- 同じ種類・期間は世帯で1件（置き換えの単位）
  check (case when kind = 'annual' then period ~ '^[0-9]{4}$' else period ~ '^[0-9]{4}-(0[1-9]|1[0-2])$' end),
  foreign key (household_id, created_by) references public.household_members (household_id, id) on delete set null (created_by),
  foreign key (household_id, updated_by) references public.household_members (household_id, id) on delete set null (updated_by)
);

create table public.school_menus (
  id uuid primary key,
  household_id uuid not null,
  document_id uuid not null,
  date date not null,
  lunch text not null check (char_length(lunch) <= 200),
  snack text not null check (char_length(snack) <= 100),
  created_at timestamptz not null,
  updated_at timestamptz not null,
  unique (document_id, date),
  foreign key (household_id, document_id) references public.school_documents (household_id, id) on delete cascade
);
create index school_menus_household_date_idx on public.school_menus (household_id, date);

create table public.school_events (
  id uuid primary key,
  household_id uuid not null,
  document_id uuid not null,
  date date,                                  -- null は日付のない予定
  month text not null check (month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  category text not null check (category in ('event', 'belonging', 'submission', 'other')),
  targets text[] not null default '{}' check (cardinality(targets) <= 10),
  content text not null check (char_length(content) between 1 and 200),
  created_at timestamptz not null,
  updated_at timestamptz not null,
  check (date is null or to_char(date, 'YYYY-MM') = month),
  foreign key (household_id, document_id) references public.school_documents (household_id, id) on delete cascade
);
create index school_events_household_month_idx on public.school_events (household_id, month);

alter publication supabase_realtime add table public.school_documents, public.household_advice_settings, public.daily_advices;
```
- 追加する5つのテーブル（設定・アドバイス・資料・献立・予定）すべてに RLS を有効にし、`select` のポリシーだけを作る（世帯のメンバーだけが読める）。

| RPC | 内容 |
|---|---|
| `save_school_document(p_document jsonb, p_menus jsonb, p_events jsonb) returns void` | 1トランザクションで、自分の世帯の「同じ id」または「同じ種類・期間」の資料を消し（中身は cascade）、渡された資料と中身を入れる。`created_by` は置き換え前の資料があればその値、無ければ呼び出した本人。`updated_by` は本人。中身の件数上限（献立 31件・予定 200件）と、中身の `month`・`date` が資料の期間と合うこと（annual は年度の 4月〜翌3月）を確かめる。同じ世帯の 13か月より前の期間の資料も消す |
| `delete_school_document(p_id uuid) returns void` | 自分の世帯の資料なら消す（中身は cascade）。無くてもエラーにしない |

- エラーは既存の約束（design.md 9.4「エラーの約束」）に合わせ、`P0001` と `message`（`not_in_household` / `invalid_payload` / `too_many_rows` など）で返す。
- 相手が消した資料を自分が確認画面で直して保存すると、資料は作り直される（資料単位の後勝ち。保存は利用者の明示的な操作なので復活を許す）。

#### Realtime
- 購読するのは `school_documents`（`household_id=eq.<id>`）、`household_advice_settings`、`daily_advices`。献立・予定は必ず資料と同じ RPC で書くので、資料の行の通知だけで足りる（中身のテーブルは購読しない）。
- 既存の `SupabaseChecklistRepository` と同じく、通知の中身は使わず `subscribe` のリスナーに「変わった」とだけ伝え、画面は取り直す。`DELETE` の通知は RLS で絞られないので、読み込み済みの資料 ID のときだけ扱う（design.md 9.5 と同じ）。アプリが前面に戻ったとき・再接続したときも取り直す。

#### テスト（pgTAP）
- `08_advice.test.sql`: 他の世帯の設定・アドバイスが読めない／書けない。`save_daily_advice` の2回目は1回目の行を返す。14日より古い行が消える。
- `09_school_documents.test.sql`: RLS（他の世帯の資料・献立・予定が読めない）、直接の INSERT / DELETE ができない、置き換え（同じ種類・期間）、中身の期間チェック、件数上限、`created_by` の保持、削除の cascade、他の世帯の資料 ID を指定した削除が効かない。

---

## 3. 中継サーバー（Cloudflare Workers）

### 3.1 構成
- `worker/` に独立したプロジェクト（`package.json`、`wrangler.toml`、TypeScript、Vitest）。フロントのビルド・テストとは別に `npm --prefix worker test` で動かす。
- Gemini API は `fetch` で直接呼ぶ（SDK は使わない。依存を減らすため）。モデル名は `wrangler.toml` の変数 `GEMINI_MODEL`（例 `gemini-2.5-flash`。無料枠で使えるモデルは変わるので設定で替えられるようにする）。
- **API キーは `wrangler secret put GEMINI_API_KEY` で Workers のシークレットに保存**。リポジトリ・`wrangler.toml`・フロントのコード・GitHub Actions のログには書かない。
- 1日の回数は **Workers KV**（無料枠）に `count:<YYYY-MM-DD(JST)>:<endpoint>` で保存（有効期限 2日）。

`wrangler.toml`（例。値は設定手順書で決める）
```toml
name = "mochimono-relay"
main = "src/index.ts"
compatibility_date = "2026-11-01"

[vars]
ALLOWED_ORIGINS = "https://<user>.github.io"   # カンマ区切り。開発時だけ http://localhost:5173 を足した別環境を使う
GEMINI_MODEL = "gemini-2.5-flash"
DAILY_LIMIT_ADVICE = "20"
DAILY_LIMIT_EXTRACT = "30"

[[kv_namespaces]]
binding = "COUNTERS"
id = "…"
```

### 3.2 共通の仕様
- すべて `POST`、`Content-Type: application/json`、応答も JSON。パスはバージョン付き `/v1/…`。
- `OPTIONS`（CORS のプリフライト）には、許可オリジンのときだけ `Access-Control-Allow-Origin: <そのオリジン>`、`Access-Control-Allow-Methods: POST`、`Access-Control-Allow-Headers: Content-Type`、`Access-Control-Max-Age: 86400`、`Vary: Origin` を返す。
- エラー応答の形: `{ "error": { "code": "…", "message": "…" } }`

| HTTP | code | いつ | フロントの扱い |
|---|---|---|---|
| 400 | `bad_request` | 本文の形が違う・上限超え | アドバイス: ルールに戻す（`invalid`）。読み取り: エラー表示 |
| 403 | `forbidden_origin` | 許可されていないオリジン | `unavailable` |
| 404 / 405 | `not_found` / `method_not_allowed` | | `unavailable` |
| 413 | `too_large` | 本文が大きすぎる | 読み取り:「PDF が大きすぎます」 |
| 429 | `daily_limit` | 1日の上限に達した | アドバイス: ルールに戻す（`limit`）。読み取り:「今日はこれ以上読み取れません。明日もう一度」 |
| 502 | `upstream_error` | Gemini がエラー・時間切れ・JSON でない応答 | `unavailable` |
| 500 | `internal` | その他 | `unavailable` |

### 3.3 `POST /v1/advice` — アドバイスの文章を作る

リクエスト（`AdviceRequestPayload`。`AdviceContext.toExternalPayload` が作る。**これ以外の項目は送らない**）
```json
{
  "date": "2026-12-02",
  "weekday": "水",
  "weather": {
    "summary": "晴れ時々くもり", "tempMax": 12.3, "tempMin": 4.8,
    "precipitationSum": 0, "precipitationProbabilityMax": 10, "windSpeedMax": 3.2,
    "morning": { "temp": 5.1, "precipitation": 0, "summary": "晴れ" },
    "evening": { "temp": 9.0, "precipitation": 0, "summary": "くもり" }
  },
  "events": [ { "category": "持ち物", "content": "上履きを持ち帰ります" } ],
  "menu": { "lunch": "ごはん、鶏の照り焼き、…", "snack": "牛乳、おにぎり" }
}
```
- 上限: `events` 最大 10件・各 200文字、`menu` 各 200文字、本文 16KB。

応答
```json
{ "clothing": "朝は5℃と冷えます。厚手の上着と手袋を", "belongings": "上履きを持ち帰ります。傘はいりません", "note": "給食は鶏の照り焼き。いってらっしゃい！" }
```
- Worker 側で Gemini の `responseSchema`（3つの文字列）を指定し、返ってきた JSON を検証（各 1〜60文字、改行なし）してから返す。検証に失敗したら 502 `upstream_error`。フロントでも `Advice.create` で再度検証する。

Gemini への指示（`prompts.ts`。システム指示として渡す）
```
あなたは保育園に子どもを通わせる保護者に、明日の準備のアドバイスをする係です。
- 使ってよい情報は、入力の JSON（天気・園の予定・給食とおやつ）だけです。それ以外のこと
  （書かれていない行事・持ち物・天気、園や子どもについての推測）は書かないでください。
- 出力は clothing（服装）、belongings（持ち物）、note（ひとこと）の3つ。それぞれ1文・40文字程度・改行なし。
- 保護者向けの、やさしく短い口調（です・ます）にしてください。
- 「〇〇」は名前を伏せたものです。そのまま「〇〇」と書いてください。
- 予定がなければ予定について書かないでください。給食がなければ給食について書かないでください。
```
- `temperature` は 0.3 程度、出力トークン上限 300。

### 3.4 `POST /v1/extract-events` — おたより・年間予定の読み取り

リクエスト
```json
{
  "kind": "letter",
  "period": { "year": 2026, "month": 12 },
  "pages": [ { "mimeType": "image/jpeg", "data": "<base64>" } ]
}
```
- `kind: "annual"` のときは `"period": { "fiscalYear": 2026 }`。
- 上限: `pages` は letter 8枚・annual 4枚、1枚 1.5MB（base64 前）、本文 全体 12MB。

応答
```json
{
  "events": [
    { "month": 12, "day": 2,    "category": "持ち物", "targets": ["幼児"], "content": "上履きを持ち帰ります" },
    { "month": 12, "day": null, "category": "行事",   "targets": [],       "content": "避難訓練（日にちは未定）" }
  ],
  "notes": "2ページ目の右下は文字が小さく読み取れませんでした"
}
```
- `category` は `行事` / `持ち物` / `提出物` / `その他`（フロントで `event` / `belonging` / `submission` / `other` に変換）。
- 年の決定は Gemini にさせず、フロントの `eventDrafts.ts` で `period` から決める（年度をまたぐ年間予定でも年を間違えない）。

Gemini への指示（要旨）
```
これは保育園の{おたより|年間行事予定表}の画像です。{2026年12月分|2026年度（2026年4月〜2027年3月）}。
書かれている予定を、responseSchema の JSON で、すべて書き出してください。
- 日付が書かれていない予定は day を null にしてください（年間予定では month も分かる範囲で）。
- 対象クラス（「さくら組」「幼児」「各クラス」「全体」など）が書かれていれば、書かれたとおり targets に入れてください。
  書かれていなければ空の配列にしてください。推測で補わないでください。
- 内容は原文の言葉をできるだけそのまま使い、要約しすぎないでください。
- 画像に書かれていないことは書かないでください。読めない部分は notes に書いてください。
```

### 3.5 Open-Meteo（フロントから直接）
- 中継サーバーは通さない（API キー不要・CORS 可・個人情報を含まない）。
```
GET https://api.open-meteo.com/v1/forecast
  ?latitude=35.65&longitude=139.54
  &models=jma_seamless
  &timezone=Asia%2FTokyo
  &daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_speed_10m_max
  &hourly=temperature_2m,precipitation,weather_code
  &start_date=2026-12-02&end_date=2026-12-02
```
- `precipitation_probability_max` が null・欠けていても失敗にしない（`DailyForecast` で `null`）。それ以外の必須値が欠けたら `WeatherUnavailableError`。
- 無料・非商用での利用。出典「天気データ：Open-Meteo」を表示し、`https://open-meteo.com/` へリンクする（CC BY 4.0。気象庁のデータを元にしている旨は 8章 Q-A6 で確認）。

### 3.6 セキュリティ対策
| 脅威 | 対策 |
|---|---|
| API キーの漏れ | Workers のシークレットだけに保存。フロント・リポジトリ・ログに出さない。Worker の応答・エラーメッセージにも Gemini の生のエラー本文を含めない |
| 他のサイトから中継サーバーを使われる | `Origin` ヘッダーが `ALLOWED_ORIGINS` に完全一致しないリクエストは 403（CORS ヘッダーも返さない）。オリジンのないリクエスト（curl 等）も 403 |
| `Origin` を偽装したスクリプトからの濫用 | `Origin` はブラウザ以外なら偽装できるので、**本当の歯止めは1日の上限**。上限に達したらその日は 429。無料枠を超えて課金されないよう、Gemini の API キーは課金を設定していないプロジェクトで発行する（設定手順書に書く） |
| 大きな本文で Worker の時間を使い切る | `Content-Length` と実際の長さで上限（3.3・3.4）を確認してから読む。ページ数・件数の上限 |
| プロンプトの乗っ取り（おたよりの文字に指示が書かれている等） | 出力は `responseSchema` で JSON に固定し、Worker とフロントの両方で検証。出力はアプリ内で文字として表示するだけ（HTML として扱わない） |
| 個人情報の送信 | アドバイス: `toExternalPayload` が送る項目を限定し、名前を「〇〇」に（テストで固定）。読み取り: 画像はそのまま送るので名前を伏せられない（8章 Q-A10）。Worker はリクエスト・応答の中身をログに出さない（回数とステータスだけ） |
| Gemini の無料枠でのデータ利用 | 無料枠では送った内容が Google のサービス改善に使われることがある（8章 Q-A10 で確認） |
| KV の回数が厳密でない | KV は結果整合なので、同時に呼ばれると上限を少し超えることがある。家族2人の利用では問題にならない前提（超えても数回） |

- 将来、上限を超える濫用が見られたら Cloudflare Turnstile を足すことを検討（第1版ではやらない）。

### 3.7 デプロイ
- 第1版は手元で `npx wrangler deploy`（`worker/` で実行）。手順は実装時に `docs/worker-setup.md` に書く（アカウント作成、KV の作成、シークレットの登録、許可オリジン、GitHub の Variables に `VITE_ADVICE_RELAY_URL` を登録）。
- GitHub Actions からの自動デプロイは、必要になったら検討（8章 Q-A13）。

---

## 4. ルールで判定するアドバイスの一覧

`adviceRules.ts` に表として持ち、上から順に評価する。各行（服装・持ち物・ひとこと）は、当てはまったルールの文を**優先度の高い順に最大2つ**つないで1行にする（60文字を超える分は入れない）。閾値は定数にまとめ、テストで境界値を確かめる。

### 4.1 服装（clothing）
| ID | 条件（`tempMax`=最高、`tempMin`=最低、`morning.temp`=登園時） | 文 | 優先 |
|---|---|---|---|
| C1 | 雪（日の天気が snow） | 雪の予報です。防寒着と手袋で暖かくしてください | 1 |
| C2 | `tempMin` ≦ 3 | 朝はとても冷えます（最低{tempMin}℃）。厚手の上着と手袋を | 2 |
| C3 | 3 < `tempMin` ≦ 8 | 朝は冷えます（最低{tempMin}℃）。上着を着せてください | 3 |
| C4 | `tempMax` ≧ 30 | 暑くなります（最高{tempMax}℃）。涼しい服で | 2 |
| C5 | 25 ≦ `tempMax` < 30 | 汗ばむ陽気です（最高{tempMax}℃）。半袖が良さそうです | 3 |
| C6 | `tempMax` − `tempMin` ≧ 10 | 寒暖差が大きい日です。脱ぎ着しやすい服を | 4 |
| C7 | 風 `windSpeedMax` ≧ 10 | 風が強い予報です。体感はより寒く感じます | 5 |
| C0 | どれにも当てはまらない | 最高{tempMax}℃・最低{tempMin}℃。いつもの服装で大丈夫です | 9 |

### 4.2 持ち物（belongings）
| ID | 条件 | 文 | 優先 |
|---|---|---|---|
| B1 | 予定の種類が「持ち物」 | {内容}（1件目。2件以上は「ほか{n}件」） | 1 |
| B2 | 予定の種類が「提出物」 | 提出物：{内容} | 2 |
| B3 | 登園かお迎えの時間帯に降水 ≧ 0.5mm、または日の天気が rain / drizzle / thunder | 雨の予報です。レインコートと長靴を（{登園\|お迎え}の時間に雨） | 3 |
| B4 | B3 に当てはまらず、`precipitationProbabilityMax` ≧ 50 または `precipitationSum` ≧ 1 | 雨が降るかもしれません。念のため雨具を | 4 |
| B5 | 雪 | 長靴と、濡れたときの着替えを多めに | 3 |
| B6 | `tempMax` ≧ 28 | 水筒・帽子を忘れずに（熱中症対策） | 4 |
| B7 | 日の天気が thunder（雷雨） | 雷の予報です。お迎え時の空模様にご注意を | 5 |
| B0 | どれにも当てはまらない | 雨の心配はなさそうです。いつもの持ち物で | 9 |

- B6 の「水筒・帽子」は天気だけから出す一般的な文。園の持ち物ルールと合わない場合は消す（8章 Q-A14）。
- 予定の内容は登録されたものをそのまま使う（推測で持ち物を足さない。例:「遠足」から「お弁当」を推測しない）。

### 4.3 ひとこと（note）
| ID | 条件 | 文 | 優先 |
|---|---|---|---|
| N1 | 予定の種類が「行事」 | 明日は{内容}です | 1 |
| N2 | 行事があり、雨（B3 か B4） | 雨の場合の実施は園からの連絡をご確認ください | 2 |
| N3 | 献立がある | 給食は{主菜}、おやつは{おやつ}です | 3 |
| N4 | 予定の種類が「その他」 | {内容} | 4 |
| N5 | 土日（予定も献立もない） | 明日はお休みの日です。ゆっくり過ごしてください | 5 |
| N0 | どれにも当てはまらない | 準備ばっちりです。いってらっしゃい！ | 9 |

- 主菜: 献立の文字を「、」「・」「 」で区切り、主食（ごはん・パン・めん類など、表 `STAPLE_WORDS`）と汁物（〜汁・スープ）を除いた最初の料理。見つからなければ献立の先頭 20文字。
- 予定の内容が長いとき（30文字超）は先頭 30文字＋「…」。

### 4.4 テストすべきケース（抜粋）
- 各閾値のちょうど・前後（例 `tempMin` = 3, 3.1, 8, 8.1）。
- 雨の判定: 時間帯の降水だけ／日の合計だけ／確率だけ（`null` のとき確率のルールを飛ばす）。
- 予定・献立が無い日、土日、予定が10件ある日（行の長さが 60文字を超えない）。
- 同じ入力なら必ず同じ出力（ルール判定は決定的）。

---

## 5. 画面の変更点

### 5.1 画面一覧（追加・変更）
| # | 画面 | URL | 変更・内容 |
|---|---|---|---|
| S2 | チェック画面（変更） | `#/lists/:id` | 準備OKで、アドバイス対象のリストなら「準備OK」バナーの下に **電車パレード → 明日のアドバイス** を出す（5.2） |
| S5 | アプリ設定（変更） | `#/settings` | 「明日のアドバイス」の節を追加：「アドバイスの設定」「園の資料」へのリンク |
| S7 | アドバイスの設定（新規） | `#/settings/advice` | 共有モードでは世帯で共通（夫婦のどちらが変えても同じ）。クラス名・区分（乳児／幼児の切り替え）、アドバイスを出すリスト（チェックボックス）、AI を使う（スイッチ。中継サーバーが無いビルドでは出さない）、名前リスト（追加・削除。「AI に送る前に〇〇に置き換えます」の説明） |
| S8 | 園の資料（管理画面・新規） | `#/school` | 5.5。登録済みの資料の一覧（参照）・登録・削除。夫婦のどちらでも操作でき、相手の操作もすぐ反映 |
| S10 | 資料の中身（新規） | `#/school/documents/:id` | 5.5。1件の資料の献立・予定の一覧（参照）。「直す」で S9、「削除」で確認ダイアログ |
| S9 | 取り込みの確認（新規） | `#/school/import/:kind` ・ `#/school/documents/:id/edit` | 5.4 |

### 5.2 チェック画面 S2（準備OKのとき）

```
┌──────────────────────────┐
│ ← 一覧   保育園         ⚙ │
├──────────────────────────┤
│   ✔ 準備OK                │  既存のバナー
│ ┌──────────────────────┐ │
│ │ 🚃→→→  (右から左へ)    │ │  電車パレード（高さ 72px 程度）
│ └──────────────────────┘ │
│ 明日 12/2(水) のアドバイス  │
│ 👕 朝は冷えます。上着を…    │  服装
│ 🎒 上履きを持ち帰ります…    │  持ち物
│ 💬 給食は鶏の照り焼き…      │  ひとこと
│ ─────────────────        │
│ 晴れ 12℃/5℃ 降水10%      │  元情報（小さい文字）
│ 予定：上履きを持ち帰ります   │
│ 給食：ごはん、鶏の…         │
│ 天気データ：Open-Meteo      │  出典（リンク）
│ ┌ 今月のお知らせ ─────────┐ │
│ │ ・避難訓練（日にち未定）  │ │
│ └────────────────────┘ │
│ 3/3 最終チェック 今日 21:30 │
│ ☑ 着替え ×3                │
│ …                          │
├──────────────────────────┤
│ [リセット]       [編集]    │
└──────────────────────────┘
```
- 行頭の絵文字の代わりに既存の `icons.tsx` 形式の SVG アイコンを使う（色だけに頼らない方針と同じく、文字で「服装」などのラベルも付ける）。
- 読み込み中は3行分の枠を薄く表示（高さを先に確保して、表示後に持ち物の位置が何度も動かないようにする）。
- 天気が取れない: 「天気を取得できませんでした」と、予定・給食だけを出す（保存しない。次に開いたとき再挑戦）。
- クラス未設定: 「アドバイスを出すには、クラスを設定してください」＋S7 へのリンク。
- `source` は画面に出さない（AI かルールかで見た目を変えない）。
- 準備OKでなくなったら（1つ外したら）パレードとアドバイスは隠す。
- 持ち物の位置について: 既存の準備OKバナーと同じく、準備OKになった瞬間に上に領域が増えるので持ち物の行は下へずれる。全部チェックした後なので操作の妨げは小さいと考えるが、気になる場合は表示位置を変える（8章 Q-A15）。
- 読み上げ: アドバイスの領域は `role="status"` を常に置き、中身だけ出し入れ（既存の `ReadyBanner` と同じ作り）。

### 5.3 電車パレード `TrainParade`
- 車両データ `src/config/vehicles.ts`:
```ts
export interface VehicleConfig { id: string; name: string; image: string; color: string }
export const VEHICLES: readonly VehicleConfig[] = [
  { id: 'odakyu-bus',     name: '小田急バス', image: 'vehicles/odakyu-bus.svg',     color: '#1E5AA8' },
  { id: 'odakyu-line',    name: '小田急線',   image: 'vehicles/odakyu-line.svg',    color: '#2288CC' },
  { id: 'keio-bus',       name: '京王バス',   image: 'vehicles/keio-bus.svg',       color: '#D6006F' },
  { id: 'keio-line',      name: '京王線',     image: 'vehicles/keio-line.svg',      color: '#DD0077' },
  { id: 'kagayaki',       name: 'かがやき',   image: 'vehicles/kagayaki.svg',       color: '#5AA9DC' },
  { id: 'hayabusa',       name: 'はやぶさ',   image: 'vehicles/hayabusa.svg',       color: '#00895A' },
  { id: 'komachi',        name: 'こまち',     image: 'vehicles/komachi.svg',        color: '#C8102E' },
  { id: 'sobu-line',      name: '総武線',     image: 'vehicles/sobu-line.svg',      color: '#FFD400' },
  { id: 'yamanote-line',  name: '山手線',     image: 'vehicles/yamanote-line.svg',  color: '#80C241' },
  { id: 'chuo-rapid',     name: '中央快速線', image: 'vehicles/chuo-rapid.svg',     color: '#F15A22' },
];
```
  - 色は仮（ラインカラーに近い色）。実装時に見比べて直してよい。`image` は `import.meta.env.BASE_URL` を前に付けて使う。
- 仮の画像 `public/vehicles/<id>.svg`: 横長（例 240×80）。電車は「角を丸めた車体＋窓の列＋ラインカラーの帯＋車輪」、バスは「短い車体＋大きな窓＋ラインカラーの帯＋車輪2つ」の単純な図形だけ。**会社のロゴ・マーク・文字・実在の写真は入れない**。後で同じファイル名で差し替えれば表示が変わる。
- 動き: 設定の順に1両ずつ、帯の右端の外から左端の外まで `transform: translateX()` の CSS アニメーション（1両 4秒程度、間隔 1.5秒）。10両走り終えたら最初からくり返す。`animation-delay` で順番を作り、JS のタイマーは使わない。
- タップ: 各車両は `<button aria-label="{name}">`。タップすると車両の上に名前の吹き出しを 2秒表示（その間その車両だけ `animation-play-state: paused`）。吹き出しは `aria-live="polite"`。走っている車両は小さく速いので、タップ領域は画像より上下に広げる（高さ 48pt 以上）。
- **視差効果を減らす**: `@media (prefers-reduced-motion: reduce)` でアニメーションを止め、10両を横に並べた静止表示（横スクロール可、タップで名前）にする。CSS だけでなく `usePrefersReducedMotion` で JS 側の表示も切り替え、設定を途中で変えてもすぐ反映。
- 画像は Service Worker のキャッシュに入る（既存の `globPatterns` に svg が含まれる。png に差し替える場合もそのまま）。

### 5.4 取り込みの確認 S9
- 流れ: S8 で種類を選ぶ → ファイル選択（`accept="application/pdf"`）→ 何月分／何年度を選ぶ（PDF から推測した値が初期値）→「読み取る」→ 下書きの一覧 → 直す → 「保存」。
- 一覧（献立）: 日付ごとに「献立」「おやつ」の入力欄。読めなかった日・注意のある日は上に「確認してください」の印。行の追加・削除。
- 一覧（予定）: 日付（日付なしも選べる）・種類（4択）・対象（文字、カンマ区切り）・内容。各行に、自分のクラスの絞り込みで「表示される／表示されない」を小さく表示（`ClassProfile.isTargetOf` の結果。絞り込みの結果をその場で確かめられる）。行の追加・削除。AI の `notes` は一覧の上に表示。
- 同じ種類・期間の資料がすでにあるときは、保存の前に「12月のおたよりを置き換えますか？」の確認ダイアログ。
- 読み取り中は「読み取り中…（30秒ほどかかります）」と中止ボタン。失敗したら理由（3.2 の表）を表示し、下書きは作らない。
- 保存前に画面を離れようとしたら確認ダイアログ（作業が消えるため）。

### 5.5 園の資料の管理画面 S8・S10（Q-A1 回答）
- 入口: アプリ設定 S5 の「園の資料」。共有モードでは世帯の資料、ローカルモードはこの端末の資料。
- **S8 一覧（参照）**: 種類ごとの見出し（献立表／おたより／年間予定）の下に、期間の新しい順で1行ずつ。
  - 行の内容:「12月の献立表」「2026年度の年間予定」、件数（「20日分」「予定 14件・日付なし 2件」）、`登録：ママ 11/30`（共有モードだけ。直したら `更新：パパ 12/1`。既存の「誰が」の表示と同じく表示名を出す）。
  - 行をタップ → S10。行の右端のゴミ箱 → 確認ダイアログ「12月のおたよりを削除しますか？ 夫婦どちらの画面からも消えます」→ 削除。
  - 下部の固定バーに「＋ 献立表」「＋ おたより」「＋ 年間予定」（登録 → S9）。中継サーバーの無いビルドでは、おたより・年間予定のボタンは押せない（理由を表示）。
  - 何も無いときは「まだ資料がありません。献立表やおたよりの PDF を登録しましょう」。
- **S10 中身（参照）**: 献立は日付・献立・おやつの表、予定は日付順（日付なしは最後に「日付なし」の見出し）で、種類・対象・内容。自分のクラスの絞り込みで表示されない予定は薄く表示し「対象外」と添える。下部に「直す」（S9 を編集で開く）と「削除」。
- **同時操作**: 相手が資料を消したときに S10・S9 を開いていたら、一覧に戻して「この資料は削除されました」（既存の `useLeaveWhenListGone` と同じ考え方）。S9 で直している最中に相手が同じ資料を直した場合は、保存した方が後勝ち（警告は出さない。8章 Q-A21）。
- **オフライン**: 共有モードで通信できないときは、最後に読み込んだ一覧を表示し、登録・削除は既存と同じ「オフラインのため保存できません」のエラーを出す。

### 5.6 UI 方針の確認
- タップ領域 48×48pt 以上、主要ボタンは下部の固定バー、文言は日本語、削除・置き換えは確認ダイアログ（既存の方針どおり）。

---

## 6. テスト方針（追加分）

### 6.1 ドメイン
- `ClassProfile.isTargetOf`: 対象なし／クラス名（「さくら」「さくら組」「さくらぐみ」は 8章 Q-A11）／区分／「各クラス」「全体」／他のクラスだけ／全角半角。
- `SchoolCalendar`: 置き換え・削除・`menuOn`・`eventsOn`（絞り込みと重複）・`undatedNoticesFor`・古いデータの整理。
- `menuTableParser`: 手で作った `PositionedText[]`（匿名のサンプル。コミットしてよい）で、日付の検出・献立とおやつの分け方・読めない日。
- `eventDrafts`: 年度の解決（1〜3月は翌年）、存在しない日付、未知の種類。
- `DailyForecast` / `weatherCode`、`RuleBasedAdvisor`（4.4）、`Advice.create` の検証、`adviceTargetDate`（0時前後、月末・年末）。
- `AdviceContext.toExternalPayload`: **送る項目の一覧がスナップショットと一致すること**、クラス名・対象・ID が含まれないこと、名前が「〇〇」になること。
- `NameMasker`: 重なる名前、正規表現の特殊文字、空のリスト。

### 6.2 アプリケーション
- `AdviceService`: 保存済みがあれば天気も advisor も呼ばない／同時に2回呼んでも生成は1回／天気失敗では保存しない／クラス未設定。偽の `WeatherGateway`・advisor と `InMemory*Repository`、固定の Clock。
- `FallbackAdvisor`: 主が `AdvisorError(limit)`・例外・タイムアウト・不正な行 → 副の結果と理由。
- `SchoolDocumentImportService`: 偽の `PdfTextExtractor` / `PdfPageRenderer` / `EventExtractionGateway`。ページ数の上限、置き換え。

### 6.3 インフラ
- `OpenMeteoMapper`: 保存しておいた応答 JSON（自分で作った例）からの変換、`precipitation_probability_max` が無い応答、欠けた値。**テストで実際の Open-Meteo には接続しない**（`fetch` を差し替える）。
- `RelayClient`: ステータスごとのエラー変換、タイムアウト、応答の検証。**実際の中継サーバー・Gemini には接続しない**。
- LocalStorage の各リポジトリ: 往復変換・壊れたデータ・未来の schemaVersion。
- Supabase の各リポジトリ: 行 ⇔ ドメインの Mapper の往復、RPC に渡す引数の形、エラーの変換（`OfflineError` / `RemoteServiceError`）、Realtime の通知と再接続での取り直し、`saveIfAbsent` が相手の保存を返す場合。既存の `FakeSupabaseClient` などの偽物を使い、**実際の Supabase には接続しない**。
- DB は pgTAP（2.6「テスト」）。既存の `db-test.yml` で `supabase/` の変更時に実行される。

### 6.4 実物の PDF を使うテスト
- 実物は `tests/fixtures/`（例 `menu-2026-12.pdf`、`letter-2026-12.pdf`、`annual-2026.pdf`）に置く。**コミットしない**（`.gitignore` 済み）。
- `PdfJsTextExtractor` + `menuTableParser` の通しのテストは `src/infrastructure/pdf/*.fixture.test.ts` に置き、`describe.skipIf(!existsSync(path))` でファイルが無ければスキップする（CI と他の人の手元では飛ばされる）。
- おたより・年間予定の PDF は AI の読み取りなので自動テストにはしない（手で確認）。ページ画像化（`PdfJsPageRenderer`）だけ、ページ数・画像サイズをテストする。
- 期待値ファイル（実物から抜き出した献立の JSON）も個人・園の情報を含むので `tests/fixtures/` に置いてコミットしない。

### 6.5 中継サーバー
- `worker/` の Vitest（Workers のランタイムを再現するプール、または `fetch` ハンドラーを直接呼ぶ）で:
  オリジンの許可／拒否、プリフライト、本文の上限、1日の上限（偽の KV）、Gemini の応答の検証（偽の `fetch`）、エラー本文にキーや Gemini の生エラーが含まれないこと。
- 実際の Gemini には接続しない。

---

## 7. 実装の順番

各ステップで「動く／テストが通る」状態にしてコミットする。ステップの単位で PR にしてよい。

| # | 内容 | 完了条件 |
|---|---|---|
| 0 | 準備：`.gitignore` に `tests/fixtures/`、本書と CLAUDE.md（済） | PDF を `tests/fixtures/` に置いても `git status` に出ない |
| 1 | **ルール判定**：`DailyForecast`・`weatherCode`・`SchoolEvent`/`DailyMenu`/`ClassProfile`（予定は手で作ったデータ）・`AdviceContext`・`Advice`・`WeatherAdvisor`・`RuleBasedAdvisor`・`adviceTargetDate`＋テスト | 4章のルールがテストで全部確かめられる（UI なし） |
| 2 | **天気**：`WeatherGateway`・`OpenMeteoWeatherGateway`＋Mapper テスト、`AdviceRepository`・`AdviceSettingsRepository`（InMemory / LocalStorage / Supabase。マイグレーション `20261201000800_advice.sql`＋pgTAP）、`AdviceService`（advisor はルールだけ）＋テスト、S2 の `AdvicePanel`（出典表示・元情報）、S7（クラス・対象リスト）、S5 のリンク | 準備OKで、明日の天気からルールのアドバイスが出る。再表示で保存済みが使われる。共有モードでは夫婦の2台に同じアドバイス・同じ設定が出る |
| 3 | **電車パレード**：`vehicles.ts`、仮の SVG 10枚、`TrainParade`、`usePrefersReducedMotion` | 右から左へ順番に走る。タップで名前。視差効果を減らすと止まる（実機の設定で確認） |
| 4 | **献立と管理画面**：`SchoolDocumentEntry`・`SchoolCalendar`・`YearMonth`・`menuTableParser`＋テスト、`SchoolCalendarRepository`（InMemory / LocalStorage / Supabase。マイグレーション `20261201000900_school_documents.sql`＋pgTAP）、`PdfJsTextExtractor`（動的 import・SW キャッシュ）、`SchoolDocumentImportService.readMenu/saveMenu`、`SchoolCalendarService`、管理画面 S8・S10、S9（献立） | 実物の献立表 PDF を取り込み、確認・修正して保存でき、アドバイスの「給食」に出る。共有モードで片方が登録・削除すると、もう片方の S8 にすぐ反映される。fixture テストが手元で通る |
| 5 | **おたより・年間予定**：`worker/` の雛形（オリジン・上限・`/v1/extract-events`）＋テスト、`contract/relay.ts`、`PdfJsPageRenderer`、`GeminiEventExtractionGateway`、`eventDrafts`＋テスト、S9（予定）、絞り込み・重複・「今月のお知らせ」、`docs/worker-setup.md` | 実物のおたより・年間予定を読み取り、直して保存でき、明日の予定がアドバイスに入る。日付のない予定が「今月のお知らせ」に出る |
| 6 | **Gemini のアドバイス**：`/v1/advice`＋テスト、`NameMasker`・`toExternalPayload`＋テスト、`GeminiAdvisor`、`FallbackAdvisor`、S7 の名前リスト・AI のスイッチ | Gemini の3行アドバイスが出る。中継サーバーを止める・上限に達するとルールのアドバイスに自動で戻る。送信内容に名前が含まれない |

- ステップ 5 の中継サーバーは、ステップ 6 で `/v1/advice` を足すだけで済むように、ルーティング・オリジン・上限・Gemini 呼び出しを共通部品として作る。
- 名前の置き換えは、ステップ 5 でおたよりの画像を送る前に方針（8章 Q-A10）を決めておく。

---

## 8. 迷った点・確認したい点

### 8.1 設計上の判断
| 判断 | 理由 | 代替案 |
|---|---|---|
| 共有モードでは資料・設定・アドバイスを Supabase に世帯単位で保存（Q-A1 回答） | 夫婦がそれぞれ PDF を登録する手間をなくす。アドバイスも世帯で1日1件にそろう | 端末ごとの localStorage（当初案） |
| 資料単位で保存・削除する（集約を丸ごと保存しない） | 夫婦が別々の資料を同時に登録・削除しても互いの操作を消さない。置き換えは RPC で原子的 | `SchoolCalendar` を丸ごと保存 |
| アドバイスは「先に保存した方が勝ち」（`saveIfAbsent`） | 夫婦の画面で別々のアドバイスが出ないように。日付ごとに1回の方針とも合う | 後勝ちで上書き |
| ローカルモードの新しいデータは既存のリストとは別の localStorage キーに保存 | リストの保存形式・バックアップを変えずに済む。消すときも独立 | リストの保存形式 v4 に入れる |
| 予定・献立・資料を1つの集約 `SchoolCalendar` にする | データが小さく、資料単位の置き換え・重複のまとめ・絞り込みを1か所でテストできる | 予定と献立で別のリポジトリ |
| `WeatherAdvisor` をドメインに置き、Gemini 実装はインフラ | リポジトリと同じ「インターフェースはドメイン、外部 I/O はインフラ」 | アプリケーション層に置く |
| 外部に送る内容は `AdviceContext.toExternalPayload` だけが作る | 「名前を送らない」「天気・予定・給食だけ」をドメインのテストで保証できる | GeminiAdvisor の中で組み立てる |
| アドバイスに元情報の写し（`basis`）を保存 | 後から予定を直しても、表示中のアドバイスと元情報が食い違わない | 表示のたびに今の予定を読む |
| 年の決定を AI にさせない | 年度をまたぐ年間予定で年を間違えやすい。利用者が選んだ期間から決める | AI に年も書かせる |
| Open-Meteo はフロントから直接 | API キー不要・CORS 可・個人情報なし。中継サーバーの上限を使わない | 中継サーバー経由 |
| 1日の上限を KV で数える | 無料・簡単。家族の利用なら厳密さは不要 | Durable Objects（厳密だが少し複雑） |
| 中継サーバーの URL が無いビルドはルールだけ | Supabase と同じく「設定が無ければ従来どおり動く」 | URL 必須 |

### 8.2 確認したい点

#### 回答済み
- **Q-A1. 共有モード（夫婦）での扱い** → **共有のストレージ（Supabase）に登録する**。アプリ内の管理画面から一覧の参照・登録・削除ができ、夫婦のどちらでも操作できる（2.6・5.5）。あわせて、アドバイスの設定と生成したアドバイスも世帯で共有する設計にした（Q-A19 で確認）。

#### 未回答
- **Q-A2. アドバイスを出すリスト**: 「旅行」など保育園以外のリストで準備OKになったときは出さない方がよいと考え、設定 S7 で対象のリストを選ぶようにした。すべてのリストで出す方がよいか。
- **Q-A3. 献立表の形**: 実物の PDF を見ないと表の読み方（日付の書き方、献立とおやつの区切り、午前おやつ・補食の有無）が決められない。**乳児と幼児で献立やおやつが分かれている**場合、区分で選ぶ必要がある。`tests/fixtures/` に置いてもらえたら、それに合わせてルールを決める。
- **Q-A4. おたより・年間予定の画像の大きさ**: 長辺 1600px の JPEG にする予定。文字が小さいおたよりで読み間違いが多ければ大きくする（Gemini の無料枠の回数・容量との兼ね合い）。
- **Q-A5. 降水確率**: Open-Meteo の JMA モデルでは降水確率が取れない（または一部の期間だけ）可能性がある。取れないときは降水量と天気コードだけで雨を判定する。降水確率をどうしても使いたい場合は、確率だけ別のモデル（`best_match` 等）から取る方法がある。
- **Q-A6. 出典の表示**: 「天気データ：Open-Meteo」とリンクを出す。Open-Meteo の利用条件に沿って、気象庁のデータが元である旨（例「気象庁のデータを Open-Meteo 経由で取得」）も併記するか。
- **Q-A7. 「明日」の決め方**: 指示どおり常に「端末の日付の翌日」にした。朝（登園前）に準備をした場合も明日のアドバイスになる。例えば **午前10時より前は「今日」のアドバイス**にする、といった切り替えが必要か。
- **Q-A8. お休みの日**: 明日が土日のときも天気のアドバイスは出す（ひとことは「お休みの日です」）。祝日・年末年始・土曜保育の扱い（祝日の一覧を持つか、献立が無い日をお休みとみなすか）を決めたい。
- **Q-A9. 予定の重複**: おたよりと年間予定に同じ行事があるとき、内容がほぼ同じなら1件にまとめ、おたよりの方を残す。内容が少し違う（「運動会」と「運動会（雨天時は12/9）」）ときは両方出る。これでよいか。
- **Q-A10. 個人情報と Gemini（重要）**:
  - おたより・年間予定は**ページの画像をそのまま送る**ので、名前リストによる置き換えができない（先生・子どもの名前が写っていれば送られる）。対策案: (a) そのまま送ることを了承する、(b) 送る前に画面で写したくない部分を塗りつぶす機能を作る、(c) 名前の載るページを送らない。
  - **Gemini API の無料枠では、送った内容が Google の製品改善に使われ、人が確認することがある**（利用規約による）。おたよりの画像やアドバイスの材料がこれに当たる。了承できるか、または有料枠（データが学習に使われない）にするか。
  - 名前の置き換えはアドバイス用の文字（予定・献立）にだけ効く。
- **Q-A11. 名前・クラス名の表記ゆれ**: 「さくら」「さくら組」は一致させるが、「サクラ」「さくらぐみ」、名前のひらがな／カタカナ／漢字の違いまで吸収するか（名前リストに表記ゆれを全部登録してもらう方が確実）。また、対象が「3歳児」「年少」「以上児」のように書かれている場合は今の規則では**表示されない**。クラス名と区分のほかに「別名」（例 3歳児・年少）を設定できるようにするか。
- **Q-A12. バックアップ**: 設定・資料・アドバイスはバックアップファイルに含めない設計にした（共有モードでは Supabase にあり、PDF から取り込み直せる・名前リストをファイルに出さない）。含めたいか。
- **Q-A13. 中継サーバーのデプロイ**: 第1版は手元で `wrangler deploy`。GitHub Actions で `worker/` の変更時に自動デプロイ（Cloudflare の API トークンを GitHub の Secrets に保存）にするか。
- **Q-A14. 一般的な持ち物の文**: ルールの B6「水筒・帽子を忘れずに」は天気から出す一般論で、園の決まりと合わないこともある。こうした「園の予定に無い持ち物」をルールで出してよいか（Gemini には「渡した情報以外は書かない」と指示するので、Gemini では出ない可能性が高い。両者の差が気になる場合はルールからも外す）。
- **Q-A15. 表示位置と持ち物のずれ**: 準備OKで上部にパレードとアドバイス（高さ 300px 程度）が増え、持ち物の行が下にずれる。全部チェックした後なので問題ないと考えたが、「チェックしても持ち物の位置は動かさない」方針を厳密に守るなら、リストの下に出す・シートで出す、などに変える。
- **Q-A16. アドバイスの作り直し**: 指示どおり日付ごとに1回だけ作る。夕方に作った後で天気予報が変わったり、予定を登録し直したりしても古いまま。Gemini が失敗してルールで作った場合もその日はルールのまま。「作り直す」ボタン（1日数回まで）を付けるか。
- **Q-A17. 1日の上限の値**: アドバイス 20回／日、読み取り 30回／日（どちらも世帯全体）を仮の値にした。Gemini の無料枠の範囲で調整する。
- **Q-A18. 車両の色**: 仮の色はラインカラーに近い値を入れた。バス2種（小田急バス・京王バス）は車体の色、かがやき・はやぶさ・こまちは車体の帯の色の近似。好みの色があれば指定してほしい。
- **Q-A19. 何を世帯で共有するか**: Q-A1 の回答は園の資料についてだったが、次も世帯で共有する設計にした。端末ごとの方がよいものがあれば教えてほしい。
  - クラス（クラス名・区分）、アドバイスを出すリスト、AI を使うか → 同じ子どものことなので共有が自然。
  - **名前リスト（子ども・先生の名前）** → 夫婦どちらの端末から Gemini に送るときも同じように伏せるため共有にした。その代わり、**名前が Supabase（自分たちのプロジェクト、RLS で世帯のメンバーだけが読める）に保存される**。名前をサーバーに置きたくなければ、名前リストだけ端末ごと（localStorage）にする（その場合、夫婦それぞれが登録する）。
  - 生成したアドバイス → 世帯で1日1件（夫婦で同じアドバイスが見える。Gemini の呼び出し回数も減る）。
- **Q-A20. ローカルモードから共有モードへの引き継ぎ**: ローカルモード（Supabase なしのビルド）で登録した資料を、共有モードに切り替えたときに引き継ぐ機能は作らない（今は共有モードで運用しているため）。必要か。
- **Q-A21. 同じ資料を夫婦が同時に直したとき**: 後から保存した方の内容になり、先に保存した人の修正は警告なしに消える（リストと同じ後勝ち）。資料の修正は頻度が低いので十分と考えたが、「相手が先に直しています」と知らせる必要があるか。
