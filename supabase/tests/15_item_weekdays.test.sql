-- 20261208001500_item_weekdays.sql: items.weekdays, and the write RPCs carry it. save_checklist keeps the
-- stored weekdays when an item payload has no 'weekdays' key (an old app). design.md 5.9
begin;
create extension if not exists pgtap with schema extensions;

-- ===== test helpers (rolled back with the transaction) =====
create schema tests;
grant usage on schema tests to anon, authenticated;
create function tests.create_user(p_id uuid) returns uuid
language sql security definer set search_path = ''
as $$ insert into auth.users (id, email) values (p_id, p_id::text || '@example.test') returning id $$;
create function tests.list_json(p_id uuid, p_name text, p_items jsonb default '[]') returns jsonb
language sql immutable
as $$
  select jsonb_build_object('id', p_id, 'name', p_name, 'last_reset_at', null, 'last_reset_by', null,
    'created_at', '2026-12-08T00:00:00Z', 'updated_at', '2026-12-08T00:00:00Z', 'items', p_items)
$$;
-- an item as the new app sends it (with 'icon' and 'weekdays'; p_weekdays is a JSON array or JSON null)
create function tests.item_json(p_id uuid, p_name text, p_weekdays jsonb, p_sort_order float8 default 1000)
returns jsonb
language sql immutable
as $$
  select jsonb_build_object('id', p_id, 'name', p_name, 'quantity', 1, 'sort_order', p_sort_order,
    'checked_at', null, 'checked_by', null, 'icon', null, 'weekdays', p_weekdays,
    'created_at', '2026-12-08T00:00:00Z', 'updated_at', '2026-12-08T00:00:00Z')
$$;
-- an item as the app before weekdays sends it (icon, but no 'weekdays' key)
create function tests.old_item_json(p_id uuid, p_name text, p_sort_order float8 default 1000) returns jsonb
language sql immutable
as $$ select tests.item_json(p_id, p_name, 'null'::jsonb, p_sort_order) - 'weekdays' $$;
-- the stored weekdays (read past RLS)
create function tests.weekdays_of(p_id uuid) returns smallint[]
language sql security definer set search_path = ''
as $$ select weekdays from public.items where id = p_id $$;

-- a1: household A, b1: household B
do $$ begin
  perform tests.create_user('a0000000-0000-4000-8000-000000000001');
  perform tests.create_user('b0000000-0000-4000-8000-000000000001');
end $$;
set local role authenticated;
set local request.jwt.claims = '{"sub":"b0000000-0000-4000-8000-000000000001","role":"authenticated"}';
do $$ begin
  perform public.create_household('B');
  perform public.save_checklist('upsert', tests.list_json('cb000000-0000-4000-8000-000000000001', 'Bのリスト'),
    jsonb_build_array(tests.item_json('eb000000-0000-4000-8000-000000000001', 'Bのシーツ', '[5]')), '{}');
end $$;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}';
do $$ begin perform public.create_household('パパ'); end $$;
reset role;

select plan(29);

-- ===== schema =====
select has_column('public', 'items', 'weekdays', 'items.weekdays exists');
select col_type_is('public', 'items', 'weekdays', 'smallint[]', 'items.weekdays is smallint[]');
select col_is_null('public', 'items', 'weekdays', 'items.weekdays is nullable');
select col_hasnt_default('public', 'items', 'weekdays', 'items.weekdays has no default');
select ok(exists (select 1 from pg_constraint where conrelid = 'public.items'::regclass
                  and conname = 'items_weekdays_range' and contype = 'c'),
  'items has the check constraint items_weekdays_range');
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
  select public.save_checklist('upsert', tests.list_json('ca000000-0000-4000-8000-000000000001', '保育園'),
    jsonb_build_array(
      tests.item_json('ea000000-0000-4000-8000-000000000001', 'シーツ', '[1, 4]', 1000),
      tests.item_json('ea000000-0000-4000-8000-000000000002', '連絡帳', 'null', 2000),
      tests.old_item_json('ea000000-0000-4000-8000-000000000003', '上履き', 3000)),
    '{}')
$$, 'a new list with items with weekdays, with weekdays null, and without a weekdays key');
select is(tests.weekdays_of('ea000000-0000-4000-8000-000000000001'), '{1,4}'::smallint[],
  'new item: the weekdays are stored');
select is(tests.weekdays_of('ea000000-0000-4000-8000-000000000002'), null, 'new item with weekdays null: null');
select is(tests.weekdays_of('ea000000-0000-4000-8000-000000000003'), null, 'new item without a weekdays key: null');

select lives_ok($$
  select public.save_checklist('items_only', tests.list_json('ca000000-0000-4000-8000-000000000001', 'x'),
    jsonb_build_array(tests.item_json('ea000000-0000-4000-8000-000000000003', '上履き', '[5]', 3000)), '{}')
$$, 'set weekdays on an existing item');
select is(tests.weekdays_of('ea000000-0000-4000-8000-000000000003'), '{5}'::smallint[], '... the weekdays are updated');

select lives_ok($$
  select public.save_checklist('items_only', tests.list_json('ca000000-0000-4000-8000-000000000001', 'x'),
    jsonb_build_array(tests.old_item_json('ea000000-0000-4000-8000-000000000001', 'お昼寝シーツ', 1000)), '{}')
$$, 'an old app renames シーツ (no weekdays key)');
select ok((select name = 'お昼寝シーツ' and weekdays = '{1,4}'::smallint[] from public.items
           where id = 'ea000000-0000-4000-8000-000000000001'),
  'payload without a weekdays key: the other fields are saved and the stored weekdays are kept');

select lives_ok($$
  select public.save_checklist('update', tests.list_json('ca000000-0000-4000-8000-000000000001', '保育園（月）'),
    jsonb_build_array(
      tests.item_json('ea000000-0000-4000-8000-000000000001', 'お昼寝シーツ', 'null', 1000),
      tests.old_item_json('ea000000-0000-4000-8000-000000000003', '上履き', 3000)), '{}')
$$, 'one item sets weekdays null (every day), another has no weekdays key (same call)');
select is(tests.weekdays_of('ea000000-0000-4000-8000-000000000001'), null, 'an explicit null makes it every day');
select is(tests.weekdays_of('ea000000-0000-4000-8000-000000000003'), '{5}'::smallint[],
  '... while the item without the key keeps its weekdays');

select throws_ok($$
  select public.save_checklist('items_only', tests.list_json('ca000000-0000-4000-8000-000000000001', 'x'),
    jsonb_build_array(tests.item_json('ea000000-0000-4000-8000-000000000002', '連絡帳', '[7]', 2000)), '{}')
$$, '23514', null, 'a weekday out of 0-6 is refused');
select throws_ok($$
  select public.save_checklist('items_only', tests.list_json('ca000000-0000-4000-8000-000000000001', 'x'),
    jsonb_build_array(tests.item_json('ea000000-0000-4000-8000-000000000002', '連絡帳', '[]', 2000)), '{}')
$$, '23514', null, 'an empty weekdays array is refused (every day is null)');
select throws_ok($$
  select public.save_checklist('items_only', tests.list_json('ca000000-0000-4000-8000-000000000001', 'x'),
    jsonb_build_array(tests.item_json('ea000000-0000-4000-8000-000000000002', '連絡帳', '[1, null]', 2000)), '{}')
$$, '23514', null, 'a null weekday is refused');
select throws_ok($$
  select public.save_checklist('items_only', tests.list_json('ca000000-0000-4000-8000-000000000001', 'x'),
    jsonb_build_array(tests.item_json('ea000000-0000-4000-8000-000000000002', '連絡帳', '[0,1,2,3,4,5,6,0]', 2000)), '{}')
$$, '23514', null, 'more than 7 weekdays are refused');

-- ===== replace_all_checklists / import_checklists =====
select lives_ok($$
  select public.replace_all_checklists(jsonb_build_array(
    tests.list_json('ca000000-0000-4000-8000-000000000002', '旅行', jsonb_build_array(
      tests.item_json('ea000000-0000-4000-8000-000000000011', '水着', '[3]'),
      tests.old_item_json('ea000000-0000-4000-8000-000000000012', '帽子', 2000)))))
$$, 'replace_all_checklists with weekdays and an item without the key');
select ok(tests.weekdays_of('ea000000-0000-4000-8000-000000000011') = '{3}'::smallint[]
          and tests.weekdays_of('ea000000-0000-4000-8000-000000000012') is null,
  'replace_all_checklists carries the weekdays (no key: null)');

select is(public.import_checklists(jsonb_build_array(
    tests.list_json('ca000000-0000-4000-8000-000000000003', 'ローカル', jsonb_build_array(
      tests.item_json('ea000000-0000-4000-8000-000000000021', '体操服', '[2, 5]'))))) ->> 'imported', '1',
  'import_checklists imports a list with weekdays');
select is(tests.weekdays_of('ea000000-0000-4000-8000-000000000021'), '{2,5}'::smallint[],
  'import_checklists carries the weekdays');

-- ===== RLS unchanged =====
select results_eq($$ select weekdays from public.items order by weekdays nulls first $$,
  $$ values (null::smallint[]), ('{2,5}'::smallint[]), ('{3}'::smallint[]) $$,
  'A sees only the weekdays of its own household');
reset role;
select is(tests.weekdays_of('eb000000-0000-4000-8000-000000000001'), '{5}'::smallint[],
  'household B''s weekdays are untouched');
select ok(exists (select 1 from public.items where id = 'eb000000-0000-4000-8000-000000000001' and icon is null),
  'household B''s other columns are untouched');

select * from finish();
rollback;
