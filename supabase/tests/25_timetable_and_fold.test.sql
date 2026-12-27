-- 20261227002600_timetable_and_fold.sql: lists that use the timetable / fold the items not used that day
-- are shared by the household (design.md 5.18, Q33). Both are off by default; an older app keeps the saved values.
begin;
create extension if not exists pgtap with schema extensions;

create schema tests;
grant usage on schema tests to anon, authenticated;
create function tests.create_user(p_id uuid) returns uuid
language sql security definer set search_path = ''
as $$ insert into auth.users (id, email) values (p_id, p_id::text || '@example.test') returning id $$;
-- the settings with the given lists (null: leave the key out, as an older app would)
create function tests.settings(p_timetable jsonb, p_fold jsonb) returns jsonb
language sql immutable
as $$
  select jsonb_strip_nulls(jsonb_build_object('audience_keywords', '[]'::jsonb, 'advice_target', 'all',
    'advice_checklist_ids', '[]'::jsonb, 'no_day_off_checklist_ids', '[]'::jsonb, 'use_ai', true, 'kids_mode', true,
    'timetable_checklist_ids', p_timetable, 'fold_unused_checklist_ids', p_fold))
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

select plan(18);

-- ===== schema =====
select col_type_is('public', 'household_advice_settings', 'timetable_checklist_ids', 'uuid[]', 'timetable_checklist_ids is uuid[]');
select col_not_null('public', 'household_advice_settings', 'timetable_checklist_ids', 'timetable_checklist_ids is not null');
select col_type_is('public', 'household_advice_settings', 'fold_unused_checklist_ids', 'uuid[]', 'fold_unused_checklist_ids is uuid[]');
select col_not_null('public', 'household_advice_settings', 'fold_unused_checklist_ids', 'fold_unused_checklist_ids is not null');
select ok((select prosecdef from pg_proc where oid = 'public.save_advice_settings(jsonb)'::regprocedure)
          and not has_function_privilege('anon', 'public.save_advice_settings(jsonb)', 'execute')
          and has_function_privilege('authenticated', 'public.save_advice_settings(jsonb)', 'execute'),
  'save_advice_settings is still SECURITY DEFINER and anon cannot execute it');

-- ===== defaults and saving =====
select is(public.save_advice_settings(tests.settings(null, null)) -> 'timetable_checklist_ids', '[]'::jsonb,
  'without the key, no list uses the timetable (the default)');
select is((select fold_unused_checklist_ids from public.household_advice_settings), '{}'::uuid[],
  'without the key, no list folds the unused items (the default)');
select is(public.save_advice_settings(tests.settings(
    '["10000000-0000-4000-8000-000000000001","10000000-0000-4000-8000-000000000001"]',
    '["10000000-0000-4000-8000-000000000002"]')) -> 'timetable_checklist_ids',
  '["10000000-0000-4000-8000-000000000001"]'::jsonb, 'the timetable lists are saved without duplicates');
select is((select fold_unused_checklist_ids from public.household_advice_settings),
  array['10000000-0000-4000-8000-000000000002']::uuid[], 'the folding lists are saved separately');

-- an older app (without the keys) keeps the saved values
select lives_ok($$ select public.save_advice_settings(tests.settings(null, null)) $$, 'an older app saves the settings');
select is((select timetable_checklist_ids from public.household_advice_settings),
  array['10000000-0000-4000-8000-000000000001']::uuid[], 'the timetable lists stay when the key is left out');
select is((select fold_unused_checklist_ids from public.household_advice_settings),
  array['10000000-0000-4000-8000-000000000002']::uuid[], 'the folding lists stay when the key is left out');
select is((select kids_mode from public.household_advice_settings), true, 'the other settings are saved as before');

select is(public.save_advice_settings(tests.settings('[]', '[]')) -> 'fold_unused_checklist_ids', '[]'::jsonb, 'both are turned off');

-- ===== validation =====
select throws_ok($$ select public.save_advice_settings(tests.settings('["x"]', null)) $$,
  'P0001', 'invalid_payload', 'a list id that is not a UUID is rejected');
select throws_ok($$ select public.save_advice_settings(tests.settings(null, '"x"')) $$,
  'P0001', 'invalid_payload', 'a value that is not an array is rejected');
select throws_ok($$ select public.save_advice_settings(tests.settings(null,
    (select jsonb_agg(gen_random_uuid()) from generate_series(1, 51)))) $$,
  'P0001', 'invalid_payload', 'more than 50 lists are rejected');

-- ===== RLS still separates the households =====
set local request.jwt.claims = '{"sub":"b0000000-0000-4000-8000-000000000001","role":"authenticated"}';
select is((select count(*) from public.household_advice_settings), 0::bigint, 'B cannot read the settings of A');

select * from finish();
rollback;
