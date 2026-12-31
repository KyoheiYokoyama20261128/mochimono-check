# 中継サーバー（Cloudflare Workers）の設定手順

「明日のアドバイス」を Gemini で作る機能と、資料（PDF・写真・テキスト）の読み取りは、
Cloudflare Workers の中継サーバー（`worker/`）を通して Gemini を呼びます（設計は `docs/design-advice.md` 3章）。
中継サーバーを設定しなくてもアプリは動きます（ルールのアドバイスと手入力の登録だけになります）。

> **Gemini の API キーはシークレットにだけ登録します。** リポジトリ・`wrangler.toml`・GitHub の Variables・チャット・ログには書かないでください。

## 1. Gemini の API キーを作る
1. Google AI Studio（https://aistudio.google.com/）にログインし、「Get API key」からキーを作ります。
2. **課金（請求先アカウント）を設定していない Google Cloud プロジェクト**で作ってください。無料枠を超えても課金されないようにするためです。
3. 無料枠では、送った内容が Google のサービス改善に使われることがあります（了承済み：Q-A10）。

## 2. Cloudflare の準備
1. Cloudflare のアカウントを作ります（無料プランで足ります）。
2. 手元の PC で `worker/` に移動してログインします。
   ```sh
   cd worker
   npm ci
   npx wrangler login
   ```
3. 回数を数える KV を作ります。表示された `id` を `wrangler.toml` の `[[kv_namespaces]]` の `id` に書きます（id は秘密の値ではありません）。
   ```sh
   npx wrangler kv namespace create COUNTERS
   ```

### スマホ（Cloudflare のダッシュボード）だけで設定する場合
PC が無くても、GitHub と連携した自動デプロイ（Workers Builds）で設定できます。
1. ダッシュボードの「Storage & databases」→「Workers KV」で名前空間（例 `mochimono-relay-counters`）を作り、表示された **ID** を `wrangler.toml` の `[[kv_namespaces]]` の `id` に書いてコミットします（ID は秘密の値ではありません）。
2. 「Compute」→「Workers & Pages」→「作成」→「Import a repository」で GitHub と連携し、このリポジトリを選びます。
   - プロジェクト名: `mochimono-relay`（`wrangler.toml` の `name` と同じにする）
   - ルートディレクトリ（Advanced settings の Path）: `worker`
   - デプロイコマンド: `npx wrangler deploy`（既定のまま）
   - 本番のブランチ: `worker/` が入っているブランチ（main にマージ後は `main`）
3. 最初のデプロイが終わったら、その Worker の「設定」→「変数とシークレット」→「追加」で、種類 **シークレット**、名前 `GEMINI_API_KEY`、値に API キーを入れて保存します（手順4の `wrangler secret put` の代わり）。シークレットは再デプロイしても消えません。
4. Worker の URL（`https://mochimono-relay.<アカウント>.workers.dev`）を控え、手順5へ進みます。
- `[vars]` は `wrangler.toml` の値でデプロイのたびに上書きされます。変えるときは `wrangler.toml` を直してコミットします。

## 3. 設定値（`wrangler.toml` の `[vars]`）
| 名前 | 内容 | 例 |
|---|---|---|
| `ALLOWED_ORIGINS` | アプリのオリジン（カンマ区切り・完全一致。パスは付けない） | `https://<ユーザー名>.github.io` |
| `GEMINI_FALLBACK_MODEL` | 軽いモデル（任意）。**アドバイスは最初からこれを使う**。読み取りは `GEMINI_MODEL` が混雑（503）などで2回続けて失敗したときと、30秒で答えないとき（待ちながら同時に頼み、先に読めた方を使う）に使う。未設定なら `GEMINI_MODEL` | `gemini-flash-lite-latest` |
| `GEMINI_MODEL` | 使うモデル（無料枠で使えるものは変わるので、ここで替える。特定の版は提供終了で 404 になるので、最新の Flash を指す別名を使う） | `gemini-flash-latest` |
| `DAILY_LIMIT_ADVICE` | アドバイスの1日の上限（日本時間で数える） | `50` |
| `DAILY_LIMIT_EXTRACT` | 読み取りの1日の上限 | `30` |
| `DAILY_LIMIT_ITEMS` | 「持ち物に追加」の AI の候補の1日の上限（2026-12-07 追加。未設定なら 0 回で、アプリは今までどおりの下書きになる） | `100` |
| `DAILY_LIMIT_PUSH` | 通知（「相手が準備OK」と「試しに送る」の合計）の1日の上限（2026-12-12 追加。設定は `docs/push-setup.md`） | `100` |
| `VAPID_SUBJECT` | 通知の送る元の連絡先（プッシュサービスに渡す。アプリの URL） | `https://<ユーザー名>.github.io/mochimono-check/` |

- 通知（プッシュ通知）を使うときは、シークレット `VAPID_PRIVATE_KEY`・`SUPABASE_URL`・`SUPABASE_SERVICE_ROLE_KEY` も登録します（手順は `docs/push-setup.md`）。
- 開発中に `http://localhost:5173` から試すときは、本番とは別の Worker（`--name` を変える、または `wrangler.toml` の `[env.dev]`）で `ALLOWED_ORIGINS` に足してください。本番の許可オリジンには足さないでください。

## 4. API キーを登録してデプロイ
```sh
npx wrangler secret put GEMINI_API_KEY   # 聞かれたらキーを貼り付ける（画面に表示されません）
npx wrangler deploy
```
表示された URL（`https://mochimono-relay.<アカウント>.workers.dev`）を控えます。

## 5. アプリに中継サーバーの URL を設定
1. GitHub のリポジトリの Settings → Secrets and variables → Actions → **Variables** に
   `VITE_ADVICE_RELAY_URL` = 手順4の URL（末尾の `/` なし）を登録します。URL は秘密の値ではありません。
2. Actions の「Deploy」をもう一度実行すると、アプリで AI のアドバイスと資料の読み取りが使えるようになります。
3. 手元で試すときは `.env.local` に `VITE_ADVICE_RELAY_URL=...` を書きます（`.env*.local` はコミットされません）。

## 6. 確かめる
- アプリの「アドバイスの設定」で「AI でアドバイスを作る」をオンにし、準備OKにしてアドバイスが出ることを確かめます。
- 許可していないオリジンからは 403 になります。
  ```sh
  curl -i -X POST https://mochimono-relay.<アカウント>.workers.dev/v1/advice -H 'Content-Type: application/json' -d '{}'
  # → 403 forbidden_origin（Origin が無いため）
  ```
- ログ（`npx wrangler tail`、またはダッシュボードの Worker →「Observability」→「ログ」）には端点・メソッド・ステータスだけが出ます。リクエストや応答の中身は出ません。
- 読み取りが失敗したときは、画面の文の後ろに「（原因: gemini_404）」のような印が出ます。印の意味は下のログと同じです（`network`・`timeout` はアプリから中継サーバーまでの通信エラー・時間切れ）。
- 読み取りやアドバイスが「失敗しました」になるときは、ログの次の行で原因の種類が分かります（Gemini のエラー本文は出しません）。
  - `{"endpoint":"extract","upstreamStatus":404,"reason":"http",...}`: Gemini が HTTP エラー。400・403 は API キーの誤り、404 は `GEMINI_MODEL` のモデル名が使えない（提供終了など。Google AI Studio で使えるモデル名を確かめて `wrangler.toml` を直す）、429 は Gemini の無料枠の上限
  - `upstreamStatus` が 503: Gemini が混雑している（一時的）。読み取りは 1秒・2秒待って自動でやり直し、3回目は `GEMINI_FALLBACK_MODEL` で試す。アドバイスは待たずにもう一度試す（やり直したときは `"retry":1` の行が出る）
  - `"reason":"timeout"`: Gemini が時間内（読み取り 85秒・アドバイス 20秒）に答えなかった。アドバイスでは、1回目が 10秒で答えないと `"retry":1,"reason":"timeout","nextModel":"same"` の行が出て、もう一度試す
  - `{"endpoint":"extract","backup":"start"}`: 読み取りで `GEMINI_MODEL` が 30秒で答えず、軽いモデルにも頼んだ。`"backup":"ok"` は軽いモデルの結果を使った、`"backup":"failed"` は軽いモデルが失敗した（`GEMINI_MODEL` は待ち続ける）
  - `"reason":"no_text","finishReason":"MAX_TOKENS"`: 応答が長すぎて途中で切れた
  - `{"endpoint":"extract","relayError":"internal"}`: API キー（`GEMINI_API_KEY`）が登録されていない

## 上限とエラー
| 状況 | 中継サーバー | アプリの動き |
|---|---|---|
| 1日の上限に達した | 429 | アドバイスはルールに戻す。読み取りは「今日はこれ以上読み取れません」。持ち物の候補は「今日は AI で持ち物を探せる回数を使い切りました」と出し、今までどおりの下書きで追加 |
| Gemini のエラー・時間切れ・不正な応答 | 502 | アドバイスはルールに戻す。読み取りはエラー表示。持ち物の候補は今までどおりの下書きで追加 |
| 本文が大きすぎる | 413 | 「資料が大きすぎます。分けて登録してください」 |

## キーを替えるとき・止めるとき
- キーが漏れた疑いがあるときは、AI Studio でキーを削除し、新しいキーで `npx wrangler secret put GEMINI_API_KEY` をやり直します。
- 中継サーバーを止めるときは GitHub の Variables から `VITE_ADVICE_RELAY_URL` を消して再デプロイします（Worker は `npx wrangler delete` で削除できます）。
