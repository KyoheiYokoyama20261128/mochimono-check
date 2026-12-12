-- 通知（プッシュ通知。design.md 5.17、Q28）。適用済みのマイグレーションは書き換えず、ここで足す。
-- 1. 通知の設定（世帯で共通）を household_advice_settings に足す。通知するリストの既定は空（どのリストも通知しない）。
--    種類（準備がまだ・今回だけの持ち物の予告・相手が準備OKにした）の既定はオン、準備がまだの時刻は 20:30（30分刻み）。
-- 2. 端末ごとの購読（Web Push の送り先）push_subscriptions。読み込みは自分の購読だけ、書き込みは RPC だけ。
--    送るのは中継サーバー（Cloudflare Workers）で、サービスの鍵（service_role）で読む・消す（RLS の外）。
--
-- 古いアプリとの互換: 通知を知らない古いアプリは save_advice_settings に notify_* キーを入れない。
-- そのときは保存済みの値を残す（ほかの設定を変えても通知の設定が消えないように）。
-- このファイルを適用する前のサーバーでは、新しいアプリが送るキーは無視される（オンにしても保存されない）ので、
-- 通知に対応したアプリを公開する前に適用すること。
alter table public.household_advice_settings
  add column notify_checklist_ids uuid[] not null default '{}' check (cardinality(notify_checklist_ids) <= 50),
  add column notify_not_ready boolean not null default true,
  add column notify_not_ready_at text not null default '20:30'
    check (notify_not_ready_at ~ '^([01][0-9]|2[0-3]):(00|30)$'),
  add column notify_upcoming boolean not null default true,
  add column notify_partner_ready boolean not null default true;

-- p_settings のキー p_key が無ければ null、真偽値なら値、それ以外は invalid_payload
create function private.optional_boolean(p_settings jsonb, p_key text) returns boolean
language plpgsql immutable set search_path = ''
as $$
begin
  if not (p_settings ? p_key) then return null; end if;
  if jsonb_typeof(p_settings -> p_key) is distinct from 'boolean' then
    raise exception using errcode = 'P0001', message = 'invalid_payload';
  end if;
  return (p_settings ->> p_key)::boolean;
end $$;

revoke all on function private.optional_boolean(jsonb, text) from public;

-- 世帯の設定を丸ごと保存する（後勝ち）。20261214002100 の版に notify_* を足しただけ。
-- 渡されなかったキー（keyword_exclusions / source_exclusions / show_parade / show_sky / year_end_day_off /
-- upcoming_source_ids / birthdays / kids_mode / notify_*）は保存済みの値を残す
create or replace function public.save_advice_settings(p_settings jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_me public.household_members := private.my_membership();
  v_row public.household_advice_settings;
  v_keyword jsonb;
  v_source jsonb;
  v_parade boolean;
  v_sky boolean;
  v_year_end boolean;
  v_upcoming uuid[];
  v_birthdays jsonb;
  v_kids boolean;
  v_notify_ids uuid[];
  v_notify_not_ready boolean;
  v_notify_at text;
  v_notify_upcoming boolean;
  v_notify_partner boolean;
begin
  if jsonb_typeof(p_settings) is distinct from 'object'
     or (p_settings ->> 'advice_target') is null or (p_settings ->> 'advice_target') not in ('all', 'selected')
     or jsonb_typeof(p_settings -> 'use_ai') is distinct from 'boolean' then
    raise exception using errcode = 'P0001', message = 'invalid_payload';
  end if;
  if p_settings ? 'keyword_exclusions' then
    v_keyword := private.list_exclusions(p_settings -> 'keyword_exclusions', 'word', 20);
  end if;
  if p_settings ? 'source_exclusions' then
    v_source := private.list_exclusions(p_settings -> 'source_exclusions', 'source_id', 100);
  end if;
  if p_settings ? 'show_parade' then
    if jsonb_typeof(p_settings -> 'show_parade') is distinct from 'boolean' then
      raise exception using errcode = 'P0001', message = 'invalid_payload';
    end if;
    v_parade := (p_settings ->> 'show_parade')::boolean;
  end if;
  if p_settings ? 'show_sky' then
    if jsonb_typeof(p_settings -> 'show_sky') is distinct from 'boolean' then
      raise exception using errcode = 'P0001', message = 'invalid_payload';
    end if;
    v_sky := (p_settings ->> 'show_sky')::boolean;
  end if;
  if p_settings ? 'year_end_day_off' then
    if jsonb_typeof(p_settings -> 'year_end_day_off') is distinct from 'boolean' then
      raise exception using errcode = 'P0001', message = 'invalid_payload';
    end if;
    v_year_end := (p_settings ->> 'year_end_day_off')::boolean;
  end if;
  if p_settings ? 'upcoming_source_ids' then
    -- UUID の配列・100件まで（違えば invalid_payload）。重複は最初の位置にまとめる
    v_upcoming := array(
      select u from unnest(private.uuid_array(p_settings -> 'upcoming_source_ids', 100)) with ordinality t(u, o)
      group by u order by min(o));
  end if;
  if p_settings ? 'birthdays' then
    v_birthdays := private.birthdays(p_settings -> 'birthdays');
  end if;
  if p_settings ? 'kids_mode' then
    if jsonb_typeof(p_settings -> 'kids_mode') is distinct from 'boolean' then
      raise exception using errcode = 'P0001', message = 'invalid_payload';
    end if;
    v_kids := (p_settings ->> 'kids_mode')::boolean;
  end if;
  if p_settings ? 'notify_checklist_ids' then
    -- UUID の配列・50件まで（違えば invalid_payload）。重複は最初の位置にまとめる
    v_notify_ids := array(
      select u from unnest(private.uuid_array(p_settings -> 'notify_checklist_ids', 50)) with ordinality t(u, o)
      group by u order by min(o));
  end if;
  v_notify_not_ready := private.optional_boolean(p_settings, 'notify_not_ready');
  v_notify_upcoming := private.optional_boolean(p_settings, 'notify_upcoming');
  v_notify_partner := private.optional_boolean(p_settings, 'notify_partner_ready');
  if p_settings ? 'notify_not_ready_at' then
    if jsonb_typeof(p_settings -> 'notify_not_ready_at') is distinct from 'string'
       or (p_settings ->> 'notify_not_ready_at') !~ '^([01][0-9]|2[0-3]):(00|30)$' then
      raise exception using errcode = 'P0001', message = 'invalid_payload';
    end if;
    v_notify_at := p_settings ->> 'notify_not_ready_at';
  end if;
  insert into public.household_advice_settings as s (household_id, audience_keywords, advice_target,
      advice_checklist_ids, no_day_off_checklist_ids, keyword_exclusions, source_exclusions, use_ai,
      show_parade, show_sky, year_end_day_off, upcoming_source_ids, birthdays, kids_mode,
      notify_checklist_ids, notify_not_ready, notify_not_ready_at, notify_upcoming, notify_partner_ready, updated_by, updated_at)
    values (v_me.household_id,
      private.text_array(p_settings -> 'audience_keywords', 1, 20, 20),
      p_settings ->> 'advice_target',
      private.uuid_array(p_settings -> 'advice_checklist_ids', 50),
      private.uuid_array(p_settings -> 'no_day_off_checklist_ids', 50),
      coalesce(v_keyword, '[]'::jsonb), coalesce(v_source, '[]'::jsonb),
      (p_settings ->> 'use_ai')::boolean,
      coalesce(v_parade, true), coalesce(v_sky, true), coalesce(v_year_end, true),
      coalesce(v_upcoming, '{}'), coalesce(v_birthdays, '[]'::jsonb), coalesce(v_kids, false),
      coalesce(v_notify_ids, '{}'), coalesce(v_notify_not_ready, true), coalesce(v_notify_at, '20:30'),
      coalesce(v_notify_upcoming, true), coalesce(v_notify_partner, true),
      v_me.id, now())
  on conflict (household_id) do update set
    audience_keywords = excluded.audience_keywords, advice_target = excluded.advice_target,
    advice_checklist_ids = excluded.advice_checklist_ids, no_day_off_checklist_ids = excluded.no_day_off_checklist_ids,
    keyword_exclusions = coalesce(v_keyword, s.keyword_exclusions),
    source_exclusions = coalesce(v_source, s.source_exclusions),
    use_ai = excluded.use_ai,
    show_parade = coalesce(v_parade, s.show_parade),
    show_sky = coalesce(v_sky, s.show_sky),
    year_end_day_off = coalesce(v_year_end, s.year_end_day_off),
    upcoming_source_ids = coalesce(v_upcoming, s.upcoming_source_ids),
    birthdays = coalesce(v_birthdays, s.birthdays),
    kids_mode = coalesce(v_kids, s.kids_mode),
    notify_checklist_ids = coalesce(v_notify_ids, s.notify_checklist_ids),
    notify_not_ready = coalesce(v_notify_not_ready, s.notify_not_ready),
    notify_not_ready_at = coalesce(v_notify_at, s.notify_not_ready_at),
    notify_upcoming = coalesce(v_notify_upcoming, s.notify_upcoming),
    notify_partner_ready = coalesce(v_notify_partner, s.notify_partner_ready),
    updated_by = excluded.updated_by, updated_at = excluded.updated_at
  returning * into v_row;
  return private.advice_settings_json(v_row);
end $$;

revoke execute on function public.save_advice_settings(jsonb) from public, anon;
grant execute on function public.save_advice_settings(jsonb) to authenticated;

-- ===== 端末ごとの購読 =====

-- 既知のプッシュサービスの https の URL か（Apple・Google・Mozilla・Microsoft。中継サーバーが送る先を限る）
create function private.is_push_endpoint(p_endpoint text) returns boolean
language sql immutable set search_path = ''
as $$
  select p_endpoint is not null and char_length(p_endpoint) <= 2048
    and p_endpoint ~ '^https://([a-z0-9-]+\.)*(push\.apple\.com|fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)/[^[:space:]]*$'
$$;

revoke all on function private.is_push_endpoint(text) from public;

create table public.push_subscriptions (
  endpoint text primary key check (private.is_push_endpoint(endpoint)),
  household_id uuid not null references public.households (id) on delete cascade,
  member_id uuid not null,
  -- 端末の公開鍵（P-256 の 65 バイト）と認証の秘密（16 バイト）。どちらも base64url（= なし）
  p256dh text not null check (p256dh ~ '^[A-Za-z0-9_-]{87}$'),
  auth text not null check (auth ~ '^[A-Za-z0-9_-]{22}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- メンバーが世帯から抜ける・外されると、その人の購読も消える
  foreign key (household_id, member_id) references public.household_members (household_id, id) on delete cascade
);
create index push_subscriptions_household_idx on public.push_subscriptions (household_id);
create index push_subscriptions_member_idx on public.push_subscriptions (member_id);

alter table public.push_subscriptions enable row level security;

-- 呼び出した人のメンバー ID（属していなければ null）
create function private.my_member_id() returns uuid
language sql stable security definer set search_path = ''
as $$ select id from public.household_members where user_id = auth.uid() $$;

revoke all on function private.my_member_id() from public;
grant execute on function private.my_member_id() to authenticated;

-- 読めるのは自分の購読だけ（相手の端末の送り先は見せない）
create policy push_subscriptions_select on public.push_subscriptions
  for select to authenticated using (member_id = (select private.my_member_id()));

revoke all on table public.push_subscriptions from anon, authenticated;
grant select on table public.push_subscriptions to authenticated;

-- 1人あたりの購読の上限（端末を替えても古いものが残り続けないように）
create function private.push_subscriptions_per_member() returns int
language sql immutable set search_path = ''
as $$ select 10 $$;

revoke all on function private.push_subscriptions_per_member() from public;

-- この端末の購読を保存する（同じ endpoint は呼んだ人のものに付け替える）。1人10台まで、更新の古いものから消す
create function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_me public.household_members := private.my_membership();
  v_now timestamptz := clock_timestamp();
begin
  if not private.is_push_endpoint(p_endpoint)
     or p_p256dh is null or p_p256dh !~ '^[A-Za-z0-9_-]{87}$'
     or p_auth is null or p_auth !~ '^[A-Za-z0-9_-]{22}$' then
    raise exception using errcode = 'P0001', message = 'invalid_payload';
  end if;
  insert into public.push_subscriptions as s (endpoint, household_id, member_id, p256dh, auth, created_at, updated_at)
    values (p_endpoint, v_me.household_id, v_me.id, p_p256dh, p_auth, v_now, v_now)
  on conflict (endpoint) do update set
    household_id = excluded.household_id, member_id = excluded.member_id,
    p256dh = excluded.p256dh, auth = excluded.auth, updated_at = excluded.updated_at;
  delete from public.push_subscriptions
    where endpoint in (
      select endpoint from public.push_subscriptions where member_id = v_me.id
      order by updated_at desc, endpoint offset private.push_subscriptions_per_member());
end $$;

-- この端末の購読を消す（自分の購読だけ。無ければ何もしない）
create function public.delete_push_subscription(p_endpoint text) returns void
language plpgsql security definer set search_path = ''
as $$
declare v_me public.household_members := private.my_membership();
begin
  delete from public.push_subscriptions where endpoint = p_endpoint and member_id = v_me.id;
end $$;

revoke execute on function public.save_push_subscription(text, text, text), public.delete_push_subscription(text) from public, anon;
grant execute on function public.save_push_subscription(text, text, text), public.delete_push_subscription(text) to authenticated;
