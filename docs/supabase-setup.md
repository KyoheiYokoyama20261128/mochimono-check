# 第2段階（夫婦で共有）の設定手順

持ち物チェックを夫婦で共有するために、Supabase（データの保存先）と GitHub（アプリの公開）を設定する手順です。設計の詳細は [`design.md`](./design.md) の 9章を見てください。

- 所要時間: 30〜45分くらい
- 費用: Supabase の無料プラン（Free）で足ります
- 用意するもの: パソコン（ブラウザ）、GitHub のアカウント、自分のメールアドレス、パートナーのメールアドレス
- この手順は、第2段階のプログラムが main ブランチに入ったあとに行います。**手順7（GitHub に値を登録）をするまでは、アプリは今までどおり端末の中だけで動きます。**

> Supabase の画面は時々デザインや名前が変わります。ボタンの名前が少し違うときは、近い名前のものを探してください。

---

## 1. Supabase のアカウントとプロジェクトを作る

1. https://supabase.com を開き、右上の **Start your project**（または **Sign in**）を押す
2. **Continue with GitHub** を押し、GitHub のアカウントでログインする
3. 初めてのときは組織（Organization）を作る画面が出る
   - Name: 好きな名前（例: `family`）
   - Type: **Personal**
   - Plan: **Free**
   - **Create organization** を押す
4. **New project** の画面で次のように入力する
   - Project name: `mochimono-check`
   - Database Password: **Generate a password** を押し、表示されたパスワードをパスワード管理アプリなどに保存する（あとで CLI を使うときに必要。アプリには入れない）
   - Region: **Northeast Asia (Tokyo)**
   - そのほかの項目（Security options など）は初期値のままでよい。「Data API を有効にする（Enable Data API）」が選べる場合は **有効** にする
5. **Create new project** を押し、準備ができるまで1〜2分待つ

## 2. テーブルと関数を作る（マイグレーションの適用）

リポジトリの `supabase/migrations/` にある SQL ファイルを、**ファイル名の順番どおりに**実行します。どちらか一方の方法で行ってください。

### 方法A: 画面に貼り付ける（おすすめ・簡単）

1. 左のメニューの **SQL Editor** を開く
2. 上の **+**（または **New query**）を押して空の画面を開く
3. GitHub でリポジトリの `supabase/migrations/20261128000100_households.sql` を開き、中身をすべてコピーして貼り付ける
4. 右下の **Run**（または Ctrl+Enter / ⌘+Enter）を押す。「Success. No rows returned」と出れば成功
5. 同じように、次の順番で1つずつ実行する
   1. `20261128000100_households.sql`
   2. `20261128000200_checklists.sql`
   3. `20261128000300_functions.sql`
   4. `20261128000400_realtime.sql`
   5. `20261128000500_review_fixes.sql`（すでに 1〜4 を適用済みの場合も、これだけ追加で実行してください）
6. 途中でエラーが出たら、そこで止めて内容をメモしてください（同じファイルを2回実行すると「already exists」のエラーになります。そのときは次のファイルに進んでよいです）

### 方法B: コマンドで適用する（パソコンにリポジトリがある場合）

```sh
npx supabase login                          # ブラウザが開くのでログイン
npx supabase link --project-ref <プロジェクトID>   # ID はプロジェクトの URL https://supabase.com/dashboard/project/<ここ>
npx supabase db push                        # Database Password を聞かれたら手順1で保存したものを入力
```

### 確認

- 左のメニューの **Table Editor** に `households` `household_members` `household_invites` `household_join_attempts` `checklists` `items` が並んでいる
- それぞれのテーブルに **RLS enabled**（鍵のマーク）が付いている。付いていない（「RLS disabled」「Unrestricted」と出る）ものがあれば、手順をやり直すか連絡してください

## 3. ログイン（メールのコード）の設定

### 3-1. メールでのログインを有効にする

1. 左のメニューの **Authentication** を開く
2. **Sign In / Providers**（または **Providers**）を開き、**Email** を押す
3. 次のように設定して **Save** を押す
   - Enable Email provider: **オン**
   - Confirm email: **オン**（初期値のまま）
   - Email OTP Length: **6**
   - Email OTP Expiration: **600**（10分。初期値の 3600 でもよい）
4. 同じ画面か **Sign In / Providers** の一覧で、**Allow anonymous sign-ins** が **オフ** になっていることを確認する

### 3-2. メールの本文を「6桁のコード」にする

初めてログインする人には「Confirm signup」、2回目以降の人には「Magic Link」のメールが送られます。**両方**を書き換えます。

1. **Authentication** → **Emails**（または **Email Templates**）を開く
2. **Confirm signup** を選び、次のように書き換えて **Save** を押す
   - Subject: `持ち物チェックのログインコード`
   - Body（Source / HTML の欄に、元の内容をすべて消してから貼り付け）:

```html
<h2>持ち物チェックのログインコード</h2>
<p>アプリの画面に次の6桁のコードを入力してください。</p>
<p style="font-size:28px;font-weight:bold;letter-spacing:4px">{{ .Token }}</p>
<p>このメールに心当たりがない場合は、何もせずに削除してください。</p>
```

3. **Magic Link** も同じ件名・本文にして **Save** を押す
   - 本文に `{{ .ConfirmationURL }}`（リンク）が残っていないことを確認する。リンクを押すと Safari 本体で開いてしまい、ホーム画面のアプリはログインできないためです

### 3-3. アプリの URL を登録する

1. **Authentication** → **URL Configuration** を開く
2. Site URL: `https://<GitHubのユーザー名>.github.io/mochimono-check/` を入力して **Save**
3. Redirect URLs の **Add URL** で同じ URL を追加する（パソコンで開発する人は `http://localhost:5173/mochimono-check/` も）

### 3-4. メールの送信について（大事）

Supabase に最初から付いているメール送信は、**送れる数が少なく（1時間に数通）、送り先も Supabase の組織のメンバーのアドレスに限られます**。パートナーにもコードが届くよう、次のどちらかを行ってください。

- **方法A（簡単）: パートナーを組織のメンバーに招待する**
  1. 左下の自分のアイコン、または画面上部の組織名から **Organization settings** → **Team** を開く
  2. **Invite** を押し、パートナーのメールアドレスを入力して招待する（権限は一番弱いものを選ぶ）
  3. パートナーに届いた招待メールから参加してもらう
  - パートナーも Supabase の管理画面を見られるようになる点に注意してください
- **方法B: 自分の Gmail から送る（SMTP の設定）**
  1. Google アカウントで2段階認証を有効にし、https://myaccount.google.com/apppasswords で「アプリ パスワード」を作る（16文字）
  2. Supabase の **Authentication** → **Emails** → **SMTP Settings** で **Enable Custom SMTP** をオンにし、次を入力して **Save**
     - Sender email: 自分の Gmail アドレス / Sender name: `持ち物チェック`
     - Host: `smtp.gmail.com` / Port: `587`
     - Username: 自分の Gmail アドレス / Password: 1. のアプリ パスワード

どちらの方法でも、ログインは端末ごとに最初の1回だけなので、送信数の上限で困ることはほとんどありません。

## 4. 相手の変更がすぐ届く設定（Realtime）の確認

手順2の `20261128000400_realtime.sql` で設定済みです。念のため確認します。

1. 左のメニューの **Database** → **Publications** を開く
2. `supabase_realtime` の行の **Tables**（数字）を押す
3. `checklists` `items` `household_members` がオンになっていることを確認する（オフなら押してオンにする）

## 5. URL と鍵（anon key）を控える

1. 左下の歯車 **Project Settings** を開く
2. **Data API**（または **API**）を開き、**Project URL**（`https://xxxxxxxx.supabase.co`）をコピーして控える
3. **API Keys** を開き、次のどちらかをコピーして控える
   - **Publishable key**（`sb_publishable_` で始まる）。あればこちら
   - なければ **Legacy API keys** タブの **anon** **public** の鍵（`eyJ` で始まる長い文字列）
4. **`service_role` や Secret key（`sb_secret_` で始まる）は絶対に使わないでください。** これは管理者用の鍵で、アプリに入れると誰でもすべてのデータを読み書きできてしまいます

> anon key / Publishable key は公開してよい鍵です。アプリの JavaScript に入り、誰でも見られます。データは「ログインした世帯のメンバーだけ」という決まり（RLS）で守られています。

## 6. （任意）パソコンで共有モードを試す

開発する人だけ。リポジトリのフォルダに `.env.local` を作り、次の2行を書くと `npm run dev` で共有モードになります（このファイルは Git に入りません）。消せば今までどおりのローカルモードに戻ります。

```
VITE_SUPABASE_URL=https://xxxxxxxx.supabase.co
VITE_SUPABASE_ANON_KEY=（手順5の鍵）
```

## 7. GitHub に URL と鍵を登録する

1. GitHub でリポジトリ `mochimono-check` を開く
2. 上のタブの **Settings** → 左のメニューの **Secrets and variables** → **Actions** を開く
3. **Variables** タブを選ぶ（Secrets ではありません）
4. **New repository variable** を押し、次の2つを登録する
   - Name: `VITE_SUPABASE_URL` / Value: 手順5の Project URL
   - Name: `VITE_SUPABASE_ANON_KEY` / Value: 手順5の鍵
   - 前後に空白や改行が入らないように注意する

## 8. アプリを公開し直す

1. リポジトリの **Actions** タブを開く
2. 左の **Deploy to GitHub Pages** を選ぶ
3. 右の **Run workflow** → Branch: `main` → **Run workflow** を押す
4. 緑のチェックが付くまで待つ（2〜3分）。赤い×になったら、ログに「両方設定してください」と出ていないか確認する（手順7の片方だけが登録されている）

## 9. iPhone で使い始める

### 世帯を作る人（例: パパ）
1. ホーム画面の「持ち物」アプリを開く。新しい版に切り替わるまで、一度閉じて開き直す（2回必要なことがあります）
2. 「ログイン」画面でメールアドレスを入力し、**コードを送る**
3. メールに届いた6桁のコードを入力する（キーボードの上にコードが出たら、それを押すだけで入ります）
4. **新しく世帯を作る** → 表示名（例: 「パパ」）を入力して **作る**
5. 「この端末のリストを共有に移しますか？」と出たら **移す**（今までのリストとチェック状態がそのまま移ります。この端末の元のデータも消えません）
6. 右上の ⚙（アプリの設定）→ **招待コードを発行** → **コードを発行する** → **LINE などで送る** でパートナーにコードを送る（24時間有効・1回だけ使えます）

### 参加する人（例: ママ）
1. iPhone の Safari で `https://<GitHubのユーザー名>.github.io/mochimono-check/` を開き、共有ボタン → **ホーム画面に追加**
2. ホーム画面のアプリを開き、メールアドレス → 6桁のコードでログインする
3. **招待コードで参加する** → 届いたコードと表示名（例: 「ママ」）を入力して **参加する**
4. 自分の端末にも今までのリストがあれば、⚙ → **この端末のリストを共有に移す** で追加できます

### 確認
- 2台で同じリストを開き、片方でチェックすると数秒でもう片方にも付く
- チェック画面の上に「最終チェック：今日 7:30（パパ）」、持ち物の行に「7:30 パパ」と出る

## 困ったとき

| 症状 | 確認すること |
|---|---|
| コードのメールが届かない | 迷惑メールフォルダ。パートナーのアドレスなら手順 3-4 をしたか。続けて何度も送ると上限で止まるので、1時間ほど待つ |
| メールにコードではなくリンクが書いてある | 手順 3-2 で **Confirm signup** と **Magic Link** の両方を書き換えたか |
| コードが8桁で届く | 手順 3-1 の Email OTP Length を 6 にする |
| 「コードが違うか、有効期限が切れています」 | 一番新しいメールのコードか（再送すると古いコードは使えない）。有効期限（手順 3-1）内か |
| 「招待コードが違うか、有効期限が切れています」 | 24時間以内か。一度使ったコード・発行し直す前の古いコードは使えない。新しく発行してもらう |
| 「すでに別の世帯に参加しています…」 | 間違えて自分で世帯を作り、そこにリストを作った（または移した）。その世帯のリストを全部削除してから、もう一度招待コードを入力する |
| アプリが「オフラインのため読み込めませんでした」のまま | 通信できるか。Supabase の管理画面でプロジェクトが **Paused**（無料プランは1週間使わないと一時停止）になっていたら **Restore project** を押す |
| 開いてもログイン画面にならない（今までどおり） | 手順7・8をしたか。アプリを閉じて開き直したか |

## 元に戻すには（共有をやめる）

1. 手順7の2つの Variables を削除する（**Variables** タブで各行の 🗑）
2. 手順8で公開し直す
3. アプリは今までどおりの「この端末だけ」のモードに戻り、共有に移す前に端末にあったリストが表示されます（共有してから追加・変更した内容は Supabase 側にだけあります。必要なら、戻す前に ⚙ → **バックアップを書き出す** で保存し、戻したあとに復元してください）
