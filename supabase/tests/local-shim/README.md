# local-shim（Docker が使えない環境向け）

`supabase/tests/*.test.sql`（pgTAP）を、**Docker なしで**素の PostgreSQL に流すための仕組みです。
Docker が使えるなら、こちらではなく Supabase CLI を使ってください（design.md 9.14）。

```sh
npx supabase db start   # migrations も適用される
npx supabase test db
```

## 中身

| ファイル | 内容 |
|---|---|
| `shim.psql` | Supabase が用意しているもののうち、migrations とテストが使う部分の代用品。`anon` / `authenticated` / `service_role` ロール、public スキーマの既定の権限（`anon` / `authenticated` に全権限。`service_role` には付けない。既定の権限の無いプロジェクトでも中継サーバーが動くよう、migrations で明示した権限をテストで確かめるため）、`extensions` スキーマ、`auth.users`（`id` / `email` / `created_at` だけ）、`auth.uid()`（Supabase と同じく `request.jwt.claim.sub` か `request.jwt.claims` の `sub` を読む）、空の `supabase_realtime` publication |
| `run.sh` | 使い捨てのクラスタを `/tmp` に作り、`shim.psql` → `supabase/migrations/*.sql`（ファイル名順）を適用して、`pg_prove` で全テストを実行し、最後にクラスタを消す |

- **本物の Supabase プロジェクトには絶対に適用しないでください。** Supabase にはすべて最初からあります。
- `shim.psql` の拡張子が `.sql` でないのは、`supabase test db`（pg_prove）がテストとして拾わないようにするためです。
- テスト自体は本物と同じ仕組みでユーザーを切り替えます（`set local role authenticated; set local request.jwt.claims = '{"sub":"…"}'`）。代用品に合わせた書き方はしていません。

## 使い方

必要なもの: PostgreSQL 15 以上のサーバー、その版の pgTAP、`pg_prove`

```sh
# Debian / Ubuntu の例
apt-get install -y postgresql-16 postgresql-16-pgtap libtap-parser-sourcehandler-pgtap-perl

supabase/tests/local-shim/run.sh                                   # 全テスト
supabase/tests/local-shim/run.sh supabase/tests/02_household.test.sql   # 1ファイルだけ
KEEP=1 supabase/tests/local-shim/run.sh                            # 終わってもクラスタを残す（psql で中を見る）
```

- root で実行したときは、サーバー（`initdb` / `pg_ctl`）だけ OS の `postgres` ユーザーで動かします。
- `PG_BIN` でサーバーのバイナリの場所（既定: `/usr/lib/postgresql/<一番新しい版>/bin`）、`PGTAP_PORT` でポート（既定: 55432）を変えられます。

## 限界

代用品なので、ここで通っても Supabase 本体で通るとは限りません（`auth` スキーマの実際の定義、`postgres` ロールが superuser でないこと、Postgres の版の違いなど）。最終的な確認は CI（`.github/workflows/db-test.yml`）の `supabase test db` で行います。
