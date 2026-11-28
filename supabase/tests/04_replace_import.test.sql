-- replace_all_checklists (backup restore) and import_checklists (move local lists to the household).
-- design.md 9.4 / 9.11 / 9.14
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
-- one list with its items, in the shape the client sends ({...list row, items: [...]})
create function tests.list_json(
  p_id uuid, p_name text, p_items jsonb default '[]',
  p_last_reset_at timestamptz default null, p_last_reset_by uuid default null
) returns jsonb
language sql immutable
as $$
  select jsonb_build_object('id', p_id, 'name', p_name, 'last_reset_at', p_last_reset_at,
    'last_reset_by', p_last_reset_by, 'created_at', '2026-11-28T00:00:00Z', 'updated_at', '2026-11-28T00:00:00Z',
    'items', p_items)
$$;
create function tests.item_json(
  p_id uuid, p_name text, p_sort_order float8 default 1000, p_quantity int default 1,
  p_checked_at timestamptz default null, p_checked_by uuid default null
) returns jsonb
language sql immutable
as $$
  select jsonb_build_object('id', p_id, 'name', p_name, 'quantity', p_quantity, 'sort_order', p_sort_order,
    'checked_at', p_checked_at, 'checked_by', p_checked_by,
    'created_at', '2026-11-28T00:00:00Z', 'updated_at', '2026-11-28T00:00:00Z')
$$;
create function tests.list_names() returns text[]
language sql
as $$ select coalesce(array_agg(name order by name collate "C"), '{}') from public.checklists $$;
create function tests.item_names() returns text[]
language sql
as $$ select coalesce(array_agg(name order by name collate "C"), '{}') from public.items $$;

-- a1: household A, b1: household B (with one list)
do $$ begin
  perform tests.create_user('a0000000-0000-4000-8000-000000000001');
  perform tests.create_user('b0000000-0000-4000-8000-000000000001');
end $$;
set local role authenticated;
set local request.jwt.claims = '{"sub":"b0000000-0000-4000-8000-000000000001","role":"authenticated"}';
do $$ begin
  perform public.create_household('B');
  perform public.replace_all_checklists(jsonb_build_array(
    tests.list_json('cb000000-0000-4000-8000-000000000001', 'Bのリスト',
      jsonb_build_array(tests.item_json('eb000000-0000-4000-8000-000000000001', 'Bの持ち物')))));
end $$;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}';
do $$ begin perform public.create_household('パパ'); end $$;

select plan(39);

-- ================= replace_all_checklists =================
select throws_ok($$ select public.replace_all_checklists('{}') $$, 'P0001', 'invalid_payload',
  'replace_all_checklists: an object is invalid_payload');
select throws_ok($$ select public.replace_all_checklists(null) $$, 'P0001', 'invalid_payload',
  'replace_all_checklists: null is invalid_payload');

select lives_ok($$
  select public.replace_all_checklists(jsonb_build_array(
    tests.list_json('c0000000-0000-4000-8000-000000000001', '保育園', jsonb_build_array(
      tests.item_json('e0000000-0000-4000-8000-000000000001', 'タオル', 1000),
      tests.item_json('e0000000-0000-4000-8000-000000000002', '着替え', 2000, 3))),
    tests.list_json('c0000000-0000-4000-8000-000000000002', '習い事', jsonb_build_array(
      tests.item_json('e0000000-0000-4000-8000-000000000003', '月謝袋')))))
$$, 'restore 2 lists into an empty household');
select is(tests.list_names(), array['保育園', '習い事'], 'both lists are there');
select is(tests.item_names(), array['タオル', '月謝袋', '着替え'], 'all items are there');

select lives_ok($$
  select public.replace_all_checklists(jsonb_build_array(
    tests.list_json('c0000000-0000-4000-8000-000000000001', '保育園（新）', jsonb_build_array(
      tests.item_json('e0000000-0000-4000-8000-000000000001', 'バスタオル', 1000, 1, '2026-11-28T07:30:00Z',
                      tests.member_id('a0000000-0000-4000-8000-000000000001'))
        || jsonb_build_object('checklist_id', 'c0000000-0000-4000-8000-000000000009',
                              'household_id', tests.household_id('b0000000-0000-4000-8000-000000000001')),
      tests.item_json('e0000000-0000-4000-8000-000000000004', '水筒', 4000, 1, '2026-11-28T07:31:00Z',
                      tests.member_id('b0000000-0000-4000-8000-000000000001'))),
      '2026-11-28T06:00:00Z', tests.member_id('b0000000-0000-4000-8000-000000000001'))
      || jsonb_build_object('household_id', tests.household_id('b0000000-0000-4000-8000-000000000001')),
    tests.list_json('c0000000-0000-4000-8000-000000000003', '旅行', '[]',
      '2026-11-28T06:00:00Z', tests.member_id('a0000000-0000-4000-8000-000000000001'))))
$$, 'restore over existing lists');
select is(tests.list_names(), array['保育園（新）', '旅行'], 'lists not in the backup are gone, the others replaced');
select is(tests.item_names(), array['バスタオル', '水筒'], 'items not in the backup are gone (also of removed lists)');
select ok((select bool_and(household_id = tests.household_id('a0000000-0000-4000-8000-000000000001')
                           and checklist_id = 'c0000000-0000-4000-8000-000000000001')
           from public.items),
  'household_id / checklist_id come from the call and the parent list, not from the payload');
select results_eq(
  $$ select name, checked_at, checked_by from public.items order by sort_order $$,
  $$ values ('バスタオル'::text, '2026-11-28T07:30:00Z'::timestamptz,
             tests.member_id('a0000000-0000-4000-8000-000000000001')),
            ('水筒', '2026-11-28T07:31:00Z', null) $$,
  'checked_by of a member is kept, of another household''s member becomes null');
select results_eq(
  $$ select name, last_reset_at, last_reset_by from public.checklists order by name collate "C" $$,
  $$ values ('保育園（新）'::text, '2026-11-28T06:00:00Z'::timestamptz, null::uuid),
            ('旅行', '2026-11-28T06:00:00Z', tests.member_id('a0000000-0000-4000-8000-000000000001')) $$,
  'last_reset_by of a member is kept, of another household''s member becomes null');

select throws_ok($$
  select public.replace_all_checklists(jsonb_build_array(
    tests.list_json('c0000000-0000-4000-8000-000000000011', '正しい'),
    tests.list_json('c0000000-0000-4000-8000-000000000012', '')))
$$, '23514', null, 'restore with an invalid list fails');
select is(tests.list_names(), array['保育園（新）', '旅行'], '... and the lists are unchanged');
select throws_ok($$
  select public.replace_all_checklists(jsonb_build_array(
    tests.list_json('c0000000-0000-4000-8000-000000000011', '正しい', jsonb_build_array(
      tests.item_json('e0000000-0000-4000-8000-000000000011', 'ok'),
      tests.item_json('e0000000-0000-4000-8000-000000000012', 'ng', 2000, 0)))))
$$, '23514', null, 'restore with an invalid item fails');
select is(tests.item_names(), array['バスタオル', '水筒'], '... and the items are unchanged');
select throws_ok($$
  select public.replace_all_checklists(jsonb_build_array(
    tests.list_json('cb000000-0000-4000-8000-000000000001', 'Bと同じID')))
$$, '23505', null, 'restore with the id of another household''s list fails with 23505');
select is(tests.list_names(), array['保育園（新）', '旅行'], '... and the lists are unchanged');
select throws_ok($$
  select public.replace_all_checklists(jsonb_build_array(
    tests.list_json('c0000000-0000-4000-8000-000000000011', '持ち物のIDがBと同じ', jsonb_build_array(
      tests.item_json('eb000000-0000-4000-8000-000000000001', 'x')))))
$$, '23505', null, 'restore with the id of another household''s item fails with 23505');
select is(tests.item_names(), array['バスタオル', '水筒'], '... and the items are unchanged');

select lives_ok($$ select public.replace_all_checklists('[]') $$, 'restore an empty backup');
select is(tests.list_names(), '{}'::text[], 'all lists of the household are gone');
select is(tests.item_names(), '{}'::text[], 'all items of the household are gone');

reset role;
select ok((select count(*) = 1 from public.checklists where id = 'cb000000-0000-4000-8000-000000000001')
          and (select name = 'Bの持ち物' from public.items where id = 'eb000000-0000-4000-8000-000000000001'),
  'household B is untouched by A''s restores');
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}';

-- ================= import_checklists =================
select throws_ok($$ select public.import_checklists('{"id":"x"}') $$, 'P0001', 'invalid_payload',
  'import_checklists: an object is invalid_payload');
select is(public.import_checklists('[]'), '{"imported":0,"skipped":0}'::jsonb, 'importing nothing');
select is(public.import_checklists(jsonb_build_array(
    tests.list_json('c0000000-0000-4000-8000-000000000021', '保育園', jsonb_build_array(
      tests.item_json('e0000000-0000-4000-8000-000000000021', 'タオル', 1000, 1, '2026-11-20T07:30:00Z'),
      tests.item_json('e0000000-0000-4000-8000-000000000022', '着替え', 2000, 3))),
    tests.list_json('c0000000-0000-4000-8000-000000000022', '習い事', '[]', '2026-11-20T06:00:00Z'))),
  '{"imported":2,"skipped":0}'::jsonb, 'import 2 new lists');
select is(tests.list_names(), array['保育園', '習い事'], 'the lists are added');
select results_eq(
  $$ select name, quantity, checked_at from public.items order by sort_order $$,
  $$ values ('タオル'::text, 1, '2026-11-20T07:30:00Z'::timestamptz), ('着替え', 3, null) $$,
  'the items are added with their check state');
select is((select last_reset_at from public.checklists where id = 'c0000000-0000-4000-8000-000000000022'),
  '2026-11-20T06:00:00Z'::timestamptz, 'last_reset_at is kept');

select is(public.import_checklists(jsonb_build_array(
    tests.list_json('c0000000-0000-4000-8000-000000000021', '保育園（変更）', jsonb_build_array(
      tests.item_json('e0000000-0000-4000-8000-000000000021', '変更', 1000),
      tests.item_json('e0000000-0000-4000-8000-000000000023', '追加', 3000))),
    tests.list_json('c0000000-0000-4000-8000-000000000022', '習い事'))),
  '{"imported":0,"skipped":2}'::jsonb, 'importing the same lists again skips them all');
select is(tests.list_names(), array['保育園', '習い事'], 'existing lists are not overwritten');
select is(tests.item_names(), array['タオル', '着替え'], 'items of skipped lists are neither changed nor added');

select is(public.import_checklists(jsonb_build_array(
    tests.list_json('c0000000-0000-4000-8000-000000000021', '保育園'),
    tests.list_json('c0000000-0000-4000-8000-000000000023', '旅行', jsonb_build_array(
      tests.item_json('e0000000-0000-4000-8000-000000000031', '水着', 1000, 1, '2026-11-20T08:00:00Z',
                      tests.member_id('b0000000-0000-4000-8000-000000000001')))))),
  '{"imported":1,"skipped":1}'::jsonb, 'one new and one existing list: 1 imported, 1 skipped');
select ok((select checked_at = '2026-11-20T08:00:00Z' and checked_by is null from public.items
           where id = 'e0000000-0000-4000-8000-000000000031'),
  'checked_by of another household''s member becomes null on import');

select is(public.import_checklists(jsonb_build_array(
    tests.list_json('cb000000-0000-4000-8000-000000000001', 'Bと同じID'))),
  '{"imported":0,"skipped":1}'::jsonb, 'a list id used by another household is skipped silently');

select throws_ok($$
  select public.import_checklists(jsonb_build_array(
    tests.list_json('c0000000-0000-4000-8000-000000000024', '正しい', jsonb_build_array(
      tests.item_json('e0000000-0000-4000-8000-000000000041', 'ok'))),
    tests.list_json('c0000000-0000-4000-8000-000000000025', '持ち物が不正', jsonb_build_array(
      tests.item_json('e0000000-0000-4000-8000-000000000042', 'ng', 1000, 100)))))
$$, '23514', null, 'import with an invalid item fails');
select is(tests.list_names(), array['保育園', '旅行', '習い事'], '... and nothing of that import is added');
select is((select count(*) from public.items where id = 'e0000000-0000-4000-8000-000000000041'), 0::bigint,
  '... not even the items of the valid list');

reset role;
select ok((select name = 'Bのリスト' from public.checklists where id = 'cb000000-0000-4000-8000-000000000001')
          and (select household_id = tests.household_id('b0000000-0000-4000-8000-000000000001')
               from public.checklists where id = 'cb000000-0000-4000-8000-000000000001'),
  'household B''s list is untouched by A''s import');

select * from finish();
rollback;
