-- 20261214002000_item_skip.sql: items.skipped_at / skipped_by, and the write RPCs carry them. save_checklist keeps the
-- stored skip when an item payload has no 'skipped_at' key (an old app), and accepts skipped_by only for the caller
-- (as checked_by). design.md 5.13
begin;
create extension if not exists pgtap with schema extensions;

-- ===== test helpers (rolled back with the transaction) =====
create schema tests;
grant usage on schema tests to anon, authenticated;
create function tests.create_user(p_id uuid) returns uuid
language sql security definer set search_path = ''
as $$ insert into auth.users (id, email) values (p_id, p_id::text || '@example.test') returning id $$;
create function tests.list_json(p_id uuid, p_items jsonb default '[]') returns jsonb
language sql immutable
as $$
  select jsonb_build_object('id', p_id, 'name', 'リスト', 'last_reset_at', null, 'last_reset_by', null,
    'created_at', '2026-12-13T00:00:00Z', 'updated_at', '2026-12-13T00:00:00Z', 'items', p_items)
$$;
-- an item as the new app sends it (with 'skipped_at' / 'skipped_by'; JSON values or JSON null)
create function tests.item_json(p_id uuid, p_skipped_at jsonb, p_skipped_by jsonb, p_checked_at jsonb default 'null')
returns jsonb
language sql immutable
as $$
  select jsonb_build_object('id', p_id, 'name', 'シーツ', 'quantity', 1, 'sort_order', 1000,
    'checked_at', p_checked_at, 'checked_by', null, 'icon', null, 'weekdays', null, 'only_on', null,
    'skipped_at', p_skipped_at, 'skipped_by', p_skipped_by,
    'created_at', '2026-12-13T00:00:00Z', 'updated_at', '2026-12-13T00:00:00Z')
$$;
-- an item as the app before skip sends it (no 'skipped_at' / 'skipped_by' key)
create function tests.old_item_json(p_id uuid, p_checked_at jsonb) returns jsonb
language sql immutable
as $$ select tests.item_json(p_id, 'null', 'null', p_checked_at) - 'skipped_at' - 'skipped_by' $$;
-- the stored skip (read past RLS)
create function tests.skip_of(p_id uuid) returns table (skipped_at timestamptz, skipped_by uuid)
language sql security definer set search_path = ''
as $$ select skipped_at, skipped_by from public.items where id = p_id $$;
create function tests.member_of(p_user uuid) returns uuid
language sql security definer set search_path = ''
as $$ select id from public.household_members where user_id = p_user $$;

do $$ begin
  perform tests.create_user('a0000000-0000-4000-8000-000000000001');
  perform tests.create_user('a0000000-0000-4000-8000-000000000002');
  perform tests.create_user('b0000000-0000-4000-8000-000000000001');
end $$;
set local role authenticated;
set local request.jwt.claims = '{"sub":"b0000000-0000-4000-8000-000000000001","role":"authenticated"}';
do $$ begin perform public.create_household('B'); end $$;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}';
do $$ begin perform public.create_household('パパ'); end $$;
reset role;

select plan(19);

-- ===== schema =====
select has_column('public', 'items', 'skipped_at', 'items.skipped_at exists');
select col_type_is('public', 'items', 'skipped_at', 'timestamp with time zone', 'items.skipped_at is timestamptz');
select col_is_null('public', 'items', 'skipped_at', 'items.skipped_at is nullable');
select has_column('public', 'items', 'skipped_by', 'items.skipped_by exists');
select col_type_is('public', 'items', 'skipped_by', 'uuid', 'items.skipped_by is uuid');
select ok(exists (select 1 from pg_constraint where conrelid = 'public.items'::regclass
                  and conname = 'items_skipped_by_needs_at' and contype = 'c')
          and exists (select 1 from pg_constraint where conrelid = 'public.items'::regclass
                  and conname = 'items_skipped_by_member' and contype = 'f'),
  'items has the check (skipped_by needs skipped_at) and the foreign key to household_members');
select ok((select bool_and(prosecdef) from pg_proc
           where oid in ('public.save_checklist(text, jsonb, jsonb, uuid[])'::regprocedure,
                         'public.replace_all_checklists(jsonb)'::regprocedure,
                         'public.import_checklists(jsonb)'::regprocedure))
          and not has_function_privilege('anon', 'public.save_checklist(text, jsonb, jsonb, uuid[])', 'execute')
          and has_function_privilege('authenticated', 'public.save_checklist(text, jsonb, jsonb, uuid[])', 'execute'),
  'the write RPCs are still SECURITY DEFINER; anon cannot execute, authenticated can');

-- ===== save_checklist =====
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}';

select lives_ok($$ select public.save_checklist('upsert', tests.list_json('ca000000-0000-4000-8000-000000000001'),
    jsonb_build_array(tests.item_json('ea000000-0000-4000-8000-000000000001', '"2026-12-13T07:00:00Z"',
                                      to_jsonb(tests.member_of('a0000000-0000-4000-8000-000000000001')))), '{}') $$,
  'a new item can be saved skipped');
select results_eq($$ select * from tests.skip_of('ea000000-0000-4000-8000-000000000001') $$,
  $$ values ('2026-12-13T07:00:00Z'::timestamptz, tests.member_of('a0000000-0000-4000-8000-000000000001')) $$,
  'the skip and the caller are stored');

-- an old app (no skipped_at key) checks the item: the stored skip is kept (the app shows the later one)
select lives_ok($$ select public.save_checklist('items_only', tests.list_json('ca000000-0000-4000-8000-000000000001'),
    jsonb_build_array(tests.old_item_json('ea000000-0000-4000-8000-000000000001', '"2026-12-13T07:10:00Z"')), '{}') $$,
  'an old app saves the item without the skipped_at key');
select results_eq($$ select * from tests.skip_of('ea000000-0000-4000-8000-000000000001') $$,
  $$ values ('2026-12-13T07:00:00Z'::timestamptz, tests.member_of('a0000000-0000-4000-8000-000000000001')) $$,
  'the stored skip is kept when the key is left out');

-- unskip: skipped_at null clears skipped_by too
select lives_ok($$ select public.save_checklist('items_only', tests.list_json('ca000000-0000-4000-8000-000000000001'),
    jsonb_build_array(tests.item_json('ea000000-0000-4000-8000-000000000001', 'null', 'null')), '{}') $$,
  'unskipping saves');
select results_eq($$ select * from tests.skip_of('ea000000-0000-4000-8000-000000000001') $$,
  $$ values (null::timestamptz, null::uuid) $$, 'unskipping clears both');

-- skipped_by is accepted only for the caller (another member's id is stored as null)
select lives_ok($$ select public.save_checklist('items_only', tests.list_json('ca000000-0000-4000-8000-000000000001'),
    jsonb_build_array(tests.item_json('ea000000-0000-4000-8000-000000000001', '"2026-12-13T07:20:00Z"',
                                      '"b0000000-0000-4000-8000-0000000000ff"')), '{}') $$,
  'a skip with someone else''s id saves');
select results_eq($$ select * from tests.skip_of('ea000000-0000-4000-8000-000000000001') $$,
  $$ values ('2026-12-13T07:20:00Z'::timestamptz, null::uuid) $$, 'skipped_by is null unless it is the caller');

-- skipped_by without skipped_at is not stored (the check constraint is never hit)
select lives_ok($$ select public.save_checklist('upsert', tests.list_json('ca000000-0000-4000-8000-000000000002'),
    jsonb_build_array(tests.item_json('ea000000-0000-4000-8000-000000000002', 'null',
                                      to_jsonb(tests.member_of('a0000000-0000-4000-8000-000000000001')))), '{}') $$,
  'skipped_by without skipped_at saves as no skip');

-- ===== replace_all_checklists / import_checklists =====
select lives_ok($$ select public.replace_all_checklists(jsonb_build_array(
    tests.list_json('ca000000-0000-4000-8000-000000000003', jsonb_build_array(
      tests.item_json('ea000000-0000-4000-8000-000000000003', '"2026-12-13T08:00:00Z"',
                      to_jsonb(tests.member_of('a0000000-0000-4000-8000-000000000001')))))
  )) $$, 'replace_all_checklists restores a skip');
select results_eq($$ select * from tests.skip_of('ea000000-0000-4000-8000-000000000003') $$,
  $$ values ('2026-12-13T08:00:00Z'::timestamptz, tests.member_of('a0000000-0000-4000-8000-000000000001')) $$,
  'the restored skip keeps a member of the household');
select lives_ok($$ select public.import_checklists(jsonb_build_array(
    tests.list_json('ca000000-0000-4000-8000-000000000004', jsonb_build_array(
      tests.old_item_json('ea000000-0000-4000-8000-000000000004', 'null'))))) $$,
  'import_checklists accepts items without the skip keys (null)');

select * from finish();
rollback;
