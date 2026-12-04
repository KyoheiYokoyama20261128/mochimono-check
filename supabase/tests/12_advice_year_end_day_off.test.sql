-- 20261205001200_advice_year_end_day_off.sql: whether the year-end holidays are days off is shared by the household (Q-A39)
begin;
create extension if not exists pgtap with schema extensions;

create schema tests;
grant usage on schema tests to anon, authenticated;
create function tests.create_user(p_id uuid) returns uuid
language sql security definer set search_path = ''
as $$ insert into auth.users (id, email) values (p_id, p_id::text || '@example.test') returning id $$;
-- the settings with the given flag (null: leave the key out, as an older app would)
create function tests.settings(p_year_end jsonb) returns jsonb
language sql immutable
as $$
  select jsonb_strip_nulls(jsonb_build_object('audience_keywords', jsonb_build_array('さくら'), 'advice_target', 'all',
    'advice_checklist_ids', '[]'::jsonb, 'no_day_off_checklist_ids', '[]'::jsonb, 'use_ai', true,
    'show_parade', true, 'show_sky', true, 'year_end_day_off', p_year_end))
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

select plan(7);

-- ===== defaults and saving =====
select is(public.save_advice_settings(tests.settings(null)) -> 'year_end_day_off', 'true'::jsonb,
  'without the key, the year-end holidays are days off');
select is(public.save_advice_settings(tests.settings('false')) -> 'year_end_day_off', 'false'::jsonb,
  'the year-end holidays can be normal days');
select is((select year_end_day_off from public.household_advice_settings), false, 'the flag is saved');

-- an older app (without the key) keeps the saved flag
select lives_ok($$ select public.save_advice_settings(tests.settings(null)) $$, 'an older app saves the settings');
select is((select year_end_day_off from public.household_advice_settings), false, 'the flag is kept when the key is left out');

-- ===== validation =====
select throws_ok($$ select public.save_advice_settings(tests.settings('"yes"')) $$,
  'P0001', 'invalid_payload', 'a non-boolean year_end_day_off is rejected');

-- ===== RLS still separates the households =====
set local request.jwt.claims = '{"sub":"b0000000-0000-4000-8000-000000000001","role":"authenticated"}';
select is((select count(*) from public.household_advice_settings), 0::bigint, 'B cannot read the settings of A');

select * from finish();
rollback;
