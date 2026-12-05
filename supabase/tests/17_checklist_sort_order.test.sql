-- 20261210001700_checklist_sort_order.sql: checklists.sort_order (the list order on S1, shared by the household),
-- and the write RPCs carry it. save_checklist keeps the stored order when a list payload has no 'sort_order' key
-- (an old app) and puts a new list at the end of the household. replace_all_checklists uses the array order
-- when the key is missing. import_checklists always appends after the household's lists. design.md 5.11
begin;
create extension if not exists pgtap with schema extensions;

-- ===== test helpers (rolled back with the transaction) =====
create schema tests;
grant usage on schema tests to anon, authenticated;
create function tests.create_user(p_id uuid) returns uuid
language sql security definer set search_path = ''
as $$ insert into auth.users (id, email) values (p_id, p_id::text || '@example.test') returning id $$;
-- a list as the app sends it. p_sort_order: the JSON value of 'sort_order' (SQL null: no key, as an old app sends it)
create function tests.list_json(p_id uuid, p_name text, p_sort_order jsonb default null, p_items jsonb default '[]')
returns jsonb
language sql immutable
as $$
  select jsonb_build_object('id', p_id, 'name', p_name, 'last_reset_at', null, 'last_reset_by', null,
    'created_at', '2026-12-10T00:00:00Z', 'updated_at', '2026-12-10T00:00:00Z', 'items', p_items)
    || case when p_sort_order is null then '{}'::jsonb else jsonb_build_object('sort_order', p_sort_order) end
$$;
-- the stored order (read past RLS)
create function tests.sort_of(p_id uuid) returns float8
language sql security definer set search_path = ''
as $$ select sort_order from public.checklists where id = p_id $$;

-- a1: household A, b1: household B (B's list has a large order, which must not count for A)
do $$ begin
  perform tests.create_user('a0000000-0000-4000-8000-000000000001');
  perform tests.create_user('b0000000-0000-4000-8000-000000000001');
end $$;
set local role authenticated;
set local request.jwt.claims = '{"sub":"b0000000-0000-4000-8000-000000000001","role":"authenticated"}';
do $$ begin
  perform public.create_household('B');
  perform public.save_checklist('upsert', tests.list_json('cb000000-0000-4000-8000-000000000001', 'Bのリスト', '99000'),
    '[]', '{}');
end $$;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}';
do $$ begin perform public.create_household('パパ'); end $$;
reset role;

select plan(28);

-- ===== schema =====
select has_column('public', 'checklists', 'sort_order', 'checklists.sort_order exists');
select col_type_is('public', 'checklists', 'sort_order', 'double precision', 'checklists.sort_order is double precision');
select col_not_null('public', 'checklists', 'sort_order', 'checklists.sort_order is not null');
select col_hasnt_default('public', 'checklists', 'sort_order', 'checklists.sort_order has no default');
select ok(exists (select 1 from pg_constraint where conrelid = 'public.checklists'::regclass
                  and conname = 'checklists_sort_order_finite' and contype = 'c'),
  'checklists has the check constraint checklists_sort_order_finite');
select ok((select bool_and(prosecdef) from pg_proc
           where oid in ('public.save_checklist(text, jsonb, jsonb, uuid[])'::regprocedure,
                         'public.replace_all_checklists(jsonb)'::regprocedure,
                         'public.import_checklists(jsonb)'::regprocedure)),
  'the write RPCs are still SECURITY DEFINER');
select ok(not has_function_privilege('anon', 'public.save_checklist(text, jsonb, jsonb, uuid[])', 'execute')
          and has_function_privilege('authenticated', 'public.save_checklist(text, jsonb, jsonb, uuid[])', 'execute')
          and not has_function_privilege('anon', 'public.replace_all_checklists(jsonb)', 'execute')
          and not has_function_privilege('anon', 'public.import_checklists(jsonb)', 'execute'),
  'the write RPCs: anon cannot execute, authenticated can');

-- ===== save_checklist =====
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}';

select lives_ok($$
  select public.save_checklist('upsert', tests.list_json('ca000000-0000-4000-8000-000000000001', '保育園', '1500.5'),
    '[]', '{}')
$$, 'a new list with sort_order');
select is(tests.sort_of('ca000000-0000-4000-8000-000000000001'), 1500.5::float8, '... the order is stored');

select lives_ok($$
  select public.save_checklist('upsert', tests.list_json('ca000000-0000-4000-8000-000000000002', 'スイミング'),
    '[]', '{}')
$$, 'an old app creates a list (no sort_order key)');
select is(tests.sort_of('ca000000-0000-4000-8000-000000000002'), 2500.5::float8,
  '... it goes to the end of the household (max + 1000; the other household is not counted)');

select lives_ok($$
  select public.save_checklist('update', tests.list_json('ca000000-0000-4000-8000-000000000001', '保育園', '-200'),
    '[]', '{}')
$$, 'move a list (update with sort_order)');
select is(tests.sort_of('ca000000-0000-4000-8000-000000000001'), -200::float8, '... the order is updated');

select lives_ok($$
  select public.save_checklist('update', tests.list_json('ca000000-0000-4000-8000-000000000001', '保育園（月）'),
    '[]', '{}')
$$, 'an old app renames the list (no sort_order key)');
select ok((select name = '保育園（月）' and sort_order = -200 from public.checklists
           where id = 'ca000000-0000-4000-8000-000000000001'),
  '... the name is saved and the stored order is kept');

select lives_ok($$
  select public.save_checklist('upsert', tests.list_json('ca000000-0000-4000-8000-000000000002', 'プール', 'null'),
    '[]', '{}')
$$, 'upsert on an existing list with sort_order null');
select ok((select name = 'プール' and sort_order = 2500.5 from public.checklists
           where id = 'ca000000-0000-4000-8000-000000000002'),
  '... null counts as no key: the stored order is kept');

select lives_ok($$
  select public.save_checklist('items_only', tests.list_json('ca000000-0000-4000-8000-000000000002', 'x', '1'),
    '[]', '{}')
$$, 'items_only with a sort_order');
select is(tests.sort_of('ca000000-0000-4000-8000-000000000002'), 2500.5::float8, '... items_only does not touch the order');

select throws_ok($$
  select public.save_checklist('update', tests.list_json('ca000000-0000-4000-8000-000000000001', '保育園', '"Infinity"'),
    '[]', '{}')
$$, '23514', null, 'an infinite order is refused');

-- ===== replace_all_checklists =====
select lives_ok($$
  select public.replace_all_checklists(jsonb_build_array(
    tests.list_json('ca000000-0000-4000-8000-000000000011', '旅行', '300'),
    tests.list_json('ca000000-0000-4000-8000-000000000012', '公園', '100')))
$$, 'replace_all_checklists with sort_order');
select results_eq($$ select name, sort_order from public.checklists order by sort_order $$,
  $$ values ('公園'::text, 100::float8), ('旅行'::text, 300::float8) $$,
  'replace_all_checklists keeps the orders of the backup');

select lives_ok($$
  select public.replace_all_checklists(jsonb_build_array(
    tests.list_json('ca000000-0000-4000-8000-000000000021', '保育園'),
    tests.list_json('ca000000-0000-4000-8000-000000000022', 'スイミング'),
    tests.list_json('ca000000-0000-4000-8000-000000000023', '旅行', 'null')))
$$, 'replace_all_checklists without sort_order (an old app)');
select results_eq($$ select name, sort_order from public.checklists order by sort_order $$,
  $$ values ('保育園'::text, 1000::float8), ('スイミング'::text, 2000::float8), ('旅行'::text, 3000::float8) $$,
  'replace_all_checklists without the key: 1000, 2000, … in the array order');

-- ===== import_checklists =====
select is(public.import_checklists(jsonb_build_array(
    tests.list_json('ca000000-0000-4000-8000-000000000031', 'ローカル1', '5'),
    tests.list_json('ca000000-0000-4000-8000-000000000021', '重なり', '6'),
    tests.list_json('ca000000-0000-4000-8000-000000000032', 'ローカル2'))) ->> 'imported', '2',
  'import_checklists imports the new lists');
select results_eq($$ select name, sort_order from public.checklists order by sort_order $$,
  $$ values ('保育園'::text, 1000::float8), ('スイミング'::text, 2000::float8), ('旅行'::text, 3000::float8),
            ('ローカル1'::text, 4000::float8), ('ローカル2'::text, 6000::float8) $$,
  'import_checklists appends after the household''s lists in the array order (the sent orders are not used)');

-- ===== RLS unchanged =====
select is((select count(*) from public.checklists where sort_order = 99000), 0::bigint,
  'A does not see the order of household B');
reset role;
select is(tests.sort_of('cb000000-0000-4000-8000-000000000001'), 99000::float8, 'household B''s order is untouched');

select * from finish();
rollback;
