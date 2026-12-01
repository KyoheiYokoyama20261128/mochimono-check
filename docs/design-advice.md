# 明日のアドバイス・園の資料・電車パレード 設計書

- 作成日: 2026-12-01
- 対象: 既存の持ち物チェックアプリ（`docs/design.md`）に追加する3つの機能
  1. 園の資料（献立表・おたより・年間行事予定の PDF）の登録
  2. 明日のアドバイス（天気＋予定＋給食から作る）
  3. 電車パレード（準備OKのごほうびアニメーション）
- 状態: **設計のみ（未実装）**。実装は 7章の順番で進める。未確定事項は 8章。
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
    │   └── serialization/school/*, advice/*   # DTO・Mapper・migrations（既存と同じ作り）
    └── ui/
        ├── components/TrainParade.tsx / AdvicePanel.tsx / AdviceBasis.tsx / MonthlyNotices.tsx
        ├── hooks/useAdvice.ts / usePrefersReducedMotion.ts / useSchoolCalendar.ts
        └── pages/AdviceSettingsPage.tsx / SchoolDocumentsPage.tsx / SchoolImportReviewPage.tsx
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

**`SchoolCalendar`（集約ルート）**: 資料・予定・献立をまとめて持つ（データ量が小さく、資料単位の全置き換えが基本操作なので1集約にする）。
| メソッド | 説明 |
|---|---|
| `static empty()` | |
| `replaceDocument(doc, contents: { menus } \| { events }, now)` | 同じ `kind`・同じ `period` の資料があれば、その資料と中身を丸ごと置き換える（再取り込み＝修正版のおたより等）。無ければ追加 |
| `updateDocumentContents(documentId, contents, now)` | 確認画面で直して保存し直す |
| `removeDocument(documentId)` | 資料と中身を削除 |
| `menuOn(date): DailyMenu \| null` | 同じ日の献立が複数あれば `updatedAt` が新しい資料のもの |
| `eventsOn(date, profile): SchoolEvent[]` | その日の予定をクラスで絞り込み（`profile.isTargetOf`）、重複をまとめる（下記）。並びは 行事→持ち物→提出物→その他 |
| `undatedNoticesFor(month, profile): SchoolEvent[]` | `date === null` で `month` が一致し、クラスの対象のもの（「今月のお知らせ」） |
| `documents(): SchoolDocument[]` | 種類・期間の新しい順 |

- 重複のまとめ方: おたよりと年間予定に同じ行事が載ることがあるため、**同じ日付・同じ種類で、内容を正規化（空白・記号除去）して一致するもの**は1件にし、おたより（より新しい情報）を残す（8章 Q-A9）。
- 業務ルール（絞り込み・重複・置き換え）はすべてここに書き、テストする。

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
  save(calendar: SchoolCalendar): Promise<void>;
  subscribe(listener: () => void): () => void; // 自分の保存と別タブ（storage イベント）
}
```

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
  /** 同じ日付があれば上書き。保存のたびに古いもの（保持日数を過ぎた分）を消す */
  save(advice: Advice): Promise<void>;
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
- 名前リストは端末の localStorage にだけ保存し、コードにもリポジトリにも書かない。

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
- **同じ日付の生成は1つにまとめる**: 生成中の Promise を日付ごとに持ち、2回目の呼び出し（準備OKのあと別の持ち物を外して付け直した等）は同じ Promise を返す。別タブ・夫婦の2台で同時に作った場合は、それぞれの端末に保存される（端末ごとの保存なので衝突しない）。
- 業務ルールは書かない（絞り込みは `SchoolCalendar`、文面は advisor、検証は `Advice`）。

**`AdviceSettingsService` / `AdviceSettingsRepository`**
- 設定（2.3）の読み書きと購読。検証（クラス名の長さ、名前リストの件数・長さ）はドメインの `ClassProfile` / `NameMasker` を使う。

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

**`SchoolCalendarService`**: 資料一覧、資料の削除、資料の中身の取得（確認画面での再編集用）、`subscribe`。

### 1.3 インフラ層

| クラス | 責務 |
|---|---|
| `OpenMeteoWeatherGateway` | Open-Meteo の Forecast API を `fetch`（3.5）。応答を `OpenMeteoMapper` で `DailyForecast` に。タイムアウト 8秒 |
| `PdfJsTextExtractor` | `pdfjs-dist` の `getTextContent()` で `PositionedText[]` を返す |
| `PdfJsPageRenderer` | `page.render()` で canvas に描き `toBlob('image/jpeg')` → base64 |
| `RelayClient` | 中継サーバーへの `fetch`。タイムアウト（アドバイス 15秒、読み取り 60秒）、HTTP ステータス → `AdvisorError` の理由に変換（429→`limit`、その他→`unavailable`）、応答の検証は `contract/relay.ts` |
| `GeminiAdvisor` | `WeatherAdvisor` の実装。`context.toExternalPayload(masker)` を `RelayClient` で `/v1/advice` に送る |
| `GeminiEventExtractionGateway` | `EventExtractionGateway` の実装。`/v1/extract-events` |
| `LocalStorage*Repository` | 2章の形式で保存。読み込み時に migrations、壊れたデータは読み飛ばして退避（既存の `LocalStorageChecklistRepository` と同じ作り） |
| `InMemory*Repository` | テスト用 |

- `pdfjs-dist` は大きいので、取り込み画面（S9）を開いたときだけ動的 `import()` する。pdf.js の worker ファイルも Service Worker のキャッシュに入れる（オフラインでも献立の取り込みはできる）。

### 1.4 UI 層

| コンポーネント・フック | 責務 |
|---|---|
| `TrainParade` | 車両を右→左へ順番に走らせる。タップで名前の吹き出し。視差効果を減らす設定なら止める（5.3） |
| `AdvicePanel` | 3行のアドバイス、出典「天気データ：Open-Meteo」、元情報 `AdviceBasis`、今月のお知らせ `MonthlyNotices` |
| `useAdvice(enabled)` | 準備OKになったら `AdviceService.getOrCreateForTomorrow()` を呼び、状態（読み込み中・結果・エラー）を返す |
| `usePrefersReducedMotion` | `matchMedia('(prefers-reduced-motion: reduce)')` の購読 |
| `AdviceSettingsPage` / `SchoolDocumentsPage` / `SchoolImportReviewPage` | 5章 |

- 表示の判断（どの行を出すか、天気ラベル）はドメインの問い合わせ（`DailyForecast.weather` のラベル等）と `ui/format/` の整形関数で行い、コンポーネントにロジックを持たせない。

### 1.5 組み立て（`composition.ts`）

```ts
export interface Services {
  // …既存…
  advice: AdviceServices; // 両モードで同じ（端末ごと。所属が変わっても作り直さない）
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
- 共有モード（Supabase）でも、これらのデータは**端末ごとの localStorage**に置く（8章 Q-A1）。

---

## 2. 保存データの形式

### 2.1 方針
- 既存の `mochimono-check:v1`（リスト）とは**別のキー**に保存する。リストの保存形式（schemaVersion 3）・バックアップ・Supabase のテーブルは変更しない。
- 各キーに `schemaVersion` を持ち、形式を変えるときは各 `migrations.ts` に移行を足す（既存と同じ規則）。
- ID は UUID、日時は UTC の ISO 8601、**日付（時刻のない日）は `"YYYY-MM-DD"`、年月は `"YYYY-MM"`**（端末ローカルの暦の日。タイムゾーンで動かない）。
- 新しい形式のデータ（アプリより新しい schemaVersion）は既存と同じく読み書きを拒否してエラー表示。
- PDF 本体・ページの画像は保存しない（容量と個人情報の点から）。

### 2.2 園の資料・予定・献立 `mochimono-check:school:v1`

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

### 2.3 設定 `mochimono-check:advice-settings:v1`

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
- 効果音の設定と同じく端末ごとの保存。バックアップファイルには含めない（8章 Q-A12）。

### 2.4 アドバイス `mochimono-check:advice:v1`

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
| S7 | アドバイスの設定（新規） | `#/settings/advice` | クラス名・区分（乳児／幼児の切り替え）、アドバイスを出すリスト（チェックボックス）、AI を使う（スイッチ。中継サーバーが無いビルドでは出さない）、名前リスト（追加・削除。「AI に送る前に〇〇に置き換えます」の説明） |
| S8 | 園の資料（新規） | `#/school` | 登録済みの資料の一覧（種類・何月分／何年度・件数・取り込んだ日）。下部に「＋ 献立表」「＋ おたより」「＋ 年間予定」。行をタップすると S9 で中身を直せる。行の右端のゴミ箱→確認ダイアログで削除 |
| S9 | 取り込みの確認（新規） | `#/school/import/:kind` ・ `#/school/documents/:id` | 5.4 |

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

### 5.5 UI 方針の確認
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
| 2 | **天気**：`WeatherGateway`・`OpenMeteoWeatherGateway`＋Mapper テスト、`AdviceRepository`（InMemory / LocalStorage）、`AdviceSettingsRepository`、`AdviceService`（advisor はルールだけ）＋テスト、S2 の `AdvicePanel`（出典表示・元情報）、S7（クラス・対象リスト）、S5 のリンク | 準備OKで、明日の天気からルールのアドバイスが出る。再表示で保存済みが使われる |
| 3 | **電車パレード**：`vehicles.ts`、仮の SVG 10枚、`TrainParade`、`usePrefersReducedMotion` | 右から左へ順番に走る。タップで名前。視差効果を減らすと止まる（実機の設定で確認） |
| 4 | **献立**：`SchoolCalendar`・`YearMonth`・`menuTableParser`＋テスト、`SchoolCalendarRepository`（LocalStorage）、`PdfJsTextExtractor`（動的 import・SW キャッシュ）、`SchoolDocumentImportService.readMenu/saveMenu`、S8・S9（献立） | 実物の献立表 PDF を取り込み、確認・修正して保存でき、アドバイスの「給食」に出る。fixture テストが手元で通る |
| 5 | **おたより・年間予定**：`worker/` の雛形（オリジン・上限・`/v1/extract-events`）＋テスト、`contract/relay.ts`、`PdfJsPageRenderer`、`GeminiEventExtractionGateway`、`eventDrafts`＋テスト、S9（予定）、絞り込み・重複・「今月のお知らせ」、`docs/worker-setup.md` | 実物のおたより・年間予定を読み取り、直して保存でき、明日の予定がアドバイスに入る。日付のない予定が「今月のお知らせ」に出る |
| 6 | **Gemini のアドバイス**：`/v1/advice`＋テスト、`NameMasker`・`toExternalPayload`＋テスト、`GeminiAdvisor`、`FallbackAdvisor`、S7 の名前リスト・AI のスイッチ | Gemini の3行アドバイスが出る。中継サーバーを止める・上限に達するとルールのアドバイスに自動で戻る。送信内容に名前が含まれない |

- ステップ 5 の中継サーバーは、ステップ 6 で `/v1/advice` を足すだけで済むように、ルーティング・オリジン・上限・Gemini 呼び出しを共通部品として作る。
- 名前の置き換えは、ステップ 5 でおたよりの画像を送る前に方針（8章 Q-A10）を決めておく。

---

## 8. 迷った点・確認したい点

### 8.1 設計上の判断
| 判断 | 理由 | 代替案 |
|---|---|---|
| 新しいデータは既存のリストとは別の localStorage キーに保存 | リストの保存形式・バックアップ・Supabase のテーブルを変えずに済む。消すときも独立 | リストの保存形式 v4 に入れる |
| 予定・献立・資料を1つの集約 `SchoolCalendar` にする | データが小さく、資料単位の置き換え・重複のまとめ・絞り込みを1か所でテストできる | 予定と献立で別のリポジトリ |
| `WeatherAdvisor` をドメインに置き、Gemini 実装はインフラ | リポジトリと同じ「インターフェースはドメイン、外部 I/O はインフラ」 | アプリケーション層に置く |
| 外部に送る内容は `AdviceContext.toExternalPayload` だけが作る | 「名前を送らない」「天気・予定・給食だけ」をドメインのテストで保証できる | GeminiAdvisor の中で組み立てる |
| アドバイスに元情報の写し（`basis`）を保存 | 後から予定を直しても、表示中のアドバイスと元情報が食い違わない | 表示のたびに今の予定を読む |
| 年の決定を AI にさせない | 年度をまたぐ年間予定で年を間違えやすい。利用者が選んだ期間から決める | AI に年も書かせる |
| Open-Meteo はフロントから直接 | API キー不要・CORS 可・個人情報なし。中継サーバーの上限を使わない | 中継サーバー経由 |
| 1日の上限を KV で数える | 無料・簡単。家族の利用なら厳密さは不要 | Durable Objects（厳密だが少し複雑） |
| 中継サーバーの URL が無いビルドはルールだけ | Supabase と同じく「設定が無ければ従来どおり動く」 | URL 必須 |

### 8.2 確認したい点（未回答）
- **Q-A1. 共有モード（夫婦）での扱い**: 資料・設定・アドバイスは端末ごとの localStorage に置く設計にした（指示どおり）。この場合、**夫婦それぞれの端末で PDF を取り込む**必要がある。片方が取り込めば両方に出るようにしたい場合は、Supabase に `school_documents` などのテーブルを足す（別の設計が必要）。第1版は端末ごとでよいか。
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
- **Q-A12. バックアップ**: 設定・資料・アドバイスはバックアップファイルに含めない設計にした（PDF から取り込み直せる・名前リストをファイルに出さない）。含めたいか。
- **Q-A13. 中継サーバーのデプロイ**: 第1版は手元で `wrangler deploy`。GitHub Actions で `worker/` の変更時に自動デプロイ（Cloudflare の API トークンを GitHub の Secrets に保存）にするか。
- **Q-A14. 一般的な持ち物の文**: ルールの B6「水筒・帽子を忘れずに」は天気から出す一般論で、園の決まりと合わないこともある。こうした「園の予定に無い持ち物」をルールで出してよいか（Gemini には「渡した情報以外は書かない」と指示するので、Gemini では出ない可能性が高い。両者の差が気になる場合はルールからも外す）。
- **Q-A15. 表示位置と持ち物のずれ**: 準備OKで上部にパレードとアドバイス（高さ 300px 程度）が増え、持ち物の行が下にずれる。全部チェックした後なので問題ないと考えたが、「チェックしても持ち物の位置は動かさない」方針を厳密に守るなら、リストの下に出す・シートで出す、などに変える。
- **Q-A16. アドバイスの作り直し**: 指示どおり日付ごとに1回だけ作る。夕方に作った後で天気予報が変わったり、予定を登録し直したりしても古いまま。Gemini が失敗してルールで作った場合もその日はルールのまま。「作り直す」ボタン（1日数回まで）を付けるか。
- **Q-A17. 1日の上限の値**: アドバイス 20回／日、読み取り 30回／日（どちらも世帯全体）を仮の値にした。Gemini の無料枠の範囲で調整する。
- **Q-A18. 車両の色**: 仮の色はラインカラーに近い値を入れた。バス2種（小田急バス・京王バス）は車体の色、かがやき・はやぶさ・こまちは車体の帯の色の近似。好みの色があれば指定してほしい。
