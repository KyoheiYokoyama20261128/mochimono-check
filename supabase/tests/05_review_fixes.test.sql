-- 20261128000500_review_fixes.sql: blank names are refused, writes go only through the RPCs
-- (SECURITY DEFINER), checked_by / last_reset_by are bound to the caller, join_household is serialized
-- per user. design.md 9.3 / 9.4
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
create function tests.invite_code(p_user uuid) returns text
language sql security definer set search_path = ''
as $$
  select i.code from public.household_invites i
  join public.household_members m on m.household_id = i.household_id
  where m.user_id = p_user and i.used_at is null
$$;
create function tests.list_json(
  p_id uuid, p_name text, p_updated_at timestamptz default '2026-11-28T00:00:00Z',
  p_last_reset_at timestamptz default null, p_last_reset_by uuid default null
) returns jsonb
language sql immutable
as $$
  select jsonb_build_object('id', p_id, 'name', p_name, 'last_reset_at', p_last_reset_at,
    'last_reset_by', p_last_reset_by, 'created_at', '2026-11-28T00:00:00Z', 'updated_at', p_updated_at)
$$;
create function tests.item_json(
  p_id uuid, p_name text, p_sort_order float8 default 1000,
  p_checked_at timestamptz default null, p_checked_by uuid default null
) returns jsonb
language sql immutable
as $$
  select jsonb_build_object('id', p_id, 'name', p_name, 'quantity', 1, 'sort_order', p_sort_order,
    'checked_at', p_checked_at, 'checked_by', p_checked_by,
    'created_at', '2026-11-28T00:00:00Z', 'updated_at', '2026-11-28T00:00:00Z')
$$;
-- the item / list as stored (read past RLS)
create function tests.item_by(p_id uuid) returns uuid
language sql security definer set search_path = ''
as $$ select checked_by from public.items where id = p_id $$;
create function tests.list_reset_by(p_id uuid) returns uuid
language sql security definer set search_path = ''
as $$ select last_reset_by from public.checklists where id = p_id $$;

-- p: パパ (a...01), m: ママ (a...02), both in household A
do $$ begin
  perform tests.create_user('a0000000-0000-4000-8000-000000000001');
  perform tests.create_user('a0000000-0000-4000-8000-000000000002');
  perform tests.create_user('c0000000-0000-4000-8000-000000000001');
end $$;
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}';
do $$ begin perform public.create_household('パパ'); perform public.create_invite(); end $$;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000002","role":"authenticated"}';
do $$ begin perform public.join_household(tests.invite_code('a0000000-0000-4000-8000-000000000001'), 'ママ'); end $$;
reset role;

select plan(33);

-- ===== schema =====
select ok((select bool_and(prosecdef) from pg_proc
           where oid in ('public.save_checklist(text, jsonb, jsonb, uuid[])'::regprocedure,
                         'public.replace_all_checklists(jsonb)'::regprocedure,
                         'public.import_checklists(jsonb)'::regprocedure)),
  'the checklist write RPCs are SECURITY DEFINER');
select ok((select prosrc like '%pg_advisory_xact_lock(hashtext(v_uid::text))%' from pg_proc
           where oid = 'public.join_household(text, text)'::regprocedure),
  'join_household takes a per-user advisory lock before counting attempts');
select ok(position('pg_advisory_xact_lock' in (select prosrc from pg_proc
            where oid = 'public.join_household(text, text)'::regprocedure))
          < position('household_join_attempts' in (select prosrc from pg_proc
            where oid = 'public.join_household(text, text)'::regprocedure)),
  '... and the lock comes before the attempts table is touched');
select is_empty($$ select policyname from pg_policies where schemaname = 'public'
                     and tablename in ('checklists', 'items') and cmd in ('INSERT', 'UPDATE') $$,
  'no INSERT / UPDATE policies are left on checklists / items');

-- ===== who-fields are bound to the caller =====
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}';

-- new rows
select lives_ok($$
  select public.save_checklist('upsert',
    tests.list_json('c1000000-0000-4000-8000-000000000001', '保育園', '2026-11-28T01:00:00Z',
                    '2026-11-28T01:00:00Z', tests.member_id('a0000000-0000-4000-8000-000000000002')),
    jsonb_build_array(
      tests.item_json('e1000000-0000-4000-8000-000000000001', 'タオル', 1000,
                      '2026-11-28T07:30:00Z', tests.member_id('a0000000-0000-4000-8000-000000000002')),
      tests.item_json('e1000000-0000-4000-8000-000000000002', '着替え', 2000,
                      '2026-11-28T07:31:00Z', tests.member_id('a0000000-0000-4000-8000-000000000001'))),
    '{}')
$$, 'パパ creates a list claiming ママ reset it and checked タオル');
select is(tests.list_reset_by('c1000000-0000-4000-8000-000000000001'), null,
  'new list: last_reset_by of another member is stored as null');
select is(tests.item_by('e1000000-0000-4000-8000-000000000001'), null,
  'new item: checked_by of another member is stored as null');
select is(tests.item_by('e1000000-0000-4000-8000-000000000002'),
  tests.member_id('a0000000-0000-4000-8000-000000000001'), 'new item: the caller''s own checked_by is kept');

-- ママ checks タオル herself
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000002","role":"authenticated"}';
select lives_ok($$
  select public.save_checklist('items_only', tests.list_json('c1000000-0000-4000-8000-000000000001', 'x'),
    jsonb_build_array(tests.item_json('e1000000-0000-4000-8000-000000000001', 'タオル', 1000,
      '2026-11-28T07:40:00Z', tests.member_id('a0000000-0000-4000-8000-000000000002'))), '{}')
$$, 'ママ checks タオル');
select is(tests.item_by('e1000000-0000-4000-8000-000000000001'),
  tests.member_id('a0000000-0000-4000-8000-000000000002'), 'a changed checked_at with the caller''s id is stored');

-- パパ tries to re-attribute ママ's check to himself without changing the time
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}';
select lives_ok($$
  select public.save_checklist('items_only', tests.list_json('c1000000-0000-4000-8000-000000000001', 'x'),
    jsonb_build_array(tests.item_json('e1000000-0000-4000-8000-000000000001', 'バスタオル', 1000,
      '2026-11-28T07:40:00Z', tests.member_id('a0000000-0000-4000-8000-000000000001'))), '{}')
$$, 'パパ renames タオル and sends his own id with the unchanged checked_at');
select ok((select name = 'バスタオル' and checked_at = '2026-11-28T07:40:00Z' from public.items
           where id = 'e1000000-0000-4000-8000-000000000001'), 'the rename is saved');
select is(tests.item_by('e1000000-0000-4000-8000-000000000001'),
  tests.member_id('a0000000-0000-4000-8000-000000000002'), 'unchanged checked_at: the stored checked_by (ママ) is kept');
select lives_ok($$
  select public.save_checklist('items_only', tests.list_json('c1000000-0000-4000-8000-000000000001', 'x'),
    jsonb_build_array(tests.item_json('e1000000-0000-4000-8000-000000000001', 'バスタオル', 1000,
      '2026-11-28T07:40:00Z', null)), '{}')
$$, 'パパ sends checked_by null with the unchanged checked_at');
select is(tests.item_by('e1000000-0000-4000-8000-000000000001'),
  tests.member_id('a0000000-0000-4000-8000-000000000002'), '... ママ''s record is not erased');

-- パパ checks 着替え again (new time) but claims ママ did it
select lives_ok($$
  select public.save_checklist('items_only', tests.list_json('c1000000-0000-4000-8000-000000000001', 'x'),
    jsonb_build_array(tests.item_json('e1000000-0000-4000-8000-000000000002', '着替え', 2000,
      '2026-11-28T08:00:00Z', tests.member_id('a0000000-0000-4000-8000-000000000002'))), '{}')
$$, 'パパ checks 着替え with ママ''s id');
select ok((select checked_at = '2026-11-28T08:00:00Z' and checked_by is null from public.items
           where id = 'e1000000-0000-4000-8000-000000000002'),
  'changed checked_at with another member''s id: the time is saved, checked_by becomes null');

-- unchecking clears checked_by
select lives_ok($$
  select public.save_checklist('items_only', tests.list_json('c1000000-0000-4000-8000-000000000001', 'x'),
    jsonb_build_array(tests.item_json('e1000000-0000-4000-8000-000000000001', 'バスタオル', 1000)), '{}')
$$, 'パパ unchecks バスタオル');
select ok((select checked_at is null and checked_by is null from public.items
           where id = 'e1000000-0000-4000-8000-000000000001'), 'unchecked: checked_by is null');

-- last_reset_by
select lives_ok($$
  select public.save_checklist('update',
    tests.list_json('c1000000-0000-4000-8000-000000000001', '保育園', '2026-11-28T09:00:00Z',
                    '2026-11-28T09:00:00Z', tests.member_id('a0000000-0000-4000-8000-000000000001')),
    '[]', '{}')
$$, 'パパ resets the list');
select is(tests.list_reset_by('c1000000-0000-4000-8000-000000000001'),
  tests.member_id('a0000000-0000-4000-8000-000000000001'), 'update: the caller''s last_reset_by is stored');
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000002","role":"authenticated"}';
select lives_ok($$
  select public.save_checklist('update',
    tests.list_json('c1000000-0000-4000-8000-000000000001', '保育園（月）', '2026-11-28T09:10:00Z',
                    '2026-11-28T09:00:00Z', tests.member_id('a0000000-0000-4000-8000-000000000002')),
    '[]', '{}')
$$, 'ママ renames the list and claims the (unchanged) reset');
select ok((select name = '保育園（月）' and last_reset_by = tests.member_id('a0000000-0000-4000-8000-000000000001')
           from public.checklists where id = 'c1000000-0000-4000-8000-000000000001'),
  'update with unchanged last_reset_at keeps the stored last_reset_by (パパ)');
select lives_ok($$
  select public.save_checklist('upsert',
    tests.list_json('c1000000-0000-4000-8000-000000000001', '保育園（月）', '2026-11-28T09:20:00Z',
                    '2026-11-28T09:20:00Z', tests.member_id('a0000000-0000-4000-8000-000000000001')),
    '[]', '{}')
$$, 'ママ resets through upsert but sends パパ''s id');
select ok((select last_reset_at = '2026-11-28T09:20:00Z' and last_reset_by is null
           from public.checklists where id = 'c1000000-0000-4000-8000-000000000001'),
  'upsert with a changed last_reset_at and another member''s id: last_reset_by becomes null');

-- ===== blank names =====
select throws_ok($$
  select public.save_checklist('update', tests.list_json('c1000000-0000-4000-8000-000000000001', '　 '), '[]', '{}')
$$, '23514', null, 'a list name of full-width and ASCII spaces only is refused');
select throws_ok($$
  select public.save_checklist('items_only', tests.list_json('c1000000-0000-4000-8000-000000000001', 'x'),
    jsonb_build_array(tests.item_json('e1000000-0000-4000-8000-000000000009', U&'\00A0\2003\FEFF\3000')), '{}')
$$, '23514', null, 'an item name of other whitespace (NBSP, em space, BOM, U+3000) only is refused');
select throws_ok($$
  select public.save_checklist('upsert', tests.list_json('c1000000-0000-4000-8000-000000000009', e'\t\n'), '[]', '{}')
$$, '23514', null, 'a list name of tabs / newlines only is refused');
select lives_ok($$
  select public.save_checklist('items_only', tests.list_json('c1000000-0000-4000-8000-000000000001', 'x'),
    jsonb_build_array(tests.item_json('e1000000-0000-4000-8000-000000000009', '　水筒 ')), '{}')
$$, 'a name with surrounding spaces is accepted (the domain trims it)');
select throws_ok($$ select public.update_my_display_name(U&'\00A0\2003') $$, 'P0001', 'invalid_display_name',
  'a display name of NBSP / em space only: invalid_display_name');
select is(public.update_my_display_name(U&'\00A0ママ\2003') ->> 'display_name', 'ママ',
  'display names are trimmed of the same whitespace as the domain');

-- the constraints also hold for rows written past the RPCs
reset role;
select throws_ok($$ update public.household_members set display_name = '　'
                    where user_id = 'a0000000-0000-4000-8000-000000000001' $$,
  '23514', null, 'household_members.display_name cannot be blank');
select throws_ok($$ update public.items set name = ' ' where id = 'e1000000-0000-4000-8000-000000000002' $$,
  '23514', null, 'items.name cannot be blank');

select * from finish();
rollback;
