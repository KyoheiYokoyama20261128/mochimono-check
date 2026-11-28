create extension if not exists pgcrypto with schema extensions;

-- RLS から呼ぶ補助関数を置く。Data API（PostgREST）には公開しない
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

create table public.households (
  id uuid primary key default gen_random_uuid(),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.household_members (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  user_id uuid not null unique references auth.users (id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 10),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (household_id, id)                       -- 複合外部キーの参照先
);
create index household_members_household_id_idx on public.household_members (household_id);

create table public.household_invites (
  code text primary key check (code ~ '^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$'),
  household_id uuid not null references public.households (id) on delete cascade,
  created_by uuid not null references public.household_members (id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz,
  used_by uuid references public.household_members (id) on delete set null
);
create index household_invites_household_id_idx on public.household_invites (household_id);

-- 招待コードの総当たり対策（失敗した試行だけ記録する）
create table public.household_join_attempts (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  attempted_at timestamptz not null default now()
);
create index household_join_attempts_user_idx on public.household_join_attempts (user_id, attempted_at);

-- 自分の世帯 ID（属していなければ null）。SECURITY DEFINER なので household_members の RLS を通らず、
-- household_members のポリシーから呼んでも再帰しない
create function private.my_household_id() returns uuid
language sql stable security definer set search_path = ''
as $$ select household_id from public.household_members where user_id = auth.uid() $$;

-- 表示名の前後の空白（全角空白を含む）を除き、1〜10文字でなければエラー
create function private.normalize_display_name(p_name text) returns text
language plpgsql immutable set search_path = ''
as $$
declare v text := regexp_replace(coalesce(p_name, ''), '^[[:space:]　]+|[[:space:]　]+$', '', 'g');
begin
  if char_length(v) < 1 or char_length(v) > 10 then
    raise exception using errcode = 'P0001', message = 'invalid_display_name';
  end if;
  return v;
end $$;

-- 世帯のメンバーでなければ null（バックアップ復元で他の世帯のメンバー ID が来たときなど）
create function private.member_or_null(p_household_id uuid, p_member_id uuid) returns uuid
language sql stable security invoker set search_path = ''
as $$ select id from public.household_members where household_id = p_household_id and id = p_member_id $$;

revoke all on function private.my_household_id(), private.normalize_display_name(text),
  private.member_or_null(uuid, uuid) from public;
grant execute on function private.my_household_id(), private.member_or_null(uuid, uuid) to authenticated;

alter table public.households enable row level security;
alter table public.household_members enable row level security;
alter table public.household_invites enable row level security;        -- ポリシーなし = 直接は読み書き不可
alter table public.household_join_attempts enable row level security;  -- 同上

create policy households_select on public.households
  for select to authenticated using (id = (select private.my_household_id()));
create policy household_members_select on public.household_members
  for select to authenticated using (household_id = (select private.my_household_id()));

-- 書き込みは RPC だけ。Supabase の既定の権限（anon / authenticated に全権限）を絞る
revoke all on table public.households, public.household_members,
  public.household_invites, public.household_join_attempts from anon, authenticated;
grant select on table public.households, public.household_members to authenticated;
