-- 20261203001000_advice_list_exclusions.sql: per-keyword / per-source "lists not to use" in the advice settings (Q-A29)
begin;
create extension if not exists pgtap with schema extensions;

create schema tests;
grant usage on schema tests to anon, authenticated;
create function tests.create_user(p_id uuid) returns uuid
language sql security definer set search_path = ''
as $$ insert into auth.users (id, email) values (p_id, p_id::text || '@example.test') returning id $$;
-- the settings with the given exclusions (null: leave the key out, as an older app would)
create function tests.settings(p_keyword jsonb, p_source jsonb) returns jsonb
language sql immutable
as $$
  select jsonb_strip_nulls(jsonb_build_object('audience_keywords', jsonb_build_array('さくら', '幼児'), 'advice_target', 'all',
    'advice_checklist_ids', '[]'::jsonb, 'no_day_off_checklist_ids', '[]'::jsonb, 'use_ai', true,
    'keyword_exclusions', p_keyword, 'source_exclusions', p_source))
$$;

do $$ begin
  perform tests.create_user('a0000000-0000-4000-8000-000000000001');
  perform tests.create_user('b0000000-0000-4000-8000-000000000001');
end $$;
set local role authenticated;
set local request.jwt.claims = '{"sub":"b0000000-0000-4000-8000-000000000001","role":"authenticated"}';
do $$ begin perform public.create_household('B'); end $$;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}';
do $$ begin perform public.create_household('A'); end $$;

select plan(12);

-- ===== defaults and saving =====
select is(public.save_advice_settings(tests.settings(null, null)) -> 'keyword_exclusions', '[]'::jsonb,
  'without the keys, the exclusions start empty');
select is(public.save_advice_settings(tests.settings(
    '[{"word":"さくら","checklist_ids":["c0000000-0000-4000-8000-000000000001"],"extra":1}]',
    '[{"source_id":"50000000-0000-4000-8000-000000000001","checklist_ids":["c0000000-0000-4000-8000-000000000001"]}]'))
    -> 'keyword_exclusions',
  '[{"word":"さくら","checklist_ids":["c0000000-0000-4000-8000-000000000001"]}]'::jsonb,
  'the keyword exclusions are saved without extra keys');
select is((select source_exclusions from public.household_advice_settings),
  '[{"source_id":"50000000-0000-4000-8000-000000000001","checklist_ids":["c0000000-0000-4000-8000-000000000001"]}]'::jsonb,
  'the source exclusions are saved');

-- an older app (without the keys) keeps the saved exclusions
select lives_ok($$ select public.save_advice_settings(tests.settings(null, null)) $$, 'an older app saves the settings');
select is((select jsonb_array_length(keyword_exclusions) + jsonb_array_length(source_exclusions) from public.household_advice_settings),
  2, 'the exclusions are kept when the keys are left out');
select lives_ok($$ select public.save_advice_settings(tests.settings('[]', '[]')) $$, 'empty arrays clear the exclusions');
select is((select keyword_exclusions || source_exclusions from public.household_advice_settings), '[]'::jsonb,
  'the exclusions are cleared');

-- ===== validation =====
select throws_ok($$ select public.save_advice_settings(tests.settings('[{"word":"","checklist_ids":[]}]', '[]')) $$,
  'P0001', 'invalid_payload', 'an empty word is rejected');
select throws_ok($$ select public.save_advice_settings(tests.settings('[]', '[{"source_id":"x","checklist_ids":[]}]')) $$,
  'P0001', 'invalid_payload', 'a non-uuid source id is rejected');
select throws_ok($$ select public.save_advice_settings(tests.settings('[{"word":"さくら","checklist_ids":["x"]}]', '[]')) $$,
  'P0001', 'invalid_payload', 'a non-uuid checklist id is rejected');
select throws_ok($$ select public.save_advice_settings(tests.settings('{}', '[]')) $$,
  'P0001', 'invalid_payload', 'a non-array is rejected');

-- ===== RLS still separates the households =====
set local request.jwt.claims = '{"sub":"b0000000-0000-4000-8000-000000000001","role":"authenticated"}';
select is((select count(*) from public.household_advice_settings), 0::bigint, 'B cannot read the settings of A');

select * from finish();
rollback;
