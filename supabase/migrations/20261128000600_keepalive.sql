-- 無料プランの一時停止（1週間通信がないと Paused）を防ぐための関数（design.md 9.15）。
-- GitHub Actions（.github/workflows/keepalive.yml）が2日おきに anon の鍵で呼ぶ。
-- テーブルには触れず、何のデータも返さない。anon に許すのはこの関数の実行だけ。
create or replace function public.keepalive() returns boolean
language sql stable security invoker set search_path = ''
as $$ select true $$;

revoke execute on function public.keepalive() from public;
grant execute on function public.keepalive() to anon, authenticated;
