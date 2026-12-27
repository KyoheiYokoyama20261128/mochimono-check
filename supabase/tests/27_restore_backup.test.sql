-- 20261227002800_restore_backup.sql: restores lists, info sources, settings and stamps in one transaction (design.md 5.21, Q38).
begin;
create extension if not exists pgtap with schema extensions;

create schema tests;
grant usage on schema tests to anon, authenticated;
create function tests.create_user(p_id uuid) returns uuid
language sql security definer set search_path = ''
as $$ insert into auth.users (id, email) values (p_id, p_id::text || '@example.test') returning id $$;

create function tests.list(p_id uuid, p_name text) returns jsonb language sql as $$
  select jsonb_build_object('id', p_id, 'name', p_name, 'last_reset_at', null, 'last_reset_by', null, 'sort_order', 1000,
    'created_at', '2026-12-01T00:00:00Z', 'updated_at', '2026-12-01T00:00:00Z', 'items', '[]'::jsonb) $$;
create function tests.source(p_id uuid, p_entry uuid, p_title text, p_by uuid) returns jsonb language sql as $$
  select jsonb_build_object(
    'source', jsonb_build_object('id', p_id, 'title', p_title, 'method', 'manual', 'file_name', null,
      'period_from', to_char(now(), 'YYYY-MM'), 'period_to', to_char(now(), 'YYYY-MM'), 'created_by', p_by, 'updated_by', p_by,
      'created_at', '2026-12-01T00:00:00Z', 'updated_at', '2026-12-02T00:00:00Z'),
    'entries', jsonb_build_array(jsonb_build_object('id', p_entry, 'date', null, 'month', null, 'heading', '', 'targets', '[]'::jsonb,
      'content', p_title || ' entry', 'created_at', '2026-12-01T00:00:00Z', 'updated_at', '2026-12-01T00:00:00Z'))) $$;
create function tests.stamp(p_day text) returns jsonb language sql as $$
  select jsonb_build_object('day', p_day, 'stamped_at', '2026-01-10T11:00:00.000Z') $$;
create function tests.setting(p_use_ai boolean) returns jsonb language sql as $$
  select jsonb_build_object('audience_keywords', '["さくら"]'::jsonb, 'advice_target', 'all', 'advice_checklist_ids', '[]'::jsonb,
    'no_day_off_checklist_ids', '[]'::jsonb, 'use_ai', p_use_ai, 'kids_mode', true) $$;
grant execute on all functions in schema tests to authenticated;

do $$ begin
  perform tests.create_user('a0000000-0000-4000-8000-000000000001');
  perform tests.create_user('b0000000-0000-4000-8000-000000000001');
  perform tests.create_user('c0000000-0000-4000-8000-000000000001');
end $$;
set local role authenticated;
set local request.jwt.claims = '{"sub":"b0000000-0000-4000-8000-000000000001","role":"authenticated"}';
do $$ begin
  perform public.create_household('B');
  perform public.restore_backup(jsonb_build_object(
    'checklists', jsonb_build_array(tests.list('b1000000-0000-4000-8000-000000000001', 'B list')),
    'info_sources', jsonb_build_array(tests.source('b2000000-0000-4000-8000-000000000001', 'b3000000-0000-4000-8000-000000000001', 'B info', null))));
end $$;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}';
do $$ begin perform public.create_household('A'); end $$;

select plan(33);

select ok((select prosecdef from pg_proc where oid = 'public.restore_backup(jsonb)'::regprocedure)
          and not has_function_privilege('anon', 'public.restore_backup(jsonb)', 'execute')
          and has_function_privilege('authenticated', 'public.restore_backup(jsonb)', 'execute'),
  'restore_backup is SECURITY DEFINER; anon cannot execute it');

-- ===== restoring everything replaces lists, info and settings, and adds stamps =====
do $$ begin
  perform public.restore_backup(jsonb_build_object('checklists', jsonb_build_array(tests.list('a1000000-0000-4000-8000-000000000009', 'old list')),
    'info_sources', jsonb_build_array(tests.source('a2000000-0000-4000-8000-000000000009', 'a3000000-0000-4000-8000-000000000009', 'old info', null))));
  perform public.add_stamp(current_date);
end $$;
create temporary table before_stamp as select stamped_at from public.household_stamps where day = current_date;

select lives_ok($$ select public.restore_backup(jsonb_build_object(
    'checklists', jsonb_build_array(tests.list('a1000000-0000-4000-8000-000000000001', 'list 1'), tests.list('a1000000-0000-4000-8000-000000000002', 'list 2')),
    'info_sources', jsonb_build_array(
      tests.source('a2000000-0000-4000-8000-000000000001', 'a3000000-0000-4000-8000-000000000001', 'info 1', (select id from public.household_members)),
      tests.source('a2000000-0000-4000-8000-000000000002', 'a3000000-0000-4000-8000-000000000002', 'info 2', 'd0000000-0000-4000-8000-000000000001')),
    'settings', tests.setting(false),
    'stamps', jsonb_build_array(tests.stamp('2026-01-10'), tests.stamp('2026-01-11'), tests.stamp(current_date::text)))) $$,
  'a full backup is restored');
select results_eq($$ select name::text from public.checklists order by name $$, array['list 1', 'list 2'], 'lists are replaced');
select results_eq($$ select title::text from public.info_sources order by title $$, array['info 1', 'info 2'], 'info sources are replaced');
select results_eq($$ select content::text from public.info_entries order by content $$, array['info 1 entry', 'info 2 entry'], 'entries are replaced');
select is((select created_by from public.info_sources where title = 'info 1'), (select id from public.household_members), 'created_by of a member is kept');
select is((select updated_by from public.info_sources where title = 'info 1'), (select id from public.household_members), 'updated_by of a member is kept');
select ok((select created_by is null and updated_by is null from public.info_sources where title = 'info 2'), 'an unknown member becomes null');
select is((select created_at from public.info_sources where title = 'info 1'), '2026-12-01T00:00:00Z'::timestamptz, 'created_at is kept');
select ok((select not use_ai and kids_mode and audience_keywords = array['さくら'] from public.household_advice_settings), 'settings are restored');
select is((select count(*) from public.household_stamps), 3::bigint, 'old stamps are added');
select is((select stamped_at from public.household_stamps where day = '2026-01-10'), '2026-01-10T11:00:00Z'::timestamptz, 'stamped_at is kept');
select is((select stamped_at from public.household_stamps where day = current_date), (select stamped_at from before_stamp), 'an existing stamp is not changed');

-- the same backup can be restored again (the ids belong to this household)
select lives_ok($$ select public.restore_backup(jsonb_build_object(
    'checklists', jsonb_build_array(tests.list('a1000000-0000-4000-8000-000000000001', 'list 1')),
    'info_sources', jsonb_build_array(
      tests.source('a2000000-0000-4000-8000-000000000001', 'a3000000-0000-4000-8000-000000000001', 'info 1', null)),
    'stamps', '[]'::jsonb)) $$, 'the same ids can be restored again');
select is((select count(*) from public.household_stamps), 3::bigint, 'stamps are never removed');

-- ===== a backup with lists only (made by an older app) changes nothing else =====
select lives_ok($$ select public.restore_backup(jsonb_build_object('checklists',
    jsonb_build_array(tests.list('a1000000-0000-4000-8000-000000000003', 'list 3')))) $$, 'a backup with lists only is restored');
select results_eq($$ select name::text from public.checklists $$, array['list 3'], 'lists are replaced');
select ok((select count(*) = 1 from public.info_sources) and (select kids_mode from public.household_advice_settings)
          and (select count(*) = 3 from public.household_stamps), 'info, settings and stamps are untouched');

-- ===== any failure leaves everything as it was =====
select throws_ok($$ select public.restore_backup(jsonb_build_object('checklists', '[]'::jsonb, 'info_sources', '[]'::jsonb,
    'settings', tests.setting(true), 'stamps', jsonb_build_array(tests.stamp('2026-02-30')))) $$,
  'P0001', 'invalid_payload', 'a day that does not exist is rejected');
select throws_ok($$ select public.restore_backup(jsonb_build_object('checklists', '[]'::jsonb,
    'stamps', jsonb_build_array(tests.stamp((current_date + 8)::text)))) $$,
  'P0001', 'invalid_payload', 'a stamp in the far future is rejected');
select throws_ok($$ select public.restore_backup(jsonb_build_object('checklists', '[]'::jsonb, 'info_sources', '[]'::jsonb,
    'settings', tests.setting(true) - 'advice_target')) $$,
  'P0001', 'invalid_payload', 'broken settings are rejected');
select throws_ok($$ select public.restore_backup(jsonb_build_object('checklists', '[]'::jsonb, 'info_sources', jsonb_build_array(
    tests.source('b2000000-0000-4000-8000-000000000001', 'a3000000-0000-4000-8000-000000000005', 'x', null)))) $$,
  '23505', 'info_of_another_household', 'a source id of another household is a conflict');
select throws_ok($$ select public.restore_backup(jsonb_build_object('checklists', '[]'::jsonb, 'info_sources', jsonb_build_array(
    tests.source('a2000000-0000-4000-8000-000000000005', 'b3000000-0000-4000-8000-000000000001', 'x', null)))) $$,
  '23505', 'info_of_another_household', 'an entry id of another household is a conflict');
select throws_ok($$ select public.restore_backup(jsonb_build_object('checklists', '[]'::jsonb,
    'info_sources', '[{"source": {"id": "x"}, "entries": []}]'::jsonb)) $$, 'P0001', 'invalid_payload', 'a broken id is rejected');
select throws_ok($$ select public.restore_backup(jsonb_build_object('checklists', '[]'::jsonb, 'info_sources', '[1]'::jsonb)) $$,
  'P0001', 'invalid_payload', 'info_sources must hold objects');
select throws_ok($$ select public.restore_backup('{"checklists": [], "stamps": null}'::jsonb) $$, 'P0001', 'invalid_payload', 'a null part is rejected');
select throws_ok($$ select public.restore_backup('{"stamps": []}'::jsonb) $$, 'P0001', 'invalid_payload', 'checklists are required');
select throws_ok($$ select public.restore_backup(null) $$, 'P0001', 'invalid_payload', 'null is rejected');
select results_eq($$ select name::text from public.checklists $$, array['list 3'], 'the lists are still there after the failures');
select ok((select count(*) = 1 from public.info_sources) and (select not use_ai from public.household_advice_settings)
          and (select count(*) = 3 from public.household_stamps), 'info, settings and stamps are still there after the failures');

-- ===== other households =====
set local request.jwt.claims = '{"sub":"b0000000-0000-4000-8000-000000000001","role":"authenticated"}';
select results_eq($$ select name::text from public.checklists $$, array['B list'], 'the lists of B are untouched');
select ok((select count(*) = 1 from public.info_sources) and (select count(*) = 0 from public.household_stamps), 'the info and stamps of B are untouched');
set local request.jwt.claims = '{"sub":"c0000000-0000-4000-8000-000000000001","role":"authenticated"}';
select throws_ok($$ select public.restore_backup('{"checklists": []}'::jsonb) $$, 'P0001', 'not_in_household', 'a user without a household cannot restore');

select * from finish();
rollback;
