-- 20261227002700_notify_breaks.sql: the breaks (summer vacation etc.) in which a notified list does not send
-- "not ready yet" (design.md 5.17, Q34, Q35).
begin;
create extension if not exists pgtap with schema extensions;

create schema tests;
grant usage on schema tests to anon, authenticated;
create function tests.create_user(p_id uuid) returns uuid
language sql security definer set search_path = ''
as $$ insert into auth.users (id, email) values (p_id, p_id::text || '@example.test') returning id $$;
-- the settings plus the given extra keys (an older app sends no notify_breaks key)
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

select plan(22);

-- ===== schema =====
select has_column('public', 'household_advice_settings', 'notify_breaks', 'notify_breaks exists');
select col_default_is('public', 'household_advice_settings', 'notify_breaks', '{}'::jsonb, 'no breaks by default');
select ok(not has_function_privilege('anon', 'public.save_advice_settings(jsonb)', 'execute'), 'anon still cannot save the settings');

-- ===== saving =====
select is(public.save_advice_settings(tests.settings('{}')) -> 'notify_breaks', '{}'::jsonb, 'without the key, no list has a break');
select is(public.save_advice_settings(tests.settings('{"notify_breaks": {
      "C0000000-0000-4000-8000-000000000001": [
        {"from": "2027-12-25", "to": "2028-01-07"}, {"from": "2027-07-21", "to": "2027-08-31"}, {"to": "2027-08-31", "from": "2027-07-21"}],
      "c0000000-0000-4000-8000-000000000002": []}}')) -> 'notify_breaks',
  '{"c0000000-0000-4000-8000-000000000001": [
      {"from": "2027-07-21", "to": "2027-08-31"}, {"from": "2027-12-25", "to": "2028-01-07"}]}'::jsonb,
  'the breaks are saved (ids in lower case, sorted without duplicates, lists without a break dropped)');
select is(public.save_advice_settings(tests.settings('{"notify_breaks": {
      "c0000000-0000-4000-8000-000000000001": [{"from": "2028-01-01", "to": "2028-12-31"}, {"from": "2027-08-01", "to": "2027-08-01"}]}}')) -> 'notify_breaks',
  '{"c0000000-0000-4000-8000-000000000001": [{"from": "2027-08-01", "to": "2027-08-01"}, {"from": "2028-01-01", "to": "2028-12-31"}]}'::jsonb,
  'a break may be one day, or 366 days');

-- an older app (without the key) keeps the saved breaks
select lives_ok($$ select public.save_advice_settings(tests.settings('{"use_ai": false}')) $$, 'an older app saves the settings');
select is((select jsonb_array_length(notify_breaks -> 'c0000000-0000-4000-8000-000000000001') from public.household_advice_settings), 2,
  'the breaks stay when the key is left out');

-- ===== validation =====
select throws_ok($$ select public.save_advice_settings(tests.settings(
    '{"notify_breaks": []}')) $$,
  'P0001', 'invalid_payload', 'breaks that are not an object are rejected');
select throws_ok($$ select public.save_advice_settings(tests.settings(
    '{"notify_breaks": {"x": []}}')) $$,
  'P0001', 'invalid_payload', 'a list id that is not a uuid is rejected');
select throws_ok($$ select public.save_advice_settings(tests.settings(
    '{"notify_breaks": {"c0000000-0000-4000-8000-000000000001": {"from": "2027-07-21", "to": "2027-08-31"}}}')) $$,
  'P0001', 'invalid_payload', 'breaks of a list that are not an array are rejected');
select throws_ok($$ select public.save_advice_settings(tests.settings(
    '{"notify_breaks": {"c0000000-0000-4000-8000-000000000001": ["2027-07-21"]}}')) $$,
  'P0001', 'invalid_payload', 'a break that is not an object is rejected');
select throws_ok($$ select public.save_advice_settings(tests.settings(
    '{"notify_breaks": {"c0000000-0000-4000-8000-000000000001": [{"from": "2027-07-21"}]}}')) $$,
  'P0001', 'invalid_payload', 'a break without an end is rejected');
select throws_ok($$ select public.save_advice_settings(tests.settings(
    '{"notify_breaks": {"c0000000-0000-4000-8000-000000000001": [{"from": "2027-07-21", "to": "2027-08-31", "x": 1}]}}')) $$,
  'P0001', 'invalid_payload', 'a break with an unknown key is rejected');
select throws_ok($$ select public.save_advice_settings(tests.settings(
    '{"notify_breaks": {"c0000000-0000-4000-8000-000000000001": [{"from": 20270721, "to": "2027-08-31"}]}}')) $$,
  'P0001', 'invalid_payload', 'a day that is not a string is rejected');
select throws_ok($$ select public.save_advice_settings(tests.settings(
    '{"notify_breaks": {"c0000000-0000-4000-8000-000000000001": [{"from": "2027/07/21", "to": "2027-08-31"}]}}')) $$,
  'P0001', 'invalid_payload', 'a day in another form is rejected');
select throws_ok($$ select public.save_advice_settings(tests.settings(
    '{"notify_breaks": {"c0000000-0000-4000-8000-000000000001": [{"from": "2027-02-28", "to": "2027-02-30"}]}}')) $$,
  'P0001', 'invalid_payload', 'a day that does not exist is rejected');
select throws_ok($$ select public.save_advice_settings(tests.settings(
    '{"notify_breaks": {"c0000000-0000-4000-8000-000000000001": [{"from": "0000-01-01", "to": "2027-02-28"}]}}')) $$,
  'P0001', 'invalid_payload', 'the year 0 is rejected');
select throws_ok($$ select public.save_advice_settings(tests.settings(
    '{"notify_breaks": {"c0000000-0000-4000-8000-000000000001": [{"from": "2027-08-31", "to": "2027-07-21"}]}}')) $$,
  'P0001', 'invalid_payload', 'an end before the start is rejected');
select throws_ok($$ select public.save_advice_settings(tests.settings(
    '{"notify_breaks": {"c0000000-0000-4000-8000-000000000001": [{"from": "2027-01-01", "to": "2028-01-02"}]}}')) $$,
  'P0001', 'invalid_payload', 'a break longer than 366 days is rejected');
select throws_ok(format($f$ select public.save_advice_settings(tests.settings(jsonb_build_object('notify_breaks', %L::jsonb))) $f$,
    (select jsonb_build_object('c0000000-0000-4000-8000-000000000001', jsonb_agg(jsonb_build_object(
        'from', ('2027-01-01'::date + i)::text, 'to', ('2027-01-01'::date + i)::text))) from generate_series(1, 11) i)::text),
  'P0001', 'invalid_payload', 'more than 10 breaks for a list are rejected');
select throws_ok(format($f$ select public.save_advice_settings(tests.settings(jsonb_build_object('notify_breaks', %L::jsonb))) $f$,
    (select jsonb_object_agg(format('c0000000-0000-4000-8000-%s', lpad(i::text, 12, '0')), '[]'::jsonb) from generate_series(1, 51) i)::text),
  'P0001', 'invalid_payload', 'more than 50 lists are rejected');

select * from finish();
rollback;
