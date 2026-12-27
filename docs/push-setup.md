# 通知（プッシュ通知）の設定手順

iPhone のホーム画面に追加したアプリに、持ち物の準備の通知を送ります（設計は `docs/design.md` 5.17）。
通知を送るのは中継サーバー（`worker/`。設定は `docs/worker-setup.md`）なので、**共有モード（`docs/supabase-setup.md`）と中継サーバーの両方を設定したあと**に行います。

> **通知の鍵（`VAPID_PRIVATE_KEY`）と Supabase のサービスの鍵（`SUPABASE_SERVICE_ROLE_KEY`）は、Cloudflare のシークレットにだけ登録します。**
> リポジトリ・`wrangler.toml`・GitHub の Variables / Secrets・チャット・ログには書かないでください。サービスの鍵は RLS を通らずにすべてのデータを読み書きできる鍵です。

## 1. データベースに通知の列・表を足す
`supabase/migrations/20261216002300_push_notifications.sql`・`supabase/migrations/20261217002400_relay_service_role_grants.sql`・`supabase/migrations/20261218002500_notify_days.sql`・（ほかの機能の `20261227002600_timetable_and_fold.sql` のあとに）`supabase/migrations/20261227002700_notify_breaks.sql` を、この順に、`docs/supabase-setup.md` の手順2と同じ方法（SQL Editor で実行、または `npx supabase db push`）で適用します。
- 世帯の設定（`household_advice_settings`）に通知の設定の列が増え、端末の購読を覚える表 `push_subscriptions` ができます。
- 古いアプリのままでも動きます（通知の設定は保存済みの値のまま残ります）。
- 3つ目のファイルは、リストごとの「準備がまだ」で知らせる日（持って行く日の曜日と祝日）を足します。
- 2つ目のファイルは、中継サーバー（サービスの鍵）が読む表の権限を付けます。新しい表に自動で権限を付けない設定のプロジェクトでは、これが無いと試しに送るが `supabase_403` になります。

## 2. Supabase のサービスの鍵を控える
1. Supabase のダッシュボードで、プロジェクトの **Project Settings** → **API Keys** を開きます。
2. **Secret keys** の鍵（`sb_secret_…`）を作るかコピーします。古い形の **service_role** の鍵（`eyJ…`）でも使えます。
3. あわせて **Project URL**（`https://<project>.supabase.co`）を控えます。

## 3. 通知の鍵（VAPID）を作る
通知の送る元を証明する鍵の組です。どちらかの方法で作ります。作った値（JSON）は**人に見せないでください**。

- **アプリで作る**: 手順4の前でも、共有モードのアプリの「設定」→［通知の設定］を開くと「通知の準備ができていません」と出て、その下の「設定する人向け: 通知の鍵を作る」→［通知の鍵を作る］で作れます。［コピー］で値をコピーします（作った値はどこにも送られません）。
- **PC で作る**（Node.js 20 以降）:
  ```sh
  node -e "crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign']).then(k=>crypto.subtle.exportKey('jwk',k.privateKey)).then(({kty,crv,x,y,d})=>console.log(JSON.stringify({kty,crv,x,y,d})))"
  ```

値は `{"kty":"EC","crv":"P-256","x":"…","y":"…","d":"…"}` の形です。公開鍵（アプリが購読に使う）は中継サーバーがこの値から作って返すので、アプリのビルドの設定は増えません。

## 4. 中継サーバーにシークレットを登録する
Cloudflare のダッシュボードの Worker（`mochimono-relay`）→「設定」→「変数とシークレット」→「追加」で、種類 **シークレット** で次の3つを登録します（PC からは `npx wrangler secret put <名前>`）。

| 名前 | 値 |
|---|---|
| `VAPID_PRIVATE_KEY` | 手順3の JSON（1行のまま） |
| `SUPABASE_URL` | 手順2の Project URL（末尾の `/` なし） |
| `SUPABASE_SERVICE_ROLE_KEY` | 手順2のサービスの鍵 |

`wrangler.toml` には、30分ごとの定期実行（`[triggers]`。「準備がまだ」と予告を送る）と、`[vars]` に通知の上限 `DAILY_LIMIT_PUSH`（「相手が準備OK」と「試しに送る」の合計。既定 100）と、送る元の連絡先 `VAPID_SUBJECT`（アプリの URL）があります。シークレットは再デプロイしても消えません。

## 5. デプロイする
- 中継サーバー: `worker/` の変更が入ったブランチ（main）で自動デプロイ（Workers Builds）されるか、`worker/` で `npx wrangler deploy`。
- アプリ: GitHub の Actions の「Deploy」（main にマージすると動く）。通知を受け取る Service Worker（`push-sw.js`）が入ります。

## 6. iPhone で受け取る（夫婦それぞれの iPhone で）
1. iOS 16.4 以降で、**ホーム画面に追加したアプリ**から開きます（Safari で開いたままでは受け取れません）。
2. 「設定」→［通知の設定］→「この端末で受け取る」をオンにし、通知を「許可」します。
3. ［この端末に試しに送る］で「通知のテスト」が届くことを確かめます。
4. 「通知するリスト」で通知したいリストをオンにします（**既定はすべてオフ**）。オンにしたリストは、その下で「準備がまだ」で知らせる日を選べます（既定はすべて）。選ぶのは**持って行く日**の曜日で、20:30 の通知はその前の日に届きます（ボタンの下に、通知が届く日が出ます）。たとえば、平日に持って行くリストは月〜金（日〜木の夜に届く）、週明けの月曜に持って行くリストは月（日曜の夜に届く）にします。土日に持って行くリストは土・日を選び、アドバイスの設定の「土日祝日はお休みの日とみなす」をオフにします。種類（準備がまだ・今回だけの持ち物の予告・相手が準備OKにした）と「準備がまだ」の時刻は世帯で共通です。

- 許可を「許可しない」にしてしまったときは、iPhone の「設定」→「通知」→「持ち物」で許可します。
- ログアウトすると、その端末では受け取らなくなります。

## 7. 確かめる・困ったとき
- ［この端末に試しに送る］が失敗したときは、画面の文の後ろに原因の印（例「（原因: supabase_403）」）が出ます。印の意味は下のログの `detail` と同じです。
- ログ（ダッシュボードの Worker →「Observability」→「ログ」、または `npx wrangler tail`）には件数・状態番号だけが出ます。リスト名・名前・送り先・鍵は出ません。
  - `{"push":"partnerReady","targets":1,"sent":1,"gone":0,"failed":[]}`: 相手の端末1台に送った
  - `"gone":1`: その端末の購読が無くなっていた（アプリを消した・通知をやめた）。記録は自動で消えます
  - `"failed":[403]`: プッシュサービスが断った。通知の鍵を替えた直後なら、その端末でアプリを開き直すと新しい鍵で購読し直します
  - `"reasons":["BadJwtToken"]`: プッシュサービス（Apple）が断った理由の印。試しに送るの原因の印にも `push_403_BadJwtToken` のように付きます
  - `{"relayError":"internal","detail":"not_configured"}`: 手順4のシークレットが無い・形が違う
  - `{"relayError":"upstream_error","detail":"supabase_401"}`: `SUPABASE_URL` かサービスの鍵が違う（ログインが切れているときは `"relayError":"unauthorized"`）
  - `{"relayError":"upstream_error","detail":"supabase_403"}`: サービスの鍵に表を読む権限が無い。手順1の2つ目のファイル（`20261217002400_relay_service_role_grants.sql`）を適用する
- 「相手が準備OKにした」は、同じリスト・同じ日（対象日）には1回だけです。自分のほかの端末には届きません。
- 「準備がまだ」と「今回だけの持ち物の予告」は、中継サーバーの定期実行（30分ごと。`wrangler.toml` の `[triggers]`）で送ります。ダッシュボードの Worker →「設定」→「トリガー」に `0,30 * * * *` が出ていれば動いています。定期実行のログは次の形です。
  - `{"cron":"push","slot":"20:30","households":1,"notices":1,"sent":2,"errors":[]}`: 20:30 の回に通知を1つ、端末2台に送った
  - `"households":0`: その時刻に送るものがある世帯が無かった（時刻が違う・通知するリストが無い）
  - `"skipped":"not_configured"`: 手順4のシークレットが無い
  - `"errors":["supabase_401"]`: Supabase を読めなかった（`SUPABASE_URL` かサービスの鍵が違う）
- 「準備がまだ」は、準備する日（夜の通知なら次の日）がお休みの日（アドバイスの設定の「土日祝日はお休みの日とみなす」がオンのリストで、土日・祝日・年末年始でその日の情報が無い日）には届きません。今回だけの持ち物がある日は届きます。

## 鍵を替えるとき・止めるとき
- 通知の鍵が漏れた疑いがあるときは、手順3で新しい鍵を作り `VAPID_PRIVATE_KEY` を登録し直します。各端末はアプリを開いたときに新しい鍵で購読し直します。
- サービスの鍵が漏れた疑いがあるときは、Supabase で鍵を無効にして作り直し、`SUPABASE_SERVICE_ROLE_KEY` を登録し直します。
- 通知を止めるときは、シークレット `VAPID_PRIVATE_KEY` を削除します（アプリは「通知の準備ができていません」になります）。
