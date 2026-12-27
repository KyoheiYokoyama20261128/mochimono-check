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
- 天気: Open-Meteo（JMA モデル、API キー不要、フロントから直接）。必要な瞬間に送るのは天気本体の1本だけ。UV 指数はモデル指定なしの別リクエストを天気本体の後に（失敗しても天気は止めない）、日の入りは端末で計算（`sunsetTime`）。チェック画面を開いたら先読みし、取れた予報は `CachingWeatherGateway` で使い回す（design-advice.md 3.5・Q-A49）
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
- 今回だけの持ち物（design.md 5.10）: 使う日は「毎日」「曜日」「日付（1日だけ）」のどれか（`Item.onlyOn`。曜日と両方は持たない）。チェック画面では日付が対象日のときだけ表示し、日付が過ぎたもの（`expiredItems(day)`）は**次のリセットで削除**する（自動では消さない）。情報（アドバイスのシート・資料の中身 S10）からの「持ち物に追加」は追加シートを開くだけで直接は保存せず、日付は持って行く日のまま。AI（`/v1/items`）には持ち物の候補（名前・数量）だけを出させ、使う日は決めさせない（design-advice.md Q-A43）
- 1回だけスキップ（design.md 5.13）: チェック画面で行を長押し→「今回はスキップ」。`Item.skippedAt > lastResetAt` で導出し（チェックと同じ考え方、保存しない）、数える系のメソッドから外す。次のリセットで外れる（日付で自動では外さない）。チェックとスキップは時刻が後の方を正とする。スキップで準備OKになったときも、チェックと同じく準備OKの音・スタンプ・アドバイスのシートを出す（準備OKになった瞬間の判定は `becameReady`）
- 子どもモード（design.md 5.14）: 使うかどうかは `AdviceSettings.kidsMode` で世帯で共有し、子どもモードに入るのはボタンを押した端末だけ（`KidsModeDeviceStore`）。持ち物の名前の読み上げはしない（削除済み）。［おとな］の2秒長押しで戻る
- したくタイマー（design.md 5.19）: 子どもモードの中だけ。始めるときに5・10・15分から選び、端末に始めた時刻を保存して（`PrepTimerStore`）進み具合を計算する。間に合ったかは `Checklist.readyAt` で導出し保存しない。間に合わなくても責める文・音は出さない
- スタンプ帳（design.md 5.15）: 世帯で1日1個。対象日（チェック画面と同じ）に、利用者のタップでどれかのリストが準備OKになったときに押す（`StampService.stamp`。すでにあれば何もしない）。リセットで消えない。共有モードは `household_stamps`（書き込みは RPC `add_stamp` だけ）、ローカルは `mochimono-check:stamps:v1`。絵柄はその日の車両（`stampVehicleId`）。車両は `src/config/stampVehicles.ts` の33種類で、パレード（`vehicles.ts` の13種類）には頼まれたものだけ足す。車両を増やすときは、もらったスタンプの絵柄が変わらないよう `STAMP_ROTATIONS` に先の日付から始まる並びを足す（前の並びは書き換えない）。10個ごとに準備OKのシートでお祝い
- 電車図鑑（design.md 5.20）: スタンプ帳のシートの中。同じ車両を1回で銅・3回で銀・5回で金。保存せず、スタンプの日付から数える（`collectVehicles`）
- 前回の準備のまま（design.md 5.16）: いちばん新しいチェック・スキップ（`lastActionAt`）が対象日の区切り（前の日の12時。`checklistRoundStart`）より前で準備OKなら、「準備OK」と［アドバイス］の代わりに「前回の準備のままです」と［リセットして準備を始める］（確認ダイアログは出す）を出し、一覧のカードは「前回のまま」。チェックは外さず、数える系のメソッドの意味も変えない
- 時間割・今日使わない持ち物をたたむ（design.md 5.18）: リストごとの別々のスイッチで、**既定はどちらもオフ**（オフのリストの表示・数え方・操作は変えない）。`AdviceSettings.timetableChecklistIds` / `foldUnusedChecklistIds` で世帯で共有する。時間割は保存せず、曜日付きの持ち物の曜日をまとめて直す画面（S11。`weekdayTable.ts`・`Checklist.applyWeekdayTable`）。使う曜日の無くなった持ち物は、毎日にせず確認して削除する。たたむかは曜日だけで決め、チェックでは動かさない
- 通知（design.md 5.17）: 準備がまだ・今回だけの持ち物の予告（前の日の12時）・相手が準備OKにした の3種類。設定（通知するリスト＝既定はオフ・種類・時刻）は `AdviceSettings.notification` で世帯で共有し、受け取るかは端末ごと（購読は `push_subscriptions`、書き込みは RPC だけ）。送るのは中継サーバー（cron と `/v1/push/*`）で、判定はドメインの `scheduledNotices` などを使う。お休みの日（`isDayOff`）は「準備がまだ」を送らない（今回だけの持ち物がある日は送る）。リストごとのお休みの期間（夏休みなど。`onBreak`）も、対象日が期間の中なら同じ扱い（止めるのは「準備がまだ」だけ。アドバイス・スタンプは変えない）。VAPID の秘密鍵・Supabase のサービスの鍵は Workers のシークレットだけ。通知の文に登録情報の中身は入れない
- リストの並び順（design.md 5.11）: `Checklist.sortOrder` で夫婦で共有する（共有モードは `checklists.sort_order`）。一覧の「並べ替え」モードの↑↓で動かす（`moveChecklist` は変わったリストだけ返す）。新しいリスト・複製・取り込みは末尾。`findAll` は `compareChecklists`（並び順→作成日時→ID）の順
- 「今日／昨日」の判定は端末ローカルのタイムゾーン
- ID は `crypto.randomUUID()`、日時は UTC の ISO 8601 文字列で保存
- リスト・持ち物ともに `createdAt` / `updatedAt` を持つ（共有時の競合判定用）
- 並び順は数値 `sortOrder`
- 保存形式を変えるときは `schemaVersion` を上げ、`migrations.ts` に移行処理を追加する（バックアップファイルも同じ形式・同じ移行処理）
- バックアップ（design.md 5.21）にはリスト・登録した資料・設定（`AdviceSettings`）・スタンプを全部入れる（生成したアドバイスと端末ごとの設定は入れない）。世帯で共有するデータを増やしたら、バックアップにも足す。読み込みは全置き換え（スタンプだけは消さずに足す）。1件でも不正・途中で失敗なら何も変更しない（共有モードは RPC `restore_backup` の1トランザクション）。リストだけの古いファイルも読め、無い部分は変えない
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
- ローカルモードは既存のリストとは**別の localStorage キー**（`mochimono-check:info:v1` / `advice-settings:v1` / `advice:v1`）。各キーに `schemaVersion` と migrations を持つ。既存のリストの保存形式は変えない。PDF・画像のファイル本体はどちらのモードでも保存しない
- 資料は資料単位で保存・削除する（後勝ち）。管理画面（S8・S10）で一覧の参照・登録・削除を夫婦のどちらでもできる。誰が登録・更新したか（`createdBy` / `updatedBy`）を記録・表示する
- 対象の絞り込み（`AudienceKeywords.isTargetOf`）: 「自分向けとみなす語」（例 さくら・幼児・各クラス・全体）を設定に登録する。項目の対象が空、または語が未登録なら表示。対象のどれかに語のどれかが含まれれば表示。比較は表記ゆれを吸収（NFKC・カタカナ→ひらがな・空白除去・語の末尾の「組」「ぐみ」を外す）。日付のない項目は「今月のお知らせ」。語は「、」などで区切ると複数の語になる
- 自分向けの語は語ごとに、資料は資料ごとに「使うリスト」を選べる（既定はすべてのリスト。`AdviceSettings` に「使わないリスト」として持つ。`audienceFor` / `usesSource`。design-advice.md Q-A29）。そのリストで使う語が無ければ絞り込まない
- 祝日（design-advice.md Q-A44）: `isJapaneseHoliday(date, table)` は、holidays-jp の一覧（`HolidayTable`。`HolidayCalendar` / `HolidaysJpCalendar` で取る）がその年を含めば一覧で、含まない年・取れないときは祝日法の決まりの計算で判定する。一覧の取得は失敗しても例外にしない
- UV 指数（`uvIndexMax`）・日の入り（`sunset`）は Gemini に渡し（`toExternalPayload` の `weather`）、保存する `basis.weather` に写して天気の要約（天気の行）に出す（取れなかった値は出さない。design-advice.md Q-A45）。ルール判定には使わない
- アドバイスは `WeatherAdvisor` で作る。`RuleBasedAdvisor`（ルール判定、design-advice.md 4章）と `GeminiAdvisor`。Gemini の失敗・上限・不正な応答は `FallbackAdvisor` でルールに自動で戻す。中継サーバーの URL（`VITE_ADVICE_RELAY_URL`）が無いビルドはルールのアドバイスと手入力の登録だけ
- アドバイスを出すリストは設定で「すべてのリスト」か「選んだリストだけ」を選ぶ（`AdviceSettings.isAdviceEnabledFor`）。アドバイスは**リストごと**に作り、リスト名を Gemini に渡して、リスト名に関連する情報を中心にする。関連する項目は Gemini が選び（`relatedEntries`）、ルール判定のときは全部を関連ありとする。関連しない項目も隠しきらずにたたんで出す
- アドバイスは**リスト・対象日ごとに1回だけ**生成して保存し（共有モードは世帯で1件。`saveIfAbsent` で先に保存された方を使う）、再表示では保存済みを使う。作り直しは管理画面 S8 から利用者が明示的に行い、リスト・対象日ごとに1日3回まで。元になった天気・項目の写し（`basis`）も保存して小さく表示する
- お休みの日（`isDayOff`。design-advice.md Q-A38・Q-A39）は「対象日が土日か祝日（上の `isJapaneseHoliday`。設定がオンなら年末年始 12/29〜1/3 も）で、その日の情報が1件も無い」日。アドバイスはお休みの日を飛ばして、その先の最初の普通の日（「お休み明け」）の分を作る（`skipDaysOff`、最大14日）。この判定はリストごとに切り替えられる（`AdviceSettings.treatsWeekendAsDayOff`。既定はオン）
- この先1週間の情報（design-advice.md Q-A41）: 準備OKのシートで「明日の情報」の下にたたんで出す。出すのは資料ごとにオンにした資料だけ（**既定はオフ**。`AdviceSettings.upcomingSourceIds` で世帯で共有）。開くたびに登録情報から集め、保存するアドバイスにも Gemini にも入れない
- ルール判定で、登録情報に無い一般的な持ち物（水筒・帽子など）は出さない
- 登録した情報はすべて Gemini に渡してよい（名前の置き換えはしない）。ただし外部に送る形は `AdviceContext.toExternalPayload()` の1か所で作る（ID・作成者・日時は送らない）。持ち物の候補（`/v1/items`）は `GeminiItemSuggestionGateway` の `toItemsRequest` の1か所で、見出しと内容だけを送る。送る項目を変えたらテストと設計書を同時に直す
- 地点（調布市の緯度経度）は `src/config/adviceDefaults.ts` の設定値
- アドバイスの対象日（`adviceTargetDate(now)`）は端末ローカルの時刻で **0時〜11時59分なら今日、12時以降なら明日**。切り替え時刻は `src/config/adviceDefaults.ts` の設定値。`now` は注入する。画面の文言は「今日の〜」「明日の〜」と出し分ける
- パレードの車両をタップすると汽笛（在来線・新幹線・バス。`hornOf`、合成音）。タップの中で `prime` してから `play`。効果音がオフなら鳴らさない（design-advice.md 5.3・Q-A47）
- 天気の画面には必ず出典「天気データ：Open-Meteo（気象庁のデータをもとに作成）」（CC BY 4.0）を表示する
- 中継サーバー: Gemini の API キーは Workers のシークレットだけ（フロント・リポジトリ・ログに絶対に書かない）。許可オリジン以外は 403、1日の呼び出し上限（KV。アドバイス・読み取り・持ち物の候補で別々に数える）、本文サイズ・枚数・文字数の上限。リクエスト・応答の中身はログに出さない
- 準備OKになったら、パレード・アドバイス・情報はポップアップ（`<dialog>` の下から出るシート `AdviceSheet`）で出す。チェック画面には領域を足さない（持ち物の行を動かさない）。自動で開くのは利用者のタップで準備OKになった瞬間だけ。バナーの「アドバイス」ボタンで開き直せる（バナーは準備OKのあいだ画面上部に固定）
- 電車パレード・空模様（design-advice.md 5.3・5.3a）: 車両データは `src/config/vehicles.ts`、画像は `public/vehicles/`（いらすとやのイラストを実物の色に近づけて加工。出典・加工は `docs/vehicles.md`）。**会社のロゴ・マーク・実在の写真は使わない**。色は各路線のラインカラーに合わせ、電車は線路・バスは道路の上を左から右へ走らせる。季節の飾り（5.3b）の絵は `public/seasonal/`（いらすとやを切り抜き・縮小。`src/config/seasonalImages.ts`、出典 `docs/seasonal.md`。元画像はコミットしない）。空模様で何を描くかはドメイン（`skySceneOf` / `skyViewOf`）で決める。**表示の有無はアドバイスの設定（`AdviceSettings.showParade` / `showSky`）として世帯で共有**し、視差効果を減らす設定でも動かすかは端末ごと。`prefers-reduced-motion` ではアニメーションを止める（端末ごとの設定「視差効果を減らす設定でも電車を走らせる」がオンなら電車だけ走らせる。Q-A30）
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
- 設計と食い違う変更をするときは、先に `docs/design.md` を更新する。設計を変えたら `docs/changelog.md` に1行足す（設計書の冒頭には書かない）
- このファイルには守るルールだけを書き、細かい仕様は設計書に書いてそこを指す
- 未確定事項は `docs/design.md` 8.2「迷った点・確認したい点」を参照し、勝手に決めずに確認する
- 追加機能は `docs/design-advice.md` 7章の順番（ルール判定 → 天気 → パレード → 登録情報（手入力・管理画面） → 資料の読み取り → Gemini のアドバイス）で進める。未確定事項は同 8.2（Q-A2〜）
