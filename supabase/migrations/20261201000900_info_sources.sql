-- 登録情報: 資料（info_sources）とその項目（info_entries）。世帯で共有する（design-advice.md 2.6）
-- 読み込みは RLS の下で select、書き込みは RPC だけ（テーブルへの直接の insert / update / delete の権限は与えない）

create table public.info_sources (
  id uuid primary key,
  household_id uuid not null references public.households (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 40),
  method text not null check (method in ('pdf', 'image', 'text', 'manual')),
  file_name text check (file_name is null or char_length(file_name) between 1 and 200),
  period_from text not null check (period_from ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  period_to text not null check (period_to ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  created_by uuid,
  updated_by uuid,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  unique (household_id, id),
  check (period_from <= period_to),
  foreign key (household_id, created_by)
    references public.household_members (household_id, id) on delete set null (created_by),
  foreign key (household_id, updated_by)
    references public.household_members (household_id, id) on delete set null (updated_by)
);
create index info_sources_household_period_idx on public.info_sources (household_id, period_to);

create table public.info_entries (
  id uuid primary key,
  household_id uuid not null,
  source_id uuid not null,
  position integer not null check (position >= 0),
  date date,
  month text check (month is null or month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  heading text not null default '' check (char_length(heading) <= 30),
  targets text[] not null default '{}' check (cardinality(targets) <= 10),
  content text not null check (char_length(content) between 1 and 300),
  created_at timestamptz not null,
  updated_at timestamptz not null,
  check (date is null or month is null),
  unique (source_id, position),
  foreign key (household_id, source_id)
    references public.info_sources (household_id, id) on delete cascade
);
create index info_entries_household_date_idx on public.info_entries (household_id, date);
create index info_entries_source_idx on public.info_entries (source_id);

alter table public.info_sources enable row level security;
alter table public.info_entries enable row level security;

create policy info_sources_select on public.info_sources
  for select to authenticated using (household_id = (select private.my_household_id()));
create policy info_entries_select on public.info_entries
  for select to authenticated using (household_id = (select private.my_household_id()));

revoke all on table public.info_sources, public.info_entries from anon, authenticated;
grant select on table public.info_sources, public.info_entries to authenticated;

-- 資料1件を保存する（同じ id があれば項目ごと置き換える）。1トランザクションで、途中で失敗したら何も変えない。
-- created_by は置き換え前の資料があればその値、無ければ呼び出した本人。updated_by は本人。
-- 項目の position はサーバーで渡された順に振り直す。同じ世帯の、期間の終わりが 13か月より前の資料も消す
-- p_source: {id, title, method, file_name, period_from, period_to, created_at, updated_at}
-- p_entries: [{id, date, month, heading, targets, content, created_at, updated_at}, ...]
create function public.save_info_source(p_source jsonb, p_entries jsonb) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_me public.household_members := private.my_membership();
  v_id uuid;
  v_old public.info_sources;
  v_count int;
begin
  if jsonb_typeof(p_source) is distinct from 'object' or jsonb_typeof(p_entries) is distinct from 'array' then
    raise exception using errcode = 'P0001', message = 'invalid_payload';
  end if;
  if jsonb_array_length(p_entries) > 400 then
    raise exception using errcode = 'P0001', message = 'too_many_rows';
  end if;
  if exists (select 1 from jsonb_array_elements(p_entries) e
             where jsonb_typeof(e) <> 'object'
                or jsonb_typeof(e -> 'content') is distinct from 'string'
                or jsonb_typeof(e -> 'heading') is distinct from 'string'
                or jsonb_typeof(e -> 'date') not in ('string', 'null')
                or jsonb_typeof(e -> 'month') not in ('string', 'null')) then
    raise exception using errcode = 'P0001', message = 'invalid_payload';
  end if;
  begin
    v_id := (p_source ->> 'id')::uuid;
    if v_id is null then raise exception using errcode = 'P0001', message = 'invalid_payload'; end if;
    -- 他の世帯の資料の id は使えない
    if exists (select 1 from public.info_sources where id = v_id and household_id <> v_me.household_id) then
      raise exception using errcode = 'P0001', message = 'invalid_payload';
    end if;
    select * into v_old from public.info_sources
      where id = v_id and household_id = v_me.household_id for update;
    delete from public.info_sources where id = v_id and household_id = v_me.household_id;
    insert into public.info_sources (id, household_id, title, method, file_name, period_from, period_to,
        created_by, updated_by, created_at, updated_at)
      values (v_id, v_me.household_id, p_source ->> 'title', p_source ->> 'method', p_source ->> 'file_name',
        p_source ->> 'period_from', p_source ->> 'period_to',
        case when v_old.id is null then v_me.id else v_old.created_by end, v_me.id,
        coalesce(v_old.created_at, (p_source ->> 'created_at')::timestamptz),
        (p_source ->> 'updated_at')::timestamptz);
    insert into public.info_entries (id, household_id, source_id, position, date, month, heading, targets, content,
        created_at, updated_at)
      select (e ->> 'id')::uuid, v_me.household_id, v_id, (o - 1)::int, (e ->> 'date')::date, e ->> 'month',
        e ->> 'heading', private.text_array(coalesce(e -> 'targets', '[]'::jsonb), 1, 30, 10), e ->> 'content',
        (e ->> 'created_at')::timestamptz, (e ->> 'updated_at')::timestamptz
      from jsonb_array_elements(p_entries) with ordinality t(e, o);
  exception
    when unique_violation or not_null_violation or check_violation or invalid_text_representation
      or invalid_datetime_format or datetime_field_overflow then
      raise exception using errcode = 'P0001', message = 'invalid_payload';
  end;
  -- 項目の日付・月は資料の対象期間に入ること
  select count(*) into v_count from public.info_entries e
    join public.info_sources s on s.id = e.source_id
    where e.source_id = v_id
      and coalesce(to_char(e.date, 'YYYY-MM'), e.month) is not null
      and coalesce(to_char(e.date, 'YYYY-MM'), e.month) not between s.period_from and s.period_to;
  if v_count > 0 then
    raise exception using errcode = 'P0001', message = 'invalid_payload';
  end if;
  delete from public.info_sources
    where household_id = v_me.household_id
      and period_to < to_char((now() at time zone 'Asia/Tokyo') - interval '13 months', 'YYYY-MM');
end $$;

-- 自分の世帯の資料なら消す（項目は cascade）。無くても・他の世帯の資料でもエラーにしない（何も消さない）
create function public.delete_info_source(p_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare v_me public.household_members := private.my_membership();
begin
  delete from public.info_sources where id = p_id and household_id = v_me.household_id;
end $$;

revoke execute on function public.save_info_source(jsonb, jsonb), public.delete_info_source(uuid) from public, anon;
grant execute on function public.save_info_source(jsonb, jsonb), public.delete_info_source(uuid) to authenticated;

-- 項目は必ず資料と同じ RPC で書く（資料の updated_at も進む）ので、資料の行の通知だけで足りる
alter publication supabase_realtime add table public.info_sources;
