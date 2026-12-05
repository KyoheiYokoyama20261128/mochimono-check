-- 20261209001600_item_only_on.sql: items.only_on, and the write RPCs carry it. save_checklist keeps the
-- stored only_on when an item payload has no 'only_on' key (an old app), but clears it when that old app sets
-- weekdays. weekdays and only_on are never both set. design.md 5.10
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
    'created_at', '2026-12-09T00:00:00Z', 'updated_at', '2026-12-09T00:00:00Z', 'items', p_items)
$$;
-- an item as the new app sends it (with 'icon', 'weekdays' and 'only_on'; JSON values or JSON null)
create function tests.item_json(p_id uuid, p_name text, p_weekdays jsonb, p_only_on jsonb,
                                p_sort_order float8 default 1000)
returns jsonb
language sql immutable
as $$
  select jsonb_build_object('id', p_id, 'name', p_name, 'quantity', 1, 'sort_order', p_sort_order,
    'checked_at', null, 'checked_by', null, 'icon', null, 'weekdays', p_weekdays, 'only_on', p_only_on,
    'created_at', '2026-12-09T00:00:00Z', 'updated_at', '2026-12-09T00:00:00Z')
$$;
-- an item as the app before only_on sends it (weekdays, but no 'only_on' key)
create function tests.weekday_app_item_json(p_id uuid, p_name text, p_weekdays jsonb, p_sort_order float8 default 1000)
returns jsonb
language sql immutable
as $$ select tests.item_json(p_id, p_name, p_weekdays, 'null'::jsonb, p_sort_order) - 'only_on' $$;
-- an item as the app before weekdays sends it (no 'weekdays' and no 'only_on' key)
create function tests.icon_app_item_json(p_id uuid, p_name text, p_sort_order float8 default 1000) returns jsonb
language sql immutable
as $$ select tests.item_json(p_id, p_name, 'null'::jsonb, 'null'::jsonb, p_sort_order) - 'weekdays' - 'only_on' $$;
-- the stored only_on (read past RLS)
create function tests.only_on_of(p_id uuid) returns date
language sql security definer set search_path = ''
as $$ select only_on from public.items where id = p_id $$;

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
    jsonb_build_array(tests.item_json('eb000000-0000-4000-8000-000000000001', 'Bのお弁当', 'null', '"2026-12-12"')),
    '{}');
end $$;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}';
do $$ begin perform public.create_household('パパ'); end $$;
reset role;

select plan(30);

-- ===== schema =====
select has_column('public', 'items', 'only_on', 'items.only_on exists');
select col_type_is('public', 'items', 'only_on', 'date', 'items.only_on is date');
select col_is_null('public', 'items', 'only_on', 'items.only_on is nullable');
select col_hasnt_default('public', 'items', 'only_on', 'items.only_on has no default');
select ok(exists (select 1 from pg_constraint where conrelid = 'public.items'::regclass
                  and conname = 'items_schedule_exclusive' and contype = 'c'),
  'items has the check constraint items_schedule_exclusive');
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
      tests.item_json('ea000000-0000-4000-8000-000000000001', 'お弁当', 'null', '"2026-12-10"', 1000),
      tests.item_json('ea000000-0000-4000-8000-000000000002', 'シーツ', '[1]', 'null', 2000),
      tests.weekday_app_item_json('ea000000-0000-4000-8000-000000000003', '連絡帳', 'null', 3000),
      tests.icon_app_item_json('ea000000-0000-4000-8000-000000000004', '上履き', 4000)),
    '{}')
$$, 'a new list with a dated item, a weekday item, and items without an only_on key');
select is(tests.only_on_of('ea000000-0000-4000-8000-000000000001'), '2026-12-10'::date,
  'new item: the date is stored');
select is(tests.only_on_of('ea000000-0000-4000-8000-000000000002'), null, 'new item with only_on null: null');
select ok(tests.only_on_of('ea000000-0000-4000-8000-000000000003') is null
          and tests.only_on_of('ea000000-0000-4000-8000-000000000004') is null,
  'new items without an only_on key: null');

select lives_ok($$
  select public.save_checklist('items_only', tests.list_json('ca000000-0000-4000-8000-000000000001', 'x'),
    jsonb_build_array(tests.item_json('ea000000-0000-4000-8000-000000000003', '連絡帳', 'null', '"2026-12-11"', 3000)),
    '{}')
$$, 'set a date on an existing item');
select is(tests.only_on_of('ea000000-0000-4000-8000-000000000003'), '2026-12-11'::date, '... the date is updated');

select lives_ok($$
  select public.save_checklist('items_only', tests.list_json('ca000000-0000-4000-8000-000000000001', 'x'),
    jsonb_build_array(tests.weekday_app_item_json('ea000000-0000-4000-8000-000000000001', 'お弁当箱', 'null', 1000)),
    '{}')
$$, 'an app before only_on renames お弁当 (weekdays null, no only_on key)');
select ok((select name = 'お弁当箱' and only_on = '2026-12-10'::date and weekdays is null from public.items
           where id = 'ea000000-0000-4000-8000-000000000001'),
  'payload without an only_on key: the other fields are saved and the stored date is kept');

select lives_ok($$
  select public.save_checklist('items_only', tests.list_json('ca000000-0000-4000-8000-000000000001', 'x'),
    jsonb_build_array(tests.icon_app_item_json('ea000000-0000-4000-8000-000000000001', 'おべんとう', 1000)),
    '{}')
$$, 'an app before weekdays renames it (no weekdays and no only_on key)');
select ok((select name = 'おべんとう' and only_on = '2026-12-10'::date from public.items
           where id = 'ea000000-0000-4000-8000-000000000001'),
  '... the stored date is kept');

select lives_ok($$
  select public.save_checklist('items_only', tests.list_json('ca000000-0000-4000-8000-000000000001', 'x'),
    jsonb_build_array(tests.weekday_app_item_json('ea000000-0000-4000-8000-000000000003', '連絡帳', '[3]', 3000)),
    '{}')
$$, 'an app before only_on sets weekdays on a dated item');
select ok((select only_on is null and weekdays = '{3}'::smallint[] from public.items
           where id = 'ea000000-0000-4000-8000-000000000003'),
  '... the date is cleared and the weekdays are saved (no check violation)');

select lives_ok($$
  select public.save_checklist('update', tests.list_json('ca000000-0000-4000-8000-000000000001', '保育園（水）'),
    jsonb_build_array(
      tests.item_json('ea000000-0000-4000-8000-000000000001', 'おべんとう', 'null', 'null', 1000),
      tests.item_json('ea000000-0000-4000-8000-000000000004', '上履き', 'null', '"2026-12-12"', 4000)), '{}')
$$, 'one item sets only_on null (every day), another gets a date (same call)');
select is(tests.only_on_of('ea000000-0000-4000-8000-000000000001'), null, 'an explicit null clears the date');
select is(tests.only_on_of('ea000000-0000-4000-8000-000000000004'), '2026-12-12'::date,
  '... while the other item gets its date');

select throws_ok($$
  select public.save_checklist('items_only', tests.list_json('ca000000-0000-4000-8000-000000000001', 'x'),
    jsonb_build_array(tests.item_json('ea000000-0000-4000-8000-000000000002', 'シーツ', '[1]', '"2026-12-10"', 2000)),
    '{}')
$$, '23514', null, 'weekdays and a date together are refused');
select throws_ok($$
  select public.save_checklist('items_only', tests.list_json('ca000000-0000-4000-8000-000000000001', 'x'),
    jsonb_build_array(tests.item_json('ea000000-0000-4000-8000-000000000002', 'シーツ', 'null', '"2026-02-30"', 2000)),
    '{}')
$$, '22008', null, 'a date that does not exist is refused');

-- ===== replace_all_checklists / import_checklists =====
select lives_ok($$
  select public.replace_all_checklists(jsonb_build_array(
    tests.list_json('ca000000-0000-4000-8000-000000000002', '遠足', jsonb_build_array(
      tests.item_json('ea000000-0000-4000-8000-000000000011', '水筒', 'null', '"2026-12-15"'),
      tests.weekday_app_item_json('ea000000-0000-4000-8000-000000000012', '帽子', '[2]', 2000)))))
$$, 'replace_all_checklists with a date and an item without the key');
select ok(tests.only_on_of('ea000000-0000-4000-8000-000000000011') = '2026-12-15'::date
          and tests.only_on_of('ea000000-0000-4000-8000-000000000012') is null,
  'replace_all_checklists carries the date (no key: null)');

select is(public.import_checklists(jsonb_build_array(
    tests.list_json('ca000000-0000-4000-8000-000000000003', 'ローカル', jsonb_build_array(
      tests.item_json('ea000000-0000-4000-8000-000000000021', '絵の具', 'null', '"2026-12-16"'))))) ->> 'imported', '1',
  'import_checklists imports a list with a dated item');
select is(tests.only_on_of('ea000000-0000-4000-8000-000000000021'), '2026-12-16'::date,
  'import_checklists carries the date');

-- ===== RLS unchanged =====
select results_eq($$ select only_on from public.items order by only_on nulls first $$,
  $$ values (null::date), ('2026-12-15'::date), ('2026-12-16'::date) $$,
  'A sees only the dates of its own household');
reset role;
select is(tests.only_on_of('eb000000-0000-4000-8000-000000000001'), '2026-12-12'::date,
  'household B''s date is untouched');

select * from finish();
rollback;
