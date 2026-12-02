-- 20261201000800_advice.sql: household_advice_settings / daily_advices, RLS and the write RPCs (design-advice.md 2.6)
begin;
create extension if not exists pgtap with schema extensions;

create schema tests;
grant usage on schema tests to anon, authenticated;
create function tests.create_user(p_id uuid) returns uuid
language sql security definer set search_path = ''
as $$ insert into auth.users (id, email) values (p_id, p_id::text || '@example.test') returning id $$;
create function tests.list_json(p_id uuid, p_name text) returns jsonb
language sql immutable
as $$
  select jsonb_build_object('id', p_id, 'name', p_name, 'last_reset_at', null, 'last_reset_by', null,
    'created_at', '2026-12-01T00:00:00Z', 'updated_at', '2026-12-01T00:00:00Z')
$$;
create function tests.advice_json(p_checklist uuid, p_date text, p_text text) returns jsonb
language sql immutable
as $$
  select jsonb_build_object('checklist_id', p_checklist, 'date', p_date,
    'sections', jsonb_build_array(jsonb_build_object('id', 'note', 'label', 'ひとこと', 'text', p_text)),
    'source', 'rule', 'fallback_reason', null,
    'basis', jsonb_build_object('listName', '保育園', 'isDayOff', false, 'entries', '[]'::jsonb),
    'generated_at', '2026-12-01T12:00:00Z')
$$;

-- a1, a2: household A, b1: household B
do $$ begin
  perform tests.create_user('a0000000-0000-4000-8000-000000000001');
  perform tests.create_user('a0000000-0000-4000-8000-000000000002');
  perform tests.create_user('b0000000-0000-4000-8000-000000000001');
end $$;
set local role authenticated;
set local request.jwt.claims = '{"sub":"b0000000-0000-4000-8000-000000000001","role":"authenticated"}';
do $$ begin
  perform public.create_household('B');
  perform public.save_checklist('upsert', tests.list_json('cb000000-0000-4000-8000-000000000001', 'Bのリスト'), '[]', '{}');
  perform public.save_advice_settings('{"audience_keywords":["Bの語"],"advice_target":"all","advice_checklist_ids":[],"no_day_off_checklist_ids":[],"use_ai":true}');
  perform public.save_daily_advice(tests.advice_json('cb000000-0000-4000-8000-000000000001', '2026-12-02', 'Bのアドバイス'));
end $$;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}';
do $$ begin
  perform public.create_household('ママ');
  perform public.save_checklist('upsert', tests.list_json('ca000000-0000-4000-8000-000000000001', '保育園'), '[]', '{}');
end $$;
reset role;
-- a2 joins household A directly (the invite flow is tested elsewhere)
insert into public.household_members (household_id, user_id, display_name)
  select household_id, 'a0000000-0000-4000-8000-000000000002', 'パパ' from public.household_members
  where user_id = 'a0000000-0000-4000-8000-000000000001';

select plan(29);

-- ===== schema =====
select ok((select relrowsecurity from pg_class where oid = 'public.household_advice_settings'::regclass),
  'household_advice_settings has RLS');
select ok((select relrowsecurity from pg_class where oid = 'public.daily_advices'::regclass), 'daily_advices has RLS');
select ok(not has_table_privilege('authenticated', 'public.daily_advices', 'insert')
          and not has_table_privilege('authenticated', 'public.daily_advices', 'update')
          and not has_table_privilege('authenticated', 'public.daily_advices', 'delete')
          and not has_table_privilege('authenticated', 'public.household_advice_settings', 'insert'),
  'no direct writes to the advice tables');
select ok(not has_function_privilege('anon', 'public.save_daily_advice(jsonb)', 'execute')
          and has_function_privilege('authenticated', 'public.save_daily_advice(jsonb)', 'execute'),
  'save_daily_advice: anon cannot execute, authenticated can');

set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}';

-- ===== RLS =====
select is((select count(*) from public.household_advice_settings), 0::bigint, 'A cannot read the settings of B');
select is((select count(*) from public.daily_advices), 0::bigint, 'A cannot read the advices of B');
select throws_ok($$ insert into public.daily_advices (household_id, checklist_id, date, sections, source, basis, generated_at)
  select household_id, 'ca000000-0000-4000-8000-000000000001', '2026-12-02',
    '[{"id":"note","label":"x","text":"y"}]', 'rule', '{}', now() from public.household_members limit 1 $$,
  '42501', null, 'A cannot insert into daily_advices directly');

-- ===== save_advice_settings =====
select is(public.save_advice_settings('{"audience_keywords":["さくら","全体"],"advice_target":"selected","advice_checklist_ids":["ca000000-0000-4000-8000-000000000001"],"no_day_off_checklist_ids":[],"use_ai":false}') ->> 'advice_target',
  'selected', 'A saves the settings');
select is((select audience_keywords from public.household_advice_settings), array['さくら', '全体'],
  'the keywords are saved in order');
select is((select updated_by from public.household_advice_settings),
  (select id from public.household_members where user_id = 'a0000000-0000-4000-8000-000000000001'),
  'updated_by is the caller');
select throws_ok($$ select public.save_advice_settings('{"audience_keywords":[""],"advice_target":"all","advice_checklist_ids":[],"no_day_off_checklist_ids":[],"use_ai":true}') $$,
  'P0001', 'invalid_payload', 'an empty keyword is rejected');
select throws_ok($$ select public.save_advice_settings('{"audience_keywords":[],"advice_target":"none","advice_checklist_ids":[],"no_day_off_checklist_ids":[],"use_ai":true}') $$,
  'P0001', 'invalid_payload', 'an unknown advice_target is rejected');
select throws_ok($$ select public.save_advice_settings('{"audience_keywords":[],"advice_target":"all","advice_checklist_ids":["x"],"no_day_off_checklist_ids":[],"use_ai":true}') $$,
  'P0001', 'invalid_payload', 'a non-uuid checklist id is rejected');

-- the partner (a2) sees and overwrites the same settings (last write wins)
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000002","role":"authenticated"}';
select is((select use_ai from public.household_advice_settings), false, 'the partner reads the same settings');
select lives_ok($$ select public.save_advice_settings('{"audience_keywords":[],"advice_target":"all","advice_checklist_ids":[],"no_day_off_checklist_ids":["ca000000-0000-4000-8000-000000000001"],"use_ai":true}') $$,
  'the partner overwrites the settings');
select is((select count(*) from public.household_advice_settings), 1::bigint, 'still one settings row per household');

-- ===== save_daily_advice =====
select is(public.save_daily_advice(tests.advice_json('ca000000-0000-4000-8000-000000000001', '2026-12-02', '一回目')) #>> '{sections,0,text}',
  '一回目', 'save_daily_advice saves and returns the row');
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}';
select is(public.save_daily_advice(tests.advice_json('ca000000-0000-4000-8000-000000000001', '2026-12-02', '二回目')) #>> '{sections,0,text}',
  '一回目', 'the second save returns the first row (first one wins)');
select is((select count(*) from public.daily_advices), 1::bigint, 'one advice per list and date');
select throws_ok($$ select public.save_daily_advice(tests.advice_json('cb000000-0000-4000-8000-000000000001', '2026-12-02', 'x')) $$,
  'P0001', 'checklist_not_found', 'A cannot save an advice for the list of B');
select throws_ok($$ select public.save_daily_advice(tests.advice_json('ca000000-0000-4000-8000-000000000001', '2026-12-03', repeat('あ', 121))) $$,
  'P0001', 'invalid_payload', 'a too long section is rejected');
select throws_ok($$ select public.save_daily_advice(tests.advice_json('ca000000-0000-4000-8000-000000000001', '2026-12-03', 'x') - 'sections') $$,
  'P0001', 'invalid_payload', 'an advice without sections is rejected');

-- old advices (more than 14 days before) are removed
select lives_ok($$ select public.save_daily_advice(tests.advice_json('ca000000-0000-4000-8000-000000000001', '2026-12-18', 'later')) $$,
  'saves an advice 16 days later');
select is((select array_agg(date::text order by date) from public.daily_advices), array['2026-12-18'],
  'advices older than 14 days are removed');

-- ===== regenerate_daily_advice =====
select is((public.regenerate_daily_advice(tests.advice_json('ca000000-0000-4000-8000-000000000001', '2026-12-18', 'r1')) ->> 'regeneration_count')::int,
  1, 'regenerate replaces the row and counts up');
select lives_ok($$
  select public.regenerate_daily_advice(tests.advice_json('ca000000-0000-4000-8000-000000000001', '2026-12-18', 'r2'));
  select public.regenerate_daily_advice(tests.advice_json('ca000000-0000-4000-8000-000000000001', '2026-12-18', 'r3'));
$$, 'regenerates up to three times');
select throws_ok($$ select public.regenerate_daily_advice(tests.advice_json('ca000000-0000-4000-8000-000000000001', '2026-12-18', 'r4')) $$,
  'P0001', 'regeneration_limit', 'the fourth regeneration is rejected');
select is((select sections #>> '{0,text}' from public.daily_advices where date = '2026-12-18'), 'r3',
  'the rejected regeneration changes nothing');

-- ===== the advice goes with its list =====
reset role;
delete from public.checklists where id = 'ca000000-0000-4000-8000-000000000001';
select is((select count(*) from public.daily_advices where checklist_id = 'ca000000-0000-4000-8000-000000000001'),
  0::bigint, 'deleting a list deletes its advices');

select * from finish();
rollback;
