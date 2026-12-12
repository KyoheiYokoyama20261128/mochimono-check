-- RLS: isolation between two households, anon, users without a household, realtime publication.
-- design.md 9.3 / 9.5 / 9.14
begin;
create extension if not exists pgtap with schema extensions;

-- ===== test helpers (rolled back with the transaction) =====
create schema tests;
grant usage on schema tests to anon, authenticated;
create function tests.create_user(p_id uuid) returns uuid
language sql security definer set search_path = ''
as $$ insert into auth.users (id, email) values (p_id, p_id::text || '@example.test') returning id $$;
create function tests.member_id(p_user uuid) returns uuid
language sql security definer set search_path = ''
as $$ select id from public.household_members where user_id = p_user $$;
create function tests.household_id(p_user uuid) returns uuid
language sql security definer set search_path = ''
as $$ select household_id from public.household_members where user_id = p_user $$;
create function tests.invite_code(p_user uuid) returns text
language sql security definer set search_path = ''
as $$
  select i.code from public.household_invites i
  join public.household_members m on m.household_id = i.household_id
  where m.user_id = p_user and i.used_at is null
$$;
create function tests.list_json(p_id uuid, p_name text) returns jsonb
language sql immutable
as $$
  select jsonb_build_object('id', p_id, 'name', p_name, 'last_reset_at', null, 'last_reset_by', null,
    'created_at', '2026-11-28T00:00:00Z', 'updated_at', '2026-11-28T00:00:00Z')
$$;
create function tests.item_json(p_id uuid, p_name text, p_checked_by uuid default null) returns jsonb
language sql immutable
as $$
  select jsonb_build_object('id', p_id, 'name', p_name, 'quantity', 1, 'sort_order', 1000,
    'checked_at', case when p_checked_by is null then null else '2026-11-28T07:30:00Z' end,
    'checked_by', p_checked_by,
    'created_at', '2026-11-28T00:00:00Z', 'updated_at', '2026-11-28T00:00:00Z')
$$;

-- Users: A1 and A2 share household A, B has household B, C has no household
do $$ begin
  perform tests.create_user('a0000000-0000-4000-8000-000000000001');
  perform tests.create_user('a0000000-0000-4000-8000-000000000002');
  perform tests.create_user('b0000000-0000-4000-8000-000000000001');
  perform tests.create_user('c0000000-0000-4000-8000-000000000001');
end $$;

set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}';
do $$ begin
  perform public.create_household('パパ');
  perform public.create_invite();
end $$;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000002","role":"authenticated"}';
do $$ begin
  perform public.join_household(tests.invite_code('a0000000-0000-4000-8000-000000000001'), 'ママ');
end $$;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}';
do $$ begin
  perform public.create_invite();   -- leave an unused invite in household A
  perform public.save_checklist('upsert', tests.list_json('ca000000-0000-4000-8000-000000000001', '保育園'),
    jsonb_build_array(tests.item_json('da000000-0000-4000-8000-000000000001', 'タオル',
      tests.member_id('a0000000-0000-4000-8000-000000000001'))), '{}');
end $$;
set local request.jwt.claims = '{"sub":"b0000000-0000-4000-8000-000000000001","role":"authenticated"}';
do $$ begin
  perform public.create_household('B');
  perform public.save_checklist('upsert', tests.list_json('cb000000-0000-4000-8000-000000000001', 'Bのリスト'),
    jsonb_build_array(tests.item_json('db000000-0000-4000-8000-000000000001', 'Bの持ち物')), '{}');
end $$;
-- one failed join attempt by B, so household_join_attempts has a row
do $$ begin perform public.join_household('XXXXXX', 'B'); end $$;
reset role;

select plan(75);

-- ===== schema-level checks =====
select ok((select bool_and(relrowsecurity) from pg_class
           where oid in ('public.households'::regclass, 'public.household_members'::regclass,
                         'public.household_invites'::regclass, 'public.household_join_attempts'::regclass,
                         'public.checklists'::regclass, 'public.items'::regclass)),
  'RLS is enabled on every table');
select is(
  (select array_agg(tablename::text order by tablename) from pg_publication_tables
     where pubname = 'supabase_realtime' and schemaname = 'public'),
  array['checklists', 'daily_advices', 'household_advice_settings', 'household_members', 'household_stamps', 'info_sources', 'items'],
  'supabase_realtime publishes the lists, members, advices, info sources and stamps (and nothing else in public)');
select ok(not has_function_privilege('anon', 'public.save_checklist(text, jsonb, jsonb, uuid[])', 'execute'),
  'anon cannot execute RPCs');
select ok(has_function_privilege('authenticated', 'public.save_checklist(text, jsonb, jsonb, uuid[])', 'execute'),
  'authenticated can execute RPCs');
select ok(not has_function_privilege('authenticated', 'private.normalize_display_name(text)', 'execute'),
  'authenticated cannot call private.normalize_display_name directly');

-- ===== household A (user A1) =====
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}';

-- select
select results_eq($$ select id from public.households $$,
  $$ select tests.household_id('a0000000-0000-4000-8000-000000000001') $$,
  'A sees only its own household');
select is((select array_agg(display_name order by created_at, display_name collate "C") from public.household_members),
  array['パパ', 'ママ'], 'A sees the members of household A only');
select results_eq($$ select id from public.checklists $$,
  array['ca000000-0000-4000-8000-000000000001'::uuid], 'A sees only the checklists of household A');
select results_eq($$ select id from public.items $$,
  array['da000000-0000-4000-8000-000000000001'::uuid], 'A sees only the items of household A');
select throws_ok($$ select * from public.household_invites $$, '42501', null,
  'household_invites cannot be read directly');
select throws_ok($$ select * from public.household_join_attempts $$, '42501', null,
  'household_join_attempts cannot be read directly');
select is((select count(*) from public.list_household_members()), 2::bigint,
  'list_household_members returns the 2 members of A');

-- insert
select throws_ok(
  $$ insert into public.checklists (id, household_id, name, created_at, updated_at)
     values ('ca000000-0000-4000-8000-0000000000ff',
             tests.household_id('b0000000-0000-4000-8000-000000000001'), 'x', now(), now()) $$,
  '42501', null, 'A cannot insert a checklist into household B');
-- 20261128000500_review_fixes: checklists / items are written only through the RPCs
select throws_ok(
  $$ insert into public.checklists (id, household_id, name, created_at, updated_at)
     values ('ca000000-0000-4000-8000-000000000002',
             tests.household_id('a0000000-0000-4000-8000-000000000001'), '直接', now(), now()) $$,
  '42501', null, 'A cannot insert a checklist directly, even into household A');
select lives_ok(
  $$ select public.save_checklist('upsert', tests.list_json('ca000000-0000-4000-8000-000000000002', '直接'),
       '[]', '{}') $$,
  'A creates a second checklist through save_checklist');
select throws_ok(
  $$ insert into public.items (id, household_id, checklist_id, name, quantity, sort_order, created_at, updated_at)
     values ('da000000-0000-4000-8000-0000000000ff',
             tests.household_id('b0000000-0000-4000-8000-000000000001'),
             'cb000000-0000-4000-8000-000000000001', 'x', 1, 0, now(), now()) $$,
  '42501', null, 'A cannot insert an item into household B');
select throws_ok(
  $$ insert into public.items (id, household_id, checklist_id, name, quantity, sort_order, created_at, updated_at)
     values ('da000000-0000-4000-8000-0000000000fe',
             tests.household_id('a0000000-0000-4000-8000-000000000001'),
             'cb000000-0000-4000-8000-000000000001', 'x', 1, 0, now(), now()) $$,
  '42501', null, 'A cannot insert an item directly, even into household A');
select throws_ok(
  $$ insert into public.items (id, household_id, checklist_id, name, quantity, sort_order, created_at, updated_at)
     values ('da000000-0000-4000-8000-0000000000fc',
             tests.household_id('a0000000-0000-4000-8000-000000000001'),
             'ca000000-0000-4000-8000-000000000001', 'x', 1, 0, now(), now()) $$,
  '42501', null, 'A cannot insert an item directly into its own checklist');
select throws_ok(
  $$ insert into public.households (created_by) values (auth.uid()) $$,
  '42501', null, 'households cannot be inserted directly');
select throws_ok(
  $$ insert into public.household_members (household_id, user_id, display_name)
     values (tests.household_id('b0000000-0000-4000-8000-000000000001'), auth.uid(), 'x') $$,
  '42501', null, 'household_members cannot be inserted directly');
select throws_ok(
  $$ insert into public.household_invites (code, household_id, created_by, expires_at)
     values ('AAAAAA', tests.household_id('a0000000-0000-4000-8000-000000000001'),
             tests.member_id('a0000000-0000-4000-8000-000000000001'), now() + interval '1 day') $$,
  '42501', null, 'household_invites cannot be inserted directly');

-- update
select throws_ok(
  $$ update public.checklists set name = '乗っ取り' where id = 'cb000000-0000-4000-8000-000000000001' $$,
  '42501', null, 'A cannot update a checklist of household B');
select throws_ok(
  $$ update public.items set name = '乗っ取り' where id = 'db000000-0000-4000-8000-000000000001' $$,
  '42501', null, 'A cannot update an item of household B');
select throws_ok(
  $$ update public.checklists set household_id = tests.household_id('b0000000-0000-4000-8000-000000000001')
     where id = 'ca000000-0000-4000-8000-000000000002' $$,
  '42501', null, 'A cannot move its checklist into household B');
select throws_ok(
  $$ update public.items set household_id = tests.household_id('b0000000-0000-4000-8000-000000000001')
     where id = 'da000000-0000-4000-8000-000000000001' $$,
  '42501', null, 'A cannot move its item into household B');
select throws_ok(
  $$ update public.checklists set name = '直接2' where id = 'ca000000-0000-4000-8000-000000000002' $$,
  '42501', null, 'A cannot update its own checklist directly');
select throws_ok(
  $$ update public.items set checked_at = now(), checked_by = tests.member_id('a0000000-0000-4000-8000-000000000002')
     where id = 'da000000-0000-4000-8000-000000000001' $$,
  '42501', null, 'A cannot update its own item directly (e.g. to forge checked_by)');
select ok(not has_table_privilege('authenticated', 'public.checklists', 'insert')
          and not has_table_privilege('authenticated', 'public.checklists', 'update')
          and not has_table_privilege('authenticated', 'public.items', 'insert')
          and not has_table_privilege('authenticated', 'public.items', 'update')
          and has_table_privilege('authenticated', 'public.checklists', 'select')
          and has_table_privilege('authenticated', 'public.checklists', 'delete')
          and has_table_privilege('authenticated', 'public.items', 'select')
          and has_table_privilege('authenticated', 'public.items', 'delete'),
  'authenticated keeps only select / delete on checklists and items');
select throws_ok($$ update public.households set created_by = null $$, '42501', null,
  'households cannot be updated directly');
select throws_ok($$ update public.household_members set display_name = 'x' $$, '42501', null,
  'household_members cannot be updated directly (use update_my_display_name)');
select throws_ok($$ update public.household_invites set used_at = now() $$, '42501', null,
  'household_invites cannot be updated directly');

-- delete
select is_empty(
  $$ delete from public.items where id = 'db000000-0000-4000-8000-000000000001' returning id $$,
  'A cannot delete an item of household B');
select is_empty(
  $$ delete from public.checklists where id = 'cb000000-0000-4000-8000-000000000001' returning id $$,
  'A cannot delete a checklist of household B');
select isnt_empty(
  $$ delete from public.checklists where id = 'ca000000-0000-4000-8000-000000000002' returning id $$,
  'A can delete its own checklist');
select throws_ok($$ delete from public.households $$, '42501', null, 'households cannot be deleted directly');
select throws_ok($$ delete from public.household_members $$, '42501', null,
  'household_members cannot be deleted directly');
select throws_ok($$ delete from public.household_invites $$, '42501', null,
  'household_invites cannot be deleted directly');
select throws_ok($$ delete from public.household_join_attempts $$, '42501', null,
  'household_join_attempts cannot be deleted directly');

-- RPCs cannot reach household B either
select throws_ok(
  $$ select public.save_checklist('update', tests.list_json('cb000000-0000-4000-8000-000000000001', '乗っ取り'),
       '[]', '{}') $$,
  'P0001', 'checklist_not_found', 'save_checklist(update) cannot see a checklist of household B');
select throws_ok(
  $$ select public.save_checklist('items_only', tests.list_json('cb000000-0000-4000-8000-000000000001', 'x'),
       jsonb_build_array(tests.item_json('da000000-0000-4000-8000-0000000000fd', 'x')), '{}') $$,
  'P0001', 'checklist_not_found', 'save_checklist(items_only) cannot add items to a checklist of household B');
select throws_ok(
  $$ select public.save_checklist('upsert', tests.list_json('cb000000-0000-4000-8000-000000000001', '乗っ取り'),
       '[]', '{}') $$,
  '42501', null, 'save_checklist(upsert) cannot overwrite a checklist of household B');
-- an item id that already belongs to another checklist is skipped by the upsert's
-- `where items.checklist_id = excluded.checklist_id` (checked below: B's item is untouched)
select lives_ok(
  $$ select public.save_checklist('upsert', tests.list_json('ca000000-0000-4000-8000-000000000003', 'A新規'),
       jsonb_build_array(tests.item_json('db000000-0000-4000-8000-000000000001', '乗っ取り')), '{}') $$,
  'save_checklist with an item id of household B does not take the item over');
select lives_ok(
  $$ select public.save_checklist('items_only', tests.list_json('ca000000-0000-4000-8000-000000000001', 'x'),
       '[]', array['db000000-0000-4000-8000-000000000001'::uuid]) $$,
  'save_checklist with an item id of household B in p_delete_item_ids does not fail');
select lives_ok($$ select public.replace_all_checklists('[]') $$,
  'replace_all_checklists([]) for household A');
select is((select count(*) from public.checklists), 0::bigint, 'household A now has no checklists');

reset role;
select is((select name from public.checklists where id = 'cb000000-0000-4000-8000-000000000001'), 'Bのリスト',
  'checklist of household B is untouched');
select is((select name from public.items where id = 'db000000-0000-4000-8000-000000000001'), 'Bの持ち物',
  'item of household B is untouched (not updated or deleted)');
select is((select count(*) from public.household_members where display_name = 'x'), 0::bigint,
  'no member rows were changed');

-- ===== household B (user B) =====
set local role authenticated;
set local request.jwt.claims = '{"sub":"b0000000-0000-4000-8000-000000000001","role":"authenticated"}';
select results_eq($$ select id from public.households $$,
  $$ select tests.household_id('b0000000-0000-4000-8000-000000000001') $$,
  'B sees only its own household');
select is((select array_agg(display_name) from public.household_members), array['B'],
  'B sees only its own member row');
select results_eq($$ select id from public.checklists $$,
  array['cb000000-0000-4000-8000-000000000001'::uuid], 'B sees only its own checklists');
select results_eq($$ select id from public.items $$,
  array['db000000-0000-4000-8000-000000000001'::uuid], 'B sees only its own items');
select is_empty($$ select * from public.items where name = '乗っ取り' $$,
  'B sees no item named by A''s takeover attempt');

-- ===== user without a household (C) =====
set local request.jwt.claims = '{"sub":"c0000000-0000-4000-8000-000000000001","role":"authenticated"}';
select is_empty($$ select * from public.households $$, 'C sees no household');
select is_empty($$ select * from public.household_members $$, 'C sees no members');
select is_empty($$ select * from public.checklists $$, 'C sees no checklists');
select is_empty($$ select * from public.items $$, 'C sees no items');
select is(public.get_my_membership(), null::jsonb, 'get_my_membership is null for C');
select is_empty($$ select * from public.list_household_members() $$, 'list_household_members is empty for C');
select throws_ok(
  $$ insert into public.checklists (id, household_id, name, created_at, updated_at)
     values ('cc000000-0000-4000-8000-000000000001',
             tests.household_id('b0000000-0000-4000-8000-000000000001'), 'x', now(), now()) $$,
  '42501', null, 'C cannot insert a checklist anywhere');
select throws_ok(
  $$ select public.save_checklist('upsert', tests.list_json('cc000000-0000-4000-8000-000000000001', 'x'), '[]', '{}') $$,
  'P0001', 'not_in_household', 'save_checklist: not_in_household');
select throws_ok($$ select public.replace_all_checklists('[]') $$, 'P0001', 'not_in_household',
  'replace_all_checklists: not_in_household');
select throws_ok($$ select public.import_checklists('[]') $$, 'P0001', 'not_in_household',
  'import_checklists: not_in_household');
select throws_ok($$ select public.create_invite() $$, 'P0001', 'not_in_household',
  'create_invite: not_in_household');
select throws_ok($$ select public.update_my_display_name('C') $$, 'P0001', 'not_in_household',
  'update_my_display_name: not_in_household');

-- ===== anon =====
reset role;
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
select throws_ok($$ select * from public.households $$, '42501', null, 'anon cannot read households');
select throws_ok($$ select * from public.household_members $$, '42501', null, 'anon cannot read household_members');
select throws_ok($$ select * from public.checklists $$, '42501', null, 'anon cannot read checklists');
select throws_ok($$ select * from public.items $$, '42501', null, 'anon cannot read items');
select throws_ok(
  $$ insert into public.checklists (id, household_id, name, created_at, updated_at)
     values ('cd000000-0000-4000-8000-000000000001',
             tests.household_id('b0000000-0000-4000-8000-000000000001'), 'x', now(), now()) $$,
  '42501', null, 'anon cannot insert checklists');
select throws_ok($$ select public.create_household('x') $$, '42501', null, 'anon cannot call create_household');
select throws_ok($$ select public.join_household('AAAAAA', 'x') $$, '42501', null, 'anon cannot call join_household');
select throws_ok($$ select public.save_checklist('upsert', '{}', '[]', '{}') $$, '42501', null,
  'anon cannot call save_checklist');
select throws_ok($$ select public.replace_all_checklists('[]') $$, '42501', null,
  'anon cannot call replace_all_checklists');
select throws_ok($$ select private.my_household_id() $$, '42501', null,
  'anon cannot use the private schema');
reset role;

select * from finish();
rollback;
