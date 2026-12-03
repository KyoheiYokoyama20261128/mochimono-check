-- 自分向けの語ごと・資料ごとに「使わないリスト」を持つ（design-advice.md 1.1・2.6、Q-A29）
-- keyword_exclusions: [{"word": "さくら", "checklist_ids": [uuid, ...]}]
-- source_exclusions:  [{"source_id": uuid, "checklist_ids": [uuid, ...]}]
alter table public.household_advice_settings
  add column keyword_exclusions jsonb not null default '[]'
    check (jsonb_typeof(keyword_exclusions) = 'array' and pg_column_size(keyword_exclusions) <= 32768),
  add column source_exclusions jsonb not null default '[]'
    check (jsonb_typeof(source_exclusions) = 'array' and pg_column_size(source_exclusions) <= 32768);

-- 「使わないリスト」の配列を確かめて、そのまま返す。形が違えば invalid_payload
-- p_key: 'word'（1〜20文字）か 'source_id'（UUID）、p_max_rows: 行の上限
create function private.list_exclusions(p_value jsonb, p_key text, p_max_rows int) returns jsonb
language plpgsql immutable set search_path = ''
as $$
declare
  v_row jsonb;
begin
  if p_value is null or jsonb_typeof(p_value) <> 'array' or jsonb_array_length(p_value) > p_max_rows then
    raise exception using errcode = 'P0001', message = 'invalid_payload';
  end if;
  for v_row in select e from jsonb_array_elements(p_value) e loop
    if jsonb_typeof(v_row) <> 'object' or jsonb_typeof(v_row -> p_key) is distinct from 'string' then
      raise exception using errcode = 'P0001', message = 'invalid_payload';
    end if;
    if p_key = 'word' then
      if char_length(v_row ->> 'word') not between 1 and 20 then
        raise exception using errcode = 'P0001', message = 'invalid_payload';
      end if;
    else
      perform private.uuid_array(jsonb_build_array(v_row -> p_key), 1);
    end if;
    perform private.uuid_array(v_row -> 'checklist_ids', 50);
  end loop;
  -- 決めたキーだけを残す（余計なキーは保存しない）
  return coalesce(
    (select jsonb_agg(jsonb_build_object(p_key, e -> p_key, 'checklist_ids', e -> 'checklist_ids') order by o)
       from jsonb_array_elements(p_value) with ordinality t(e, o)),
    '[]'::jsonb);
end $$;

-- 世帯の設定を丸ごと保存する（後勝ち）。keyword_exclusions / source_exclusions が渡されなければ保存済みの値を残す
-- （列を足す前の版のアプリが保存しても、リストごとの設定が消えないように）
create or replace function public.save_advice_settings(p_settings jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_me public.household_members := private.my_membership();
  v_row public.household_advice_settings;
  v_keyword jsonb;
  v_source jsonb;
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
  insert into public.household_advice_settings as s (household_id, audience_keywords, advice_target,
      advice_checklist_ids, no_day_off_checklist_ids, keyword_exclusions, source_exclusions, use_ai, updated_by, updated_at)
    values (v_me.household_id,
      private.text_array(p_settings -> 'audience_keywords', 1, 20, 20),
      p_settings ->> 'advice_target',
      private.uuid_array(p_settings -> 'advice_checklist_ids', 50),
      private.uuid_array(p_settings -> 'no_day_off_checklist_ids', 50),
      coalesce(v_keyword, '[]'::jsonb), coalesce(v_source, '[]'::jsonb),
      (p_settings ->> 'use_ai')::boolean, v_me.id, now())
  on conflict (household_id) do update set
    audience_keywords = excluded.audience_keywords, advice_target = excluded.advice_target,
    advice_checklist_ids = excluded.advice_checklist_ids, no_day_off_checklist_ids = excluded.no_day_off_checklist_ids,
    keyword_exclusions = coalesce(v_keyword, s.keyword_exclusions),
    source_exclusions = coalesce(v_source, s.source_exclusions),
    use_ai = excluded.use_ai, updated_by = excluded.updated_by, updated_at = excluded.updated_at
  returning * into v_row;
  return private.advice_settings_json(v_row);
end $$;

revoke execute on function public.save_advice_settings(jsonb) from public, anon;
grant execute on function public.save_advice_settings(jsonb) to authenticated;
