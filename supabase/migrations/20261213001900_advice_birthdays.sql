-- 誕生日を世帯で共有する（design-advice.md 2.6・5.3b、Q-A46）。適用済みのマイグレーションは書き換えず、ここで足す。
-- birthdays: [{name, month, day}]（名前は前後の空白を除いて1〜20文字、月日は実在する日。2/29 は可。10件まで。年は持たない）
--
-- 古いアプリとの互換: この列を知らない古いアプリ（相手の iPhone のキャッシュなど）は save_advice_settings に
-- birthdays キーを入れない。そのときは保存済みの値を残す（ほかの設定を変えても消えないように）。
-- このファイルを適用する前のサーバーでは、新しいアプリが送るキーは無視される（誕生日を登録しても保存されない）ので、
-- 誕生日に対応したアプリを公開する前に適用すること。
alter table public.household_advice_settings
  add column birthdays jsonb not null default '[]';
alter table public.household_advice_settings
  add constraint household_advice_settings_birthdays_array
  check (jsonb_typeof(birthdays) = 'array' and jsonb_array_length(birthdays) <= 10);

-- 誕生日の一覧を検証してそろえる（名前の前後の空白を除く）。違えば invalid_payload
create function private.birthdays(p jsonb) returns jsonb
language plpgsql immutable set search_path = ''
as $$
declare
  v_item jsonb;
  v_name text;
  v_month int;
  v_day int;
  v_out jsonb := '[]'::jsonb;
begin
  if jsonb_typeof(p) is distinct from 'array' or jsonb_array_length(p) > 10 then
    raise exception using errcode = 'P0001', message = 'invalid_payload';
  end if;
  for v_item in select value from jsonb_array_elements(p) loop
    if jsonb_typeof(v_item) is distinct from 'object'
       or jsonb_typeof(v_item -> 'name') is distinct from 'string'
       or jsonb_typeof(v_item -> 'month') is distinct from 'number'
       or jsonb_typeof(v_item -> 'day') is distinct from 'number' then
      raise exception using errcode = 'P0001', message = 'invalid_payload';
    end if;
    v_name := btrim(v_item ->> 'name');
    if char_length(v_name) not between 1 and 20
       or (v_item ->> 'month') !~ '^\d{1,2}$' or (v_item ->> 'day') !~ '^\d{1,2}$' then
      raise exception using errcode = 'P0001', message = 'invalid_payload';
    end if;
    v_month := (v_item ->> 'month')::int;
    v_day := (v_item ->> 'day')::int;
    -- 実在する月日か（うるう年の 2000 年で確かめるので 2/29 は通る）
    if v_month not between 1 and 12 or v_day < 1
       or v_day > extract(day from (make_date(2000, v_month, 1) + interval '1 month - 1 day')) then
      raise exception using errcode = 'P0001', message = 'invalid_payload';
    end if;
    v_out := v_out || jsonb_build_array(jsonb_build_object('name', v_name, 'month', v_month, 'day', v_day));
  end loop;
  return v_out;
end $$;

revoke all on function private.birthdays(jsonb) from public;

-- 世帯の設定を丸ごと保存する（後勝ち）。20261211001800 の版に birthdays を足しただけ。
-- 渡されなかったキー（keyword_exclusions / source_exclusions / show_parade / show_sky / year_end_day_off /
-- upcoming_source_ids / birthdays）は保存済みの値を残す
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
  insert into public.household_advice_settings as s (household_id, audience_keywords, advice_target,
      advice_checklist_ids, no_day_off_checklist_ids, keyword_exclusions, source_exclusions, use_ai,
      show_parade, show_sky, year_end_day_off, upcoming_source_ids, birthdays, updated_by, updated_at)
    values (v_me.household_id,
      private.text_array(p_settings -> 'audience_keywords', 1, 20, 20),
      p_settings ->> 'advice_target',
      private.uuid_array(p_settings -> 'advice_checklist_ids', 50),
      private.uuid_array(p_settings -> 'no_day_off_checklist_ids', 50),
      coalesce(v_keyword, '[]'::jsonb), coalesce(v_source, '[]'::jsonb),
      (p_settings ->> 'use_ai')::boolean,
      coalesce(v_parade, true), coalesce(v_sky, true), coalesce(v_year_end, true),
      coalesce(v_upcoming, '{}'), coalesce(v_birthdays, '[]'::jsonb),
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
    updated_by = excluded.updated_by, updated_at = excluded.updated_at
  returning * into v_row;
  return private.advice_settings_json(v_row);
end $$;

revoke execute on function public.save_advice_settings(jsonb) from public, anon;
grant execute on function public.save_advice_settings(jsonb) to authenticated;
