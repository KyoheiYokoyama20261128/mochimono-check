-- 通知のお休みの期間（夏休みなど。design.md 5.17・Q34・Q35）
-- notify_breaks はリスト ID → [{"from": "2027-07-21", "to": "2027-08-31"}]（持って行く日。両端を含む）。
-- 期間の無いリストは持たない（既定は空）。
--
-- 古いアプリとの互換: お休みの期間を知らない古いアプリは save_advice_settings に notify_breaks を入れない。
-- そのときは保存済みの値を残す。
-- 新しいアプリを公開する前に適用すること（適用前のサーバーでは notify_breaks は無視され、保存されない）。
alter table public.household_advice_settings
  add column notify_breaks jsonb not null default '{}'::jsonb check (jsonb_typeof(notify_breaks) = 'object');

-- お休みの期間を確かめてそろえる。形が違えば invalid_payload。
-- キーは UUID（小文字にそろえる）・50件まで、値は from / to（実在する日）だけの期間の配列（10件まで。1件は366日まで）。
-- 始まりの順・重複なしにそろえ、期間の無いリストは捨てる
create function private.notify_breaks(p_value jsonb) returns jsonb
language plpgsql immutable set search_path = ''
as $$
declare
  c_day constant text := '^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$';
  v_out jsonb := '{}'::jsonb;
  v_key text;
  v_value jsonb;
  v_break jsonb;
  v_from date;
  v_to date;
begin
  if jsonb_typeof(p_value) is distinct from 'object' then
    raise exception using errcode = 'P0001', message = 'invalid_payload';
  end if;
  if (select count(*) from jsonb_object_keys(p_value)) > 50 then
    raise exception using errcode = 'P0001', message = 'invalid_payload';
  end if;
  for v_key, v_value in select key, value from jsonb_each(p_value) loop
    if v_key !~ '^[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}$'
       or jsonb_typeof(v_value) is distinct from 'array' then
      raise exception using errcode = 'P0001', message = 'invalid_payload';
    end if;
    if jsonb_array_length(v_value) > 10 then
      raise exception using errcode = 'P0001', message = 'invalid_payload';
    end if;
    for v_break in select e from jsonb_array_elements(v_value) e loop
      if jsonb_typeof(v_break) is distinct from 'object' then
        raise exception using errcode = 'P0001', message = 'invalid_payload';
      end if;
      if (select count(*) from jsonb_object_keys(v_break)) <> 2
         or jsonb_typeof(v_break -> 'from') is distinct from 'string'
         or jsonb_typeof(v_break -> 'to') is distinct from 'string'
         or (v_break ->> 'from') !~ c_day or (v_break ->> 'to') !~ c_day then
        raise exception using errcode = 'P0001', message = 'invalid_payload';
      end if;
      begin
        v_from := make_date(substr(v_break ->> 'from', 1, 4)::int, substr(v_break ->> 'from', 6, 2)::int, substr(v_break ->> 'from', 9, 2)::int);
        v_to := make_date(substr(v_break ->> 'to', 1, 4)::int, substr(v_break ->> 'to', 6, 2)::int, substr(v_break ->> 'to', 9, 2)::int);
      exception when datetime_field_overflow then
        -- 2/30 など、実在しない日
        raise exception using errcode = 'P0001', message = 'invalid_payload';
      end;
      if v_to < v_from or v_to - v_from > 365 then
        raise exception using errcode = 'P0001', message = 'invalid_payload';
      end if;
    end loop;
    if jsonb_array_length(v_value) > 0 then
      v_out := v_out || jsonb_build_object(lower(v_key), (
        select jsonb_agg(b order by b ->> 'from', b ->> 'to')
        from (select distinct e as b from jsonb_array_elements(v_value) e) t));
    end if;
  end loop;
  return v_out;
end $$;
revoke all on function private.notify_breaks(jsonb) from public;

-- 世帯の設定を丸ごと保存する（後勝ち）。20261227002600 の版に notify_breaks を足しただけ。
-- 渡されなかったキー（use_ai などの必須のもの以外）は保存済みの値を残す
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
  v_notify_days jsonb;
  v_notify_breaks jsonb;
  v_timetable uuid[];
  v_fold uuid[];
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
  if p_settings ? 'notify_days' then
    v_notify_days := private.notify_days(p_settings -> 'notify_days');
  end if;
  if p_settings ? 'notify_breaks' then
    v_notify_breaks := private.notify_breaks(p_settings -> 'notify_breaks');
  end if;
  -- UUID の配列・50件まで（違えば invalid_payload）。重複は最初の位置にまとめる
  if p_settings ? 'timetable_checklist_ids' then
    v_timetable := array(
      select u from unnest(private.uuid_array(p_settings -> 'timetable_checklist_ids', 50)) with ordinality t(u, o)
      group by u order by min(o));
  end if;
  if p_settings ? 'fold_unused_checklist_ids' then
    v_fold := array(
      select u from unnest(private.uuid_array(p_settings -> 'fold_unused_checklist_ids', 50)) with ordinality t(u, o)
      group by u order by min(o));
  end if;
  insert into public.household_advice_settings as s (household_id, audience_keywords, advice_target,
      advice_checklist_ids, no_day_off_checklist_ids, keyword_exclusions, source_exclusions, use_ai,
      show_parade, show_sky, year_end_day_off, upcoming_source_ids, birthdays, kids_mode,
      notify_checklist_ids, notify_not_ready, notify_not_ready_at, notify_upcoming, notify_partner_ready, notify_days,
      notify_breaks,
      timetable_checklist_ids, fold_unused_checklist_ids,
      updated_by, updated_at)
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
      coalesce(v_notify_upcoming, true), coalesce(v_notify_partner, true), coalesce(v_notify_days, '{}'::jsonb),
      coalesce(v_notify_breaks, '{}'::jsonb),
      coalesce(v_timetable, '{}'), coalesce(v_fold, '{}'),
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
    notify_days = coalesce(v_notify_days, s.notify_days),
    notify_breaks = coalesce(v_notify_breaks, s.notify_breaks),
    timetable_checklist_ids = coalesce(v_timetable, s.timetable_checklist_ids),
    fold_unused_checklist_ids = coalesce(v_fold, s.fold_unused_checklist_ids),
    updated_by = excluded.updated_by, updated_at = excluded.updated_at
  returning * into v_row;
  return private.advice_settings_json(v_row);
end $$;

revoke execute on function public.save_advice_settings(jsonb) from public, anon;
grant execute on function public.save_advice_settings(jsonb) to authenticated;
