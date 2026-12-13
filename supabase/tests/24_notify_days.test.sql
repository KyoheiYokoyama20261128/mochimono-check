-- 20261218002500_notify_days.sql: the days each notified list sends "not ready yet" on
-- (weekdays of the day to get ready for, and holidays. design.md 5.17, Q29).
begin;
create extension if not exists pgtap with schema extensions;

create schema tests;
grant usage on schema tests to anon, authenticated;
create function tests.create_user(p_id uuid) returns uuid
language sql security definer set search_path = ''
as $$ insert into auth.users (id, email) values (p_id, p_id::text || '@example.test') returning id $$;
-- the settings plus the given extra keys (an older app sends no notify_days key)
create function tests.settings(p_extra jsonb) returns jsonb
language sql immutable
as $$
  select jsonb_build_object('audience_keywords', '[]'::jsonb, 'advice_target', 'all',
    'advice_checklist_ids', '[]'::jsonb, 'no_day_off_checklist_ids', '[]'::jsonb, 'use_ai', true) || p_extra
$$;
grant execute on all functions in schema tests to authenticated;

do $$ begin
  perform tests.create_user('a0000000-0000-4000-8000-000000000001');
end $$;
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}';
do $$ begin perform public.create_household('A1'); end $$;

select plan(17);

-- ===== schema =====
select has_column('public', 'household_advice_settings', 'notify_days', 'notify_days exists');
select col_default_is('public', 'household_advice_settings', 'notify_days', '{}'::jsonb, 'every day by default (nothing stored)');

-- ===== saving =====
select is(public.save_advice_settings(tests.settings('{}')) -> 'notify_days', '{}'::jsonb,
  'without the key, every list notifies on every day');
select is(public.save_advice_settings(tests.settings(jsonb_build_object(
    'notify_checklist_ids', jsonb_build_array('c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002'),
    'notify_days', jsonb_build_object(
      'C0000000-0000-4000-8000-000000000001', jsonb_build_object('weekdays', jsonb_build_array(5, 1, 3, 2, 4, 1), 'holidays', false),
      'c0000000-0000-4000-8000-000000000002', jsonb_build_object('weekdays', jsonb_build_array(6, 0), 'holidays', true)))))
  -> 'notify_days',
  '{"c0000000-0000-4000-8000-000000000001": {"weekdays": [1, 2, 3, 4, 5], "holidays": false},
    "c0000000-0000-4000-8000-000000000002": {"weekdays": [0, 6], "holidays": true}}'::jsonb,
  'the days are saved (the ids in lower case, the weekdays sorted without duplicates)');
select is(public.save_advice_settings(tests.settings(jsonb_build_object(
    'notify_days', jsonb_build_object('c0000000-0000-4000-8000-000000000003', jsonb_build_object('weekdays', '[]'::jsonb, 'holidays', false)))))
  -> 'notify_days',
  '{"c0000000-0000-4000-8000-000000000003": {"weekdays": [], "holidays": false}}'::jsonb,
  'a list may have no day at all (then "not ready yet" is never sent)');

-- an older app (without the key) keeps the saved days
select lives_ok($$ select public.save_advice_settings(tests.settings('{"use_ai": false}')) $$, 'an older app saves the settings');
select is((select notify_days from public.household_advice_settings),
  '{"c0000000-0000-4000-8000-000000000003": {"weekdays": [], "holidays": false}}'::jsonb,
  'the days stay when the key is left out');

-- ===== validation =====
select throws_ok($$ select public.save_advice_settings(tests.settings('{"notify_days": []}')) $$,
  'P0001', 'invalid_payload', 'days that are not an object are rejected');
select throws_ok($$ select public.save_advice_settings(tests.settings(
    '{"notify_days": {"x": {"weekdays": [1], "holidays": true}}}')) $$,
  'P0001', 'invalid_payload', 'a list id that is not a uuid is rejected');
select throws_ok($$ select public.save_advice_settings(tests.settings(
    '{"notify_days": {"c0000000-0000-4000-8000-000000000001": {"weekdays": [7], "holidays": true}}}')) $$,
  'P0001', 'invalid_payload', 'a weekday out of 0-6 is rejected');
select throws_ok($$ select public.save_advice_settings(tests.settings(
    '{"notify_days": {"c0000000-0000-4000-8000-000000000001": {"weekdays": [1.5], "holidays": true}}}')) $$,
  'P0001', 'invalid_payload', 'a weekday that is not an integer is rejected');
select throws_ok($$ select public.save_advice_settings(tests.settings(
    '{"notify_days": {"c0000000-0000-4000-8000-000000000001": {"weekdays": ["1"], "holidays": true}}}')) $$,
  'P0001', 'invalid_payload', 'a weekday that is not a number is rejected');
select throws_ok($$ select public.save_advice_settings(tests.settings(
    '{"notify_days": {"c0000000-0000-4000-8000-000000000001": {"weekdays": [1], "holidays": "yes"}}}')) $$,
  'P0001', 'invalid_payload', 'holidays that is not a boolean is rejected');
select throws_ok($$ select public.save_advice_settings(tests.settings(
    '{"notify_days": {"c0000000-0000-4000-8000-000000000001": {"weekdays": [1]}}}')) $$,
  'P0001', 'invalid_payload', 'days without holidays are rejected');
select throws_ok($$ select public.save_advice_settings(tests.settings(
    '{"notify_days": {"c0000000-0000-4000-8000-000000000001": {"weekdays": [1], "holidays": true, "x": 1}}}')) $$,
  'P0001', 'invalid_payload', 'days with an unknown key are rejected');
select throws_ok($$ select public.save_advice_settings(tests.settings(
    '{"notify_days": {"c0000000-0000-4000-8000-000000000001": {"weekdays": [0, 1, 2, 3, 4, 5, 6, 0], "holidays": true}}}')) $$,
  'P0001', 'invalid_payload', 'more than 7 weekdays are rejected');
select throws_ok(format($f$ select public.save_advice_settings(tests.settings(jsonb_build_object('notify_days', %L::jsonb))) $f$,
    (select jsonb_object_agg(format('c0000000-0000-4000-8000-%s', lpad(i::text, 12, '0')), '{"weekdays": [1], "holidays": true}'::jsonb)
     from generate_series(1, 51) i)::text),
  'P0001', 'invalid_payload', 'more than 50 lists are rejected');

select * from finish();
rollback;
