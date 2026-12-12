-- 中継サーバー（Cloudflare Workers）がサービスの鍵（service_role）で読む・消す表の権限を明示する
-- （design.md 5.17・Q28）。
--
-- これまでは、Supabase が public スキーマの新しい表に自動で付ける権限（既定の権限）に頼っていた。
-- 新しい表に自動で権限を付けない設定のプロジェクトでは service_role に権限が無く、
-- 中継サーバーの読み込みが 403（permission denied）になっていた。
--
-- 付けるのは中継サーバーが使う分だけ（世帯のメンバー・設定・リストと持ち物・資料と項目・購読を読む、
-- 無くなった購読を消す）。service_role は RLS の外なので、RLS の規則は変わらない。
-- アプリ（anon / authenticated）の権限は変えない。

grant usage on schema public to service_role;

grant select on table
  public.household_members,
  public.household_advice_settings,
  public.checklists,
  public.items,
  public.info_sources,
  public.info_entries,
  public.push_subscriptions
to service_role;

grant delete on table public.push_subscriptions to service_role;
