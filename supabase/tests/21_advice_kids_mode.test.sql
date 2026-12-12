-- 20261214002100_advice_kids_mode.sql: whether the household uses kids mode is shared (design.md 5.14, Q25).
-- The default is off; an older app (without the key) keeps the saved value.
begin;
create extension if not exists pgtap with schema extensions;

create schema tests;
grant usage on schema tests to anon, authenticated;
create function tests.create_user(p_id uuid) returns uuid
language sql security definer set search_path = ''
as $$ insert into auth.users (id, email) values (p_id, p_id::text || '@example.test') returning id $$;
-- the settings with the given kids_mode (null: leave the key out, as an older app would)
create function tests.settings(p_kids jsonb) returns jsonb
language sql immutable
as $$
  select jsonb_strip_nulls(jsonb_build_object('audience_keywords', jsonb_build_array('さくら'), 'advice_target', 'all',
    'advice_checklist_ids', '[]'::jsonb, 'no_day_off_checklist_ids', '[]'::jsonb, 'use_ai', true,
    'show_parade', true, 'show_sky', true, 'year_end_day_off', true, 'upcoming_source_ids', '[]'::jsonb,
    'birthdays', '[]'::jsonb, 'kids_mode', p_kids))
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

-- ===== schema =====
select has_column('public', 'household_advice_settings', 'kids_mode', 'kids_mode exists');
select col_type_is('public', 'household_advice_settings', 'kids_mode', 'boolean', 'kids_mode is boolean');
select col_not_null('public', 'household_advice_settings', 'kids_mode', 'kids_mode is not null');
select col_default_is('public', 'household_advice_settings', 'kids_mode', 'false', 'kids_mode defaults to false');
select ok((select prosecdef from pg_proc where oid = 'public.save_advice_settings(jsonb)'::regprocedure)
          and not has_function_privilege('anon', 'public.save_advice_settings(jsonb)', 'execute')
          and has_function_privilege('authenticated', 'public.save_advice_settings(jsonb)', 'execute'),
  'save_advice_settings is still SECURITY DEFINER and anon cannot execute it');

-- ===== defaults and saving =====
select is(public.save_advice_settings(tests.settings(null)) -> 'kids_mode', 'false'::jsonb,
  'without the key, kids mode is off (the default)');
select is(public.save_advice_settings(tests.settings('true')) -> 'kids_mode', 'true'::jsonb, 'kids mode is turned on');

-- an older app (without the key) keeps the saved value
select lives_ok($$ select public.save_advice_settings(tests.settings(null)) $$, 'an older app saves the settings');
select is((select kids_mode from public.household_advice_settings), true, 'kids mode stays on when the key is left out');

select is(public.save_advice_settings(tests.settings('false')) -> 'kids_mode', 'false'::jsonb, 'kids mode is turned off');

-- ===== validation =====
select throws_ok($$ select public.save_advice_settings(tests.settings('"true"')) $$,
  'P0001', 'invalid_payload', 'a kids_mode that is not a boolean is rejected');

-- ===== RLS still separates the households =====
set local request.jwt.claims = '{"sub":"b0000000-0000-4000-8000-000000000001","role":"authenticated"}';
select is((select count(*) from public.household_advice_settings), 0::bigint, 'B cannot read the settings of A');

select * from finish();
rollback;
