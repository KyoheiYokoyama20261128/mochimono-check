# CLAUDE.md

このリポジトリで作業するときの方針。詳細な設計は `docs/design.md` を参照すること。

## プロジェクト概要
- 子どもの保育園などの持ち物チェックリスト Web アプリ（PWA）
- iPhone Safari の「ホーム画面に追加」で使う。公開先は GitHub Pages（`base: '/mochimono-check/'`）
- 第1段階: データは localStorage（実装済み）。第2段階: 夫婦で共有、Supabase に保存（詳細設計は `docs/design.md` 9章、設定手順は `docs/supabase-setup.md`）
- 追加機能（実装済み）: 情報の登録（おたより・年間行事予定・献立表など種類を問わない資料。PDF・写真・テキスト・手入力）、準備OK後の「明日のアドバイス」（天気＋登録した情報）、電車パレード。設計は `docs/design-advice.md`

## 技術スタック
- TypeScript（strict）+ Vite + React
- テスト: Vitest（`TZ=Asia/Tokyo` 固定）
- ルーティング: HashRouter（GitHub Pages 対策）
- PWA: vite-plugin-pwa
- PDF: pdfjs-dist（登録画面でだけ動的 import）
- 天気: Open-Meteo（JMA モデル、API キー不要、フロントから直接）。UV 指数・日の入りはモデル指定なしの別リクエスト（失敗しても天気は止めない）
- 祝日: holidays-jp（`holidays-jp.github.io`、フロントから直接、端末に1日キャッシュ）。取れない年は `isJapaneseHoliday` の計算
- AI: Gemini（無料枠）を Cloudflare Workers の中継サーバー（`worker/`）経由で呼ぶ
- 状態管理ライブラリは使わない（Context + フック + リポジトリの購読）

## コマンド（雛形作成後に有効）
- `npm run dev` 開発サーバー
- `npm test` テスト実行
- `npm run build` 本番ビルド
- `npm run lint` Lint
- `npm run e2e` 画面を通しで確かめるテスト（Playwright。開発サーバーを自分で立ち上げる。design.md 7.1）
- `npm --prefix worker test` 中継サーバーのテスト（`worker/` 作成後）／デプロイは `worker/` で `npx wrangler deploy`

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
- 追加機能の置き場所（design-advice.md 1章）: `domain/info/`（登録情報の資料・項目・自分向けの語での絞り込み）、`domain/weather/`、`domain/advice/`（`WeatherAdvisor` インターフェース・`RuleBasedAdvisor`・`AdviceContext`・`AdviceTemplate`）、`application/advice/`・`application/info/`、`infrastructure/weather|pdf|image|relay/`、`src/config/`（車両データ・アドバイスのテンプレート・地点などの定数）、`contract/relay.ts`（中継サーバーとの型。フロントと worker で共用）、`worker/`（Cloudflare Workers）

## 重要な設計ルール
- **日付による自動リセットはしない**。最終チェック日時を表示し、利用者がリセットボタンを押したときだけチェックを外す
- 「チェック済み」は保存しない。`Item.checkedAt > Checklist.lastResetAt` で導出する（design.md 6章）。リセットは `lastResetAt` を更新するだけで、全持ち物は書き換えない
- 数量付きの持ち物（着替え×3 等）も1タップで全部チェック
- 曜日ごとの持ち物（design.md 5.9）: 持ち物ごとに「毎日」か「曜日（複数可）」。対象日（12時前は今日、12時以降は明日。`adviceTargetDate` と同じ規則で、お休みの日は飛ばさない）に使わない持ち物は隠さず薄く表示し、進捗・準備OKの数から外す。数える系のメソッド（`checkedCount` / `isReady` / `uncheckedItems` / `neededCount`）は対象日を必須の引数に取る
- 今回だけの持ち物（design.md 5.10）: 使う日は「毎日」「曜日」「日付（1日だけ）」のどれか（`Item.onlyOn`。曜日と両方は持たない）。チェック画面では日付が対象日のときだけ表示し（`itemsShownOn(day)`。ほかの日は隠す）、日付が過ぎたもの（`expiredItems(day)`）は表示せず、**次のリセットで削除**する（自動では消さない。`reset(now, by, day)`）。アドバイスのシートの「明日の情報」と資料の中身（S10）の日付のある項目の「持ち物に追加」は、内容と日付を入れた追加シートを開くだけで、直接は保存しない。日付は持って行く日のまま（前の日の12時からチェック画面に出る。`targetDateStartsAt`）。まだ出ない持ち物を足したときは、いつから出るかを知らせる（Q21）。中継サーバーがあるときは、追加シートで AI（`/v1/items`）が出した持ち物の候補（名前・数量）を利用者が選んでまとめて追加する（`ChecklistService.addItems`。候補が無い・失敗したら内容の先頭30文字の下書き。使う日は AI に決めさせない。design-advice.md Q-A43）
- リストの並び順（design.md 5.11）: `Checklist.sortOrder` で夫婦で共有する（共有モードは `checklists.sort_order`）。一覧の「並べ替え」モードの↑↓で動かす（`moveChecklist` は変わったリストだけ返す）。新しいリスト・複製・取り込みは末尾。`findAll` は `compareChecklists`（並び順→作成日時→ID）の順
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
- 共有モードのリストの保存は楽観的更新（キャッシュを先に変えて通知し、失敗したら戻して通知し直す）。Realtime がつながっていて通知の無いリストは保存前の取得を省く（design.md 9.9・Q16）
- 世帯から抜ける（最後の1人は不可）・ほかのメンバーを外すは RPC `leave_household` / `remove_household_member`（design.md 9.4・Q17）。外せるのは代表（世帯を作った人。抜けたらいちばん先に入った人）だけ（Q18）
- ビルド時に `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` が無ければローカルモード（第1段階と同じ動き）を保つ。テストは実際の Supabase に接続しない（偽物のゲートウェイを使う）
- `supabase/migrations/` の適用済みファイルは書き換えず、変更は新しいファイルで足す。テーブルには必ず RLS を付け、pgTAP（`supabase/tests/`）でテストする

## 追加機能（明日のアドバイス・登録情報・電車パレード）のルール
詳細は `docs/design-advice.md`。
- 登録する資料の種類を固定しない。どんな資料も「資料（`InfoSource`：題名・登録の方法・対象期間）1件＋項目（`InfoEntry`：日付・見出し・対象・内容）n件」で保存する。おたより・年間予定・献立表ごとの型やテーブルは作らない
- 項目に種類（行事・持ち物など）を持たせない。見出し（`heading`。給食・おやつ等）は資料に書かれていた自由な文字。明日の情報は日付で集め、意味の解釈は Gemini に任せる。ルール判定は登録情報の意味を解釈しない（天気と件数だけ）
- アドバイスは出力テンプレート（`AdviceTemplate`。既定は「ひとこと」1欄で、天気予報と明日の情報の両方を踏まえる。`src/config/adviceTemplate.ts`。画面からは編集しない）に沿って欄ごとに作る。Gemini（`responseSchema` もテンプレートから組み立てる）とルール判定の両方が同じテンプレートを使う。アドバイスには欄の見出しも一緒に保存する
- 登録の方法は PDF・写真・テキスト・手入力。読み取りは中継サーバー経由の Gemini（文字のある PDF は文字とページ画像（10ページまで）を、無ければページ画像を送る）。手入力は AI を使わない。年は AI に決めさせず、資料の対象期間から決める（`YearMonthRange.resolveDate`）
- 読み取り結果は必ず確認画面で一覧表示・修正してから保存する（読み取り結果を直接保存しない）。既存の資料の置き換えは「差し替え」で明示的に行う（自動で置き換えない）
- 登録情報・アドバイスの設定・生成したアドバイスは、**共有モードでは Supabase に世帯単位で保存**し夫婦で共有する（design-advice.md 2.6。テーブル `info_sources` / `info_entries` / `household_advice_settings` / `daily_advices`）。読み込みは RLS の下で select、**書き込みは RPC だけ**（`save_info_source` / `delete_info_source` / `save_advice_settings` / `save_daily_advice`）
- ローカルモードは既存のリストとは**別の localStorage キー**（`mochimono-check:info:v1` / `advice-settings:v1` / `advice:v1`）。各キーに `schemaVersion` と migrations を持つ。既存のリストの保存形式・バックアップは変えない。PDF・画像のファイル本体はどちらのモードでも保存しない
- 資料は資料単位で保存・削除する（後勝ち）。管理画面（S8・S10）で一覧の参照・登録・削除を夫婦のどちらでもできる。誰が登録・更新したか（`createdBy` / `updatedBy`）を記録・表示する
- 対象の絞り込み（`AudienceKeywords.isTargetOf`）: 「自分向けとみなす語」（例 さくら・幼児・各クラス・全体）を設定に登録する。項目の対象が空、または語が未登録なら表示。対象のどれかに語のどれかが含まれれば表示。比較は表記ゆれを吸収（NFKC・カタカナ→ひらがな・空白除去・語の末尾の「組」「ぐみ」を外す）。日付のない項目は「今月のお知らせ」。語は「、」などで区切ると複数の語になる
- 自分向けの語は語ごとに、資料は資料ごとに「使うリスト」を選べる（既定はすべてのリスト。`AdviceSettings` に「使わないリスト」として持つ。`audienceFor` / `usesSource`。design-advice.md Q-A29）。そのリストで使う語が無ければ絞り込まない
- 祝日（design-advice.md Q-A44）: `isJapaneseHoliday(date, table)` は、holidays-jp の一覧（`HolidayTable`。`HolidayCalendar` / `HolidaysJpCalendar` で取る）がその年を含めば一覧で、含まない年・取れないときは祝日法の決まりの計算で判定する。一覧の取得は失敗しても例外にしない
- UV 指数（`uvIndexMax`）・日の入り（`sunset`）は Gemini に渡し（`toExternalPayload` の `weather`）、保存する `basis.weather` に写して天気の要約（天気の行）に出す（取れなかった値は出さない。design-advice.md Q-A45）。ルール判定には使わない
- アドバイスは `WeatherAdvisor` で作る。`RuleBasedAdvisor`（ルール判定、design-advice.md 4章）と `GeminiAdvisor`。Gemini の失敗・上限・不正な応答は `FallbackAdvisor` でルールに自動で戻す。中継サーバーの URL（`VITE_ADVICE_RELAY_URL`）が無いビルドはルールのアドバイスと手入力の登録だけ
- アドバイスを出すリストは設定で「すべてのリスト」か「選んだリストだけ」を選ぶ（`AdviceSettings.isAdviceEnabledFor`）。アドバイスは**リストごと**に作り、リスト名を Gemini に渡して、リスト名に関連する情報を中心にする。関連する項目は Gemini が選び（`relatedEntries`）、ルール判定のときは全部を関連ありとする。関連しない項目も隠しきらずにたたんで出す
- アドバイスは**リスト・対象日ごとに1回だけ**生成して保存し（共有モードは世帯で1件。`saveIfAbsent` で先に保存された方を使う）、再表示では保存済みを使う。作り直しは管理画面 S8 から利用者が明示的に行い、リスト・対象日ごとに1日3回まで。元になった天気・項目の写し（`basis`）も保存して小さく表示する
- お休みの日（`isDayOff`）は「対象日が土日か祝日（設定がオンなら年末年始 12/29〜1/3 も）で、その日の情報が1件も無い」日。祝日は一覧を持たず `isJapaneseHoliday` で計算する。年末年始は `AdviceSettings.yearEndIsDayOff`（世帯で共通、既定オン。Q-A39）。お休みの日は飛ばして、その先の最初の普通の日（「お休み明け」、`dayLabel: 'afterDayOff'`）のアドバイスを作る（`skipDaysOff`、最大14日。design-advice.md Q-A38）。この判定はリストごとに切り替えられる（`AdviceSettings.treatsWeekendAsDayOff`。既定はオン、土日に使うリストはオフ＝`noDayOffChecklistIds` に入れる）
- この先1週間の情報（design-advice.md Q-A41）: 準備OKのシートで「明日の情報」の下にたたんで出す（対象日の次の日から `UPCOMING_INFO_DAYS` 日分の日付のある項目。各行に「持ち物に追加」）。出すのは資料ごとにオンにした資料だけ（S10「この先1週間の情報に出す」。**既定はオフ**。`AdviceSettings.upcomingSourceIds` で世帯で共有）。開くたびに登録情報から集め、保存するアドバイスにも Gemini にも入れない
- ルール判定で、登録情報に無い一般的な持ち物（水筒・帽子など）は出さない
- 登録した情報はすべて Gemini に渡してよい（名前の置き換えはしない）。ただし外部に送る形は `AdviceContext.toExternalPayload()` の1か所で作る（ID・作成者・日時は送らない）。持ち物の候補（`/v1/items`）は `GeminiItemSuggestionGateway` の `toItemsRequest` の1か所で、見出しと内容だけを送る。送る項目を変えたらテストと設計書を同時に直す
- 地点（調布市の緯度経度）は `src/config/adviceDefaults.ts` の設定値
- アドバイスの対象日（`adviceTargetDate(now)`）は端末ローカルの時刻で **0時〜11時59分なら今日、12時以降なら明日**。切り替え時刻は `src/config/adviceDefaults.ts` の設定値。`now` は注入する。画面の文言は「今日の〜」「明日の〜」と出し分ける
- 天気の画面には必ず出典「天気データ：Open-Meteo（気象庁のデータをもとに作成）」（CC BY 4.0）を表示する
- 中継サーバー: Gemini の API キーは Workers のシークレットだけ（フロント・リポジトリ・ログに絶対に書かない）。許可オリジン以外は 403、1日の呼び出し上限（KV。アドバイス・読み取り・持ち物の候補で別々に数える）、本文サイズ・枚数・文字数の上限。リクエスト・応答の中身はログに出さない
- 準備OKになったら、パレード・アドバイス・情報はポップアップ（`<dialog>` の下から出るシート `AdviceSheet`）で出す。チェック画面には領域を足さない（持ち物の行を動かさない）。自動で開くのは利用者のタップで準備OKになった瞬間だけ。バナーの「アドバイス」ボタンで開き直せる（バナーは準備OKのあいだ画面上部に固定）
- 電車パレード: 車両データ（名前・種類 train/bus・画像パス・ラインカラー）は `src/config/vehicles.ts`、画像は `public/vehicles/`。色は各路線のラインカラーに合わせる。電車は線路、バスは道路の上を**左から右へ**走らせる（画像は先頭が左向きなので表示で左右反転。線路・道路は CSS で描く。Q-A36）。画像はいらすとやのイラストを実物の色に近づける加工をして `public/vehicles/<id>.png` に入れる（出典・加工は `docs/vehicles.md`）。**会社のロゴ・マーク・実在の写真は使わない**。電車パレードを表示するかは「準備OKのときに電車パレードを表示する」（既定オン。オフならシートにパレードを出さない。Q-A31）。空模様（`WeatherSky`。シートのパレードの下、アドバイスの上。天気と風の強さを動く CSS の絵で出す。何を描くかはドメインの `skySceneOf`。電車パレードと両方出すときは空の中を電車が走る1枚の景色にする。Q-A34。朝と夕方で天気の種類が違う日は左（朝）・右（夕方）に分ける `skyViewOf`。Q-A35）も同じく表示の有無・視差効果を減らす設定でも動かすかを選べる（Q-A32）。**表示の有無はアドバイスの設定（`AdviceSettings.showParade` / `showSky`）として世帯で共有**し、視差効果を減らす設定でも動かすかは端末ごと（Q-A37）。`prefers-reduced-motion` ではアニメーションを止める（ただし端末ごとの設定「視差効果を減らす設定でも電車を走らせる」がオン（既定）なら電車だけ走らせる。design-advice.md Q-A30）
- 実物の資料（PDF・写真）・そこから作った期待値は `tests/fixtures/` に置き、**コミットしない**（.gitignore 済み）。使うテストはファイルが無ければ `skipIf` でスキップする
- テストで Open-Meteo・holidays-jp・中継サーバー・Gemini・Supabase に実際に接続しない（`fetch` や Gateway を偽物に差し替える）

## テスト方針
- ドメイン層のロジックには**必ずテストを書く**（新しいルール・メソッドを追加したら同時にテストも追加）
- 時刻が絡むテストは `now` を引数で注入して書く（タイマーのモックより優先）
- アプリケーション層は `InMemoryChecklistRepository` と固定の Clock / IdGenerator でテスト
- Mapper・LocalStorage 実装・バックアップは往復変換（保存→読み込みで同じになる）と壊れたデータの扱いをテスト
- テストファイルは対象と同じディレクトリに `*.test.ts`
- 画面をまたぐ主な流れは通しのテスト（`e2e/`、design.md 7.1）。主な流れを変えたら直す。外部のサービスには接続しない（`e2e/support.ts`）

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
- 追加機能は `docs/design-advice.md` 7章の順番（ルール判定 → 天気 → パレード → 登録情報（手入力・管理画面） → 資料の読み取り → Gemini のアドバイス）で進める。未確定事項は同 8.2（Q-A2〜）
