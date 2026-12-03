-- 20261204001100_advice_show_parade_sky.sql: whether to show the train parade / the sky is shared by the household (Q-A37)
begin;
create extension if not exists pgtap with schema extensions;

create schema tests;
grant usage on schema tests to anon, authenticated;
create function tests.create_user(p_id uuid) returns uuid
language sql security definer set search_path = ''
as $$ insert into auth.users (id, email) values (p_id, p_id::text || '@example.test') returning id $$;
-- the settings with the given flags (null: leave the key out, as an older app would)
create function tests.settings(p_parade jsonb, p_sky jsonb) returns jsonb
language sql immutable
as $$
  select jsonb_strip_nulls(jsonb_build_object('audience_keywords', jsonb_build_array('さくら'), 'advice_target', 'all',
    'advice_checklist_ids', '[]'::jsonb, 'no_day_off_checklist_ids', '[]'::jsonb, 'use_ai', true,
    'show_parade', p_parade, 'show_sky', p_sky))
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

select plan(10);

-- ===== defaults and saving =====
select is(public.save_advice_settings(tests.settings(null, null)) -> 'show_parade', 'true'::jsonb,
  'without the keys, the parade is shown');
select is((select show_sky from public.household_advice_settings), true, 'without the keys, the sky is shown');
select is(public.save_advice_settings(tests.settings('false', 'false')) -> 'show_parade', 'false'::jsonb,
  'the parade can be hidden');
select is((select show_sky from public.household_advice_settings), false, 'the sky can be hidden');

-- an older app (without the keys) keeps the saved flags
select lives_ok($$ select public.save_advice_settings(tests.settings(null, null)) $$, 'an older app saves the settings');
select is((select show_parade or show_sky from public.household_advice_settings), false,
  'the flags are kept when the keys are left out');

-- ===== validation =====
select throws_ok($$ select public.save_advice_settings(tests.settings('"yes"', null)) $$,
  'P0001', 'invalid_payload', 'a non-boolean show_parade is rejected');
select throws_ok($$ select public.save_advice_settings(tests.settings(null, '1')) $$,
  'P0001', 'invalid_payload', 'a non-boolean show_sky is rejected');

-- ===== RLS still separates the households =====
set local request.jwt.claims = '{"sub":"b0000000-0000-4000-8000-000000000001","role":"authenticated"}';
select is((select count(*) from public.household_advice_settings), 0::bigint, 'B cannot read the settings of A');
select throws_ok($$ update public.household_advice_settings set show_parade = true $$, '42501', null,
  'the table cannot be written directly');

select * from finish();
rollback;
