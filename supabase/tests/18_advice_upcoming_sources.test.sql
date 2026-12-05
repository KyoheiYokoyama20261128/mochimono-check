-- 20261211001800_advice_upcoming_sources.sql: the sources shown in "the next week" on the sheet are shared by the
-- household (Q-A41). The default is none; an older app (without the key) keeps the saved list.
begin;
create extension if not exists pgtap with schema extensions;

create schema tests;
grant usage on schema tests to anon, authenticated;
create function tests.create_user(p_id uuid) returns uuid
language sql security definer set search_path = ''
as $$ insert into auth.users (id, email) values (p_id, p_id::text || '@example.test') returning id $$;
-- the settings with the given list (null: leave the key out, as an older app would)
create function tests.settings(p_upcoming jsonb) returns jsonb
language sql immutable
as $$
  select jsonb_strip_nulls(jsonb_build_object('audience_keywords', jsonb_build_array('さくら'), 'advice_target', 'all',
    'advice_checklist_ids', '[]'::jsonb, 'no_day_off_checklist_ids', '[]'::jsonb, 'use_ai', true,
    'show_parade', true, 'show_sky', true, 'year_end_day_off', true, 'upcoming_source_ids', p_upcoming))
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

select plan(15);

-- ===== schema =====
select has_column('public', 'household_advice_settings', 'upcoming_source_ids', 'upcoming_source_ids exists');
select col_type_is('public', 'household_advice_settings', 'upcoming_source_ids', 'uuid[]', 'upcoming_source_ids is uuid[]');
select col_not_null('public', 'household_advice_settings', 'upcoming_source_ids', 'upcoming_source_ids is not null');
select ok(exists (select 1 from pg_constraint where conrelid = 'public.household_advice_settings'::regclass
                  and conname = 'household_advice_settings_upcoming_source_ids_max' and contype = 'c'),
  'household_advice_settings has the check constraint for at most 100 sources');
select ok((select prosecdef from pg_proc where oid = 'public.save_advice_settings(jsonb)'::regprocedure)
          and not has_function_privilege('anon', 'public.save_advice_settings(jsonb)', 'execute')
          and has_function_privilege('authenticated', 'public.save_advice_settings(jsonb)', 'execute'),
  'save_advice_settings is still SECURITY DEFINER; anon cannot execute, authenticated can');

-- ===== defaults and saving =====
select is(public.save_advice_settings(tests.settings(null)) -> 'upcoming_source_ids', '[]'::jsonb,
  'without the key, no source is shown (the default)');
select is(public.save_advice_settings(tests.settings(
    '["5a000000-0000-4000-8000-000000000001", "5a000000-0000-4000-8000-000000000002", "5a000000-0000-4000-8000-000000000001"]'
  )) -> 'upcoming_source_ids',
  '["5a000000-0000-4000-8000-000000000001", "5a000000-0000-4000-8000-000000000002"]'::jsonb,
  'the sources are saved and returned; duplicates are merged at the first place');
select is((select upcoming_source_ids from public.household_advice_settings),
  '{5a000000-0000-4000-8000-000000000001,5a000000-0000-4000-8000-000000000002}'::uuid[], 'the list is stored');

-- an older app (without the key) keeps the saved list
select lives_ok($$ select public.save_advice_settings(tests.settings(null)) $$, 'an older app saves the settings');
select is(cardinality((select upcoming_source_ids from public.household_advice_settings)), 2,
  'the list is kept when the key is left out');

select is(public.save_advice_settings(tests.settings('[]')) -> 'upcoming_source_ids', '[]'::jsonb,
  'an empty list turns every source off');

-- ===== validation =====
select throws_ok($$ select public.save_advice_settings(tests.settings('["src-1"]')) $$,
  'P0001', 'invalid_payload', 'a non-UUID source id is rejected');
select throws_ok($$ select public.save_advice_settings(tests.settings('"5a000000-0000-4000-8000-000000000001"')) $$,
  'P0001', 'invalid_payload', 'a non-array upcoming_source_ids is rejected');
select throws_ok($$ select public.save_advice_settings(tests.settings(
    (select jsonb_agg(format('5a000000-0000-4000-8000-%s', lpad(n::text, 12, '0'))) from generate_series(1, 101) n))) $$,
  'P0001', 'invalid_payload', 'more than 100 sources are rejected');

-- ===== RLS still separates the households =====
set local request.jwt.claims = '{"sub":"b0000000-0000-4000-8000-000000000001","role":"authenticated"}';
select is((select count(*) from public.household_advice_settings), 0::bigint, 'B cannot read the settings of A');

select * from finish();
rollback;
