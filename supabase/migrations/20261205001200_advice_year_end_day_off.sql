-- 年末年始（12/29〜1/3）もお休みの日とみなすかを世帯で共有する（design-advice.md 2.6・Q-A39）
-- year_end_day_off: 「土日祝日はお休み」がオンのリストで、年末年始（情報なし）も飛ばすか（既定は飛ばす）
alter table public.household_advice_settings
  add column year_end_day_off boolean not null default true;

-- 世帯の設定を丸ごと保存する（後勝ち）。20261204001100 の版に year_end_day_off を足す。
-- 渡されなかったキー（keyword_exclusions / source_exclusions / show_parade / show_sky / year_end_day_off）は保存済みの値を残す
-- （列を足す前の版のアプリが保存しても、ほかの設定が消えたり戻ったりしないように）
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
  insert into public.household_advice_settings as s (household_id, audience_keywords, advice_target,
      advice_checklist_ids, no_day_off_checklist_ids, keyword_exclusions, source_exclusions, use_ai,
      show_parade, show_sky, year_end_day_off, updated_by, updated_at)
    values (v_me.household_id,
      private.text_array(p_settings -> 'audience_keywords', 1, 20, 20),
      p_settings ->> 'advice_target',
      private.uuid_array(p_settings -> 'advice_checklist_ids', 50),
      private.uuid_array(p_settings -> 'no_day_off_checklist_ids', 50),
      coalesce(v_keyword, '[]'::jsonb), coalesce(v_source, '[]'::jsonb),
      (p_settings ->> 'use_ai')::boolean,
      coalesce(v_parade, true), coalesce(v_sky, true), coalesce(v_year_end, true),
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
    updated_by = excluded.updated_by, updated_at = excluded.updated_at
  returning * into v_row;
  return private.advice_settings_json(v_row);
end $$;

revoke execute on function public.save_advice_settings(jsonb) from public, anon;
grant execute on function public.save_advice_settings(jsonb) to authenticated;
