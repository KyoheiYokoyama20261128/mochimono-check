-- 20261213001900_advice_birthdays.sql: the birthdays (name, month, day) are shared by the household (Q-A46).
-- The default is none; an older app (without the key) keeps the saved list.
begin;
create extension if not exists pgtap with schema extensions;

create schema tests;
grant usage on schema tests to anon, authenticated;
create function tests.create_user(p_id uuid) returns uuid
language sql security definer set search_path = ''
as $$ insert into auth.users (id, email) values (p_id, p_id::text || '@example.test') returning id $$;
-- the settings with the given birthdays (null: leave the key out, as an older app would)
create function tests.settings(p_birthdays jsonb) returns jsonb
language sql immutable
as $$
  select jsonb_strip_nulls(jsonb_build_object('audience_keywords', jsonb_build_array('さくら'), 'advice_target', 'all',
    'advice_checklist_ids', '[]'::jsonb, 'no_day_off_checklist_ids', '[]'::jsonb, 'use_ai', true,
    'show_parade', true, 'show_sky', true, 'year_end_day_off', true, 'upcoming_source_ids', '[]'::jsonb,
    'birthdays', p_birthdays))
$$;
create function tests.one(p_name jsonb, p_month jsonb, p_day jsonb) returns jsonb
language sql immutable
as $$ select jsonb_build_array(jsonb_build_object('name', p_name, 'month', p_month, 'day', p_day)) $$;

do $$ begin
  perform tests.create_user('a0000000-0000-4000-8000-000000000001');
  perform tests.create_user('b0000000-0000-4000-8000-000000000001');
end $$;
set local role authenticated;
set local request.jwt.claims = '{"sub":"b0000000-0000-4000-8000-000000000001","role":"authenticated"}';
do $$ begin perform public.create_household('B'); end $$;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}';
do $$ begin perform public.create_household('A'); end $$;

select plan(21);

-- ===== schema =====
select has_column('public', 'household_advice_settings', 'birthdays', 'birthdays exists');
select col_type_is('public', 'household_advice_settings', 'birthdays', 'jsonb', 'birthdays is jsonb');
select col_not_null('public', 'household_advice_settings', 'birthdays', 'birthdays is not null');
select ok(exists (select 1 from pg_constraint where conrelid = 'public.household_advice_settings'::regclass
                  and conname = 'household_advice_settings_birthdays_array' and contype = 'c'),
  'household_advice_settings has the check constraint for an array of at most 10');
select ok((select prosecdef from pg_proc where oid = 'public.save_advice_settings(jsonb)'::regprocedure)
          and not has_function_privilege('anon', 'public.save_advice_settings(jsonb)', 'execute')
          and has_function_privilege('authenticated', 'public.save_advice_settings(jsonb)', 'execute')
          and not has_function_privilege('authenticated', 'private.birthdays(jsonb)', 'execute'),
  'save_advice_settings is still SECURITY DEFINER; anon cannot execute it, and nobody can call private.birthdays directly');

-- ===== defaults and saving =====
select is(public.save_advice_settings(tests.settings(null)) -> 'birthdays', '[]'::jsonb,
  'without the key, there are no birthdays (the default)');
select is(public.save_advice_settings(tests.settings(
    '[{"name": " さくらちゃん ", "month": 6, "day": 15}, {"name": "たろうくん", "month": 2, "day": 29}]'
  )) -> 'birthdays',
  '[{"name": "さくらちゃん", "month": 6, "day": 15}, {"name": "たろうくん", "month": 2, "day": 29}]'::jsonb,
  'the birthdays are saved and returned in order; the name is trimmed and 2/29 is allowed');
select is(jsonb_array_length((select birthdays from public.household_advice_settings)), 2, 'the list is stored');

-- an older app (without the key) keeps the saved list
select lives_ok($$ select public.save_advice_settings(tests.settings(null)) $$, 'an older app saves the settings');
select is(jsonb_array_length((select birthdays from public.household_advice_settings)), 2,
  'the list is kept when the key is left out');

select is(public.save_advice_settings(tests.settings('[]')) -> 'birthdays', '[]'::jsonb, 'an empty list removes every birthday');

-- ===== validation =====
select throws_ok($$ select public.save_advice_settings(tests.settings('{}')) $$,
  'P0001', 'invalid_payload', 'a non-array birthdays is rejected');
select throws_ok($$ select public.save_advice_settings(tests.settings(tests.one('"  "', '6', '15'))) $$,
  'P0001', 'invalid_payload', 'a blank name is rejected');
select throws_ok($$ select public.save_advice_settings(tests.settings(tests.one(to_jsonb(repeat('あ', 21)), '6', '15'))) $$,
  'P0001', 'invalid_payload', 'a name longer than 20 characters is rejected');
select throws_ok($$ select public.save_advice_settings(tests.settings(tests.one('"a"', '4', '31'))) $$,
  'P0001', 'invalid_payload', 'a day that does not exist (4/31) is rejected');
select throws_ok($$ select public.save_advice_settings(tests.settings(tests.one('"a"', '13', '1'))) $$,
  'P0001', 'invalid_payload', 'month 13 is rejected');
select throws_ok($$ select public.save_advice_settings(tests.settings(tests.one('"a"', '"6"', '1'))) $$,
  'P0001', 'invalid_payload', 'a month that is not a number is rejected');
select throws_ok($$ select public.save_advice_settings(tests.settings('["さくら"]')) $$,
  'P0001', 'invalid_payload', 'an entry that is not an object is rejected');
select throws_ok($$ select public.save_advice_settings(tests.settings(tests.one('"a"', '2', '30'))) $$,
  'P0001', 'invalid_payload', '2/30 is rejected');
select throws_ok($$ select public.save_advice_settings(tests.settings(
    (select jsonb_agg(jsonb_build_object('name', 'c' || n, 'month', 1, 'day', 1)) from generate_series(1, 11) n))) $$,
  'P0001', 'invalid_payload', 'more than 10 birthdays are rejected');

-- ===== RLS still separates the households =====
set local request.jwt.claims = '{"sub":"b0000000-0000-4000-8000-000000000001","role":"authenticated"}';
select is((select count(*) from public.household_advice_settings), 0::bigint, 'B cannot read the settings of A');

select * from finish();
rollback;
