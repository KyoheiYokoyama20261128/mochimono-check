-- 明日のアドバイス: 世帯で1つの設定と、リスト・日付ごとのアドバイス（design-advice.md 2.6）
-- 読み込みは RLS の下で select、書き込みは RPC だけ（テーブルへの直接の insert / update / delete の権限は与えない）

create table public.household_advice_settings (
  household_id uuid primary key references public.households (id) on delete cascade,
  audience_keywords text[] not null default '{}' check (cardinality(audience_keywords) <= 20),
  advice_target text not null default 'all' check (advice_target in ('all', 'selected')),
  advice_checklist_ids uuid[] not null default '{}' check (cardinality(advice_checklist_ids) <= 50),
  no_day_off_checklist_ids uuid[] not null default '{}' check (cardinality(no_day_off_checklist_ids) <= 50),
  use_ai boolean not null default true,
  updated_by uuid,
  updated_at timestamptz not null,
  foreign key (household_id, updated_by)
    references public.household_members (household_id, id) on delete set null (updated_by)
);

create table public.daily_advices (
  household_id uuid not null references public.households (id) on delete cascade,
  checklist_id uuid not null,
  date date not null,
  sections jsonb not null
    check (jsonb_typeof(sections) = 'array' and jsonb_array_length(sections) between 1 and 5),
  source text not null check (source in ('gemini', 'rule')),
  fallback_reason text check (fallback_reason in ('unavailable', 'limit', 'invalid')),
  basis jsonb not null check (jsonb_typeof(basis) = 'object' and pg_column_size(basis) <= 32768),
  regeneration_count integer not null default 0 check (regeneration_count between 0 and 3),
  generated_at timestamptz not null,
  primary key (household_id, checklist_id, date),
  -- リストを消すとそのアドバイスも消える。他の世帯のリストは指定できない
  foreign key (household_id, checklist_id)
    references public.checklists (household_id, id) on delete cascade
);
create index daily_advices_household_date_idx on public.daily_advices (household_id, date);

alter table public.household_advice_settings enable row level security;
alter table public.daily_advices enable row level security;

create policy household_advice_settings_select on public.household_advice_settings
  for select to authenticated using (household_id = (select private.my_household_id()));
create policy daily_advices_select on public.daily_advices
  for select to authenticated using (household_id = (select private.my_household_id()));

revoke all on table public.household_advice_settings, public.daily_advices from anon, authenticated;
grant select on table public.household_advice_settings, public.daily_advices to authenticated;

-- 呼び出した人の世帯とメンバー ID。属していなければ not_in_household
create function private.my_membership() returns public.household_members
language plpgsql stable security definer set search_path = ''
as $$
declare v public.household_members;
begin
  select * into v from public.household_members where user_id = auth.uid();
  if not found then raise exception using errcode = 'P0001', message = 'not_in_household'; end if;
  return v;
end $$;

-- 文字列の配列（jsonb）を text[] に。各要素の長さが p_min〜p_max でなければ invalid_payload
create function private.text_array(p_value jsonb, p_min int, p_max int, p_max_count int) returns text[]
language plpgsql immutable set search_path = ''
as $$
declare v text[];
begin
  if p_value is null or jsonb_typeof(p_value) <> 'array' or jsonb_array_length(p_value) > p_max_count then
    raise exception using errcode = 'P0001', message = 'invalid_payload';
  end if;
  if exists (select 1 from jsonb_array_elements(p_value) e
             where jsonb_typeof(e) <> 'string' or char_length(e #>> '{}') not between p_min and p_max) then
    raise exception using errcode = 'P0001', message = 'invalid_payload';
  end if;
  select coalesce(array_agg(e #>> '{}' order by o), '{}') into v from jsonb_array_elements(p_value) with ordinality t(e, o);
  return v;
end $$;

-- UUID の配列（jsonb）を uuid[] に。形が違えば invalid_payload
create function private.uuid_array(p_value jsonb, p_max_count int) returns uuid[]
language plpgsql immutable set search_path = ''
as $$
begin
  return private.text_array(p_value, 36, 36, p_max_count)::uuid[];
exception when invalid_text_representation then
  raise exception using errcode = 'P0001', message = 'invalid_payload';
end $$;

-- アドバイスの欄・source などの形を確かめる
create function private.check_daily_advice(p_advice jsonb) returns void
language plpgsql immutable set search_path = ''
as $$
begin
  if jsonb_typeof(p_advice) is distinct from 'object'
     or jsonb_typeof(p_advice -> 'sections') is distinct from 'array'
     or jsonb_array_length(p_advice -> 'sections') not between 1 and 5
     or exists (select 1 from jsonb_array_elements(p_advice -> 'sections') s
                where jsonb_typeof(s) <> 'object'
                   or jsonb_typeof(s -> 'id') is distinct from 'string'
                   or jsonb_typeof(s -> 'label') is distinct from 'string'
                   or jsonb_typeof(s -> 'text') is distinct from 'string'
                   or char_length(s ->> 'id') not between 1 and 20
                   or char_length(s ->> 'label') not between 1 and 20
                   or char_length(s ->> 'text') not between 1 and 120)
     or jsonb_typeof(p_advice -> 'basis') is distinct from 'object'
     or (p_advice ->> 'checklist_id') is null
     or (p_advice ->> 'date') is null
     or (p_advice ->> 'generated_at') is null then
    raise exception using errcode = 'P0001', message = 'invalid_payload';
  end if;
end $$;

-- 設定の行を返す形
create function private.advice_settings_json(p public.household_advice_settings) returns jsonb
language sql immutable set search_path = ''
as $$ select to_jsonb(p) - 'household_id' $$;

create function private.daily_advice_json(p public.daily_advices) returns jsonb
language sql immutable set search_path = ''
as $$ select to_jsonb(p) - 'household_id' $$;

-- 世帯の設定を丸ごと保存する（後勝ち）。updated_by は呼び出した本人、updated_at はサーバーの時刻
-- p_settings: {audience_keywords, advice_target, advice_checklist_ids, no_day_off_checklist_ids, use_ai}
create function public.save_advice_settings(p_settings jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_me public.household_members := private.my_membership();
  v_row public.household_advice_settings;
begin
  if jsonb_typeof(p_settings) is distinct from 'object'
     or (p_settings ->> 'advice_target') is null or (p_settings ->> 'advice_target') not in ('all', 'selected')
     or jsonb_typeof(p_settings -> 'use_ai') is distinct from 'boolean' then
    raise exception using errcode = 'P0001', message = 'invalid_payload';
  end if;
  insert into public.household_advice_settings as s (household_id, audience_keywords, advice_target,
      advice_checklist_ids, no_day_off_checklist_ids, use_ai, updated_by, updated_at)
    values (v_me.household_id,
      private.text_array(p_settings -> 'audience_keywords', 1, 20, 20),
      p_settings ->> 'advice_target',
      private.uuid_array(p_settings -> 'advice_checklist_ids', 50),
      private.uuid_array(p_settings -> 'no_day_off_checklist_ids', 50),
      (p_settings ->> 'use_ai')::boolean, v_me.id, now())
  on conflict (household_id) do update set
    audience_keywords = excluded.audience_keywords, advice_target = excluded.advice_target,
    advice_checklist_ids = excluded.advice_checklist_ids, no_day_off_checklist_ids = excluded.no_day_off_checklist_ids,
    use_ai = excluded.use_ai, updated_by = excluded.updated_by, updated_at = excluded.updated_at
  returning * into v_row;
  return private.advice_settings_json(v_row);
end $$;

-- アドバイスを保存する。すでにあれば（相手が先に保存していれば）何もせず、保存済みの行を返す。
-- 同じ世帯の 14日より古いアドバイスも消す
-- p_advice: {checklist_id, date, sections, source, fallback_reason, basis, generated_at}
create function public.save_daily_advice(p_advice jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_me public.household_members := private.my_membership();
  v_row public.daily_advices;
begin
  perform private.check_daily_advice(p_advice);
  begin
    insert into public.daily_advices (household_id, checklist_id, date, sections, source, fallback_reason,
        basis, regeneration_count, generated_at)
      values (v_me.household_id, (p_advice ->> 'checklist_id')::uuid, (p_advice ->> 'date')::date,
        p_advice -> 'sections', p_advice ->> 'source', p_advice ->> 'fallback_reason',
        p_advice -> 'basis', 0, (p_advice ->> 'generated_at')::timestamptz)
    on conflict (household_id, checklist_id, date) do nothing;
  exception
    when foreign_key_violation then raise exception using errcode = 'P0001', message = 'checklist_not_found';
    when invalid_text_representation or invalid_datetime_format or datetime_field_overflow or check_violation then
      raise exception using errcode = 'P0001', message = 'invalid_payload';
  end;
  delete from public.daily_advices
    where household_id = v_me.household_id and date < (p_advice ->> 'date')::date - 14;
  select * into v_row from public.daily_advices
    where household_id = v_me.household_id and checklist_id = (p_advice ->> 'checklist_id')::uuid
      and date = (p_advice ->> 'date')::date;
  return private.daily_advice_json(v_row);
end $$;

-- 作り直し: その行を置き換え、regeneration_count を 1 増やす（無ければ 0 で入れる）。
-- 3回に達していたら regeneration_limit（何も変えない）。置き換えた行を返す
create function public.regenerate_daily_advice(p_advice jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_me public.household_members := private.my_membership();
  v_old public.daily_advices;
  v_row public.daily_advices;
begin
  perform private.check_daily_advice(p_advice);
  begin
    select * into v_old from public.daily_advices
      where household_id = v_me.household_id and checklist_id = (p_advice ->> 'checklist_id')::uuid
        and date = (p_advice ->> 'date')::date
      for update;
    if found and v_old.regeneration_count >= 3 then
      raise exception using errcode = 'P0001', message = 'regeneration_limit';
    end if;
    insert into public.daily_advices as d (household_id, checklist_id, date, sections, source, fallback_reason,
        basis, regeneration_count, generated_at)
      values (v_me.household_id, (p_advice ->> 'checklist_id')::uuid, (p_advice ->> 'date')::date,
        p_advice -> 'sections', p_advice ->> 'source', p_advice ->> 'fallback_reason',
        p_advice -> 'basis', 0, (p_advice ->> 'generated_at')::timestamptz)
    on conflict (household_id, checklist_id, date) do update set
      sections = excluded.sections, source = excluded.source, fallback_reason = excluded.fallback_reason,
      basis = excluded.basis, generated_at = excluded.generated_at,
      regeneration_count = d.regeneration_count + 1
    returning * into v_row;
  exception
    when foreign_key_violation then raise exception using errcode = 'P0001', message = 'checklist_not_found';
    when invalid_text_representation or invalid_datetime_format or datetime_field_overflow or check_violation then
      raise exception using errcode = 'P0001', message = 'invalid_payload';
  end;
  return private.daily_advice_json(v_row);
end $$;

revoke all on function private.my_membership(), private.text_array(jsonb, int, int, int),
  private.uuid_array(jsonb, int), private.check_daily_advice(jsonb),
  private.advice_settings_json(public.household_advice_settings), private.daily_advice_json(public.daily_advices)
from public;
revoke execute on function public.save_advice_settings(jsonb), public.save_daily_advice(jsonb),
  public.regenerate_daily_advice(jsonb) from public, anon;
grant execute on function public.save_advice_settings(jsonb), public.save_daily_advice(jsonb),
  public.regenerate_daily_advice(jsonb) to authenticated;

alter publication supabase_realtime add table public.household_advice_settings, public.daily_advices;
