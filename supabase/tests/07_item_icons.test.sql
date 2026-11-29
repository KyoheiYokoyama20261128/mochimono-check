-- 20261129000700_item_icons.sql: items.icon, and the write RPCs carry it. save_checklist keeps the stored
-- icon when an item payload has no 'icon' key (an old app). design.md 5.7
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
    'created_at', '2026-11-29T00:00:00Z', 'updated_at', '2026-11-29T00:00:00Z', 'items', p_items)
$$;
-- an item as the new app sends it (with 'icon')
create function tests.item_json(p_id uuid, p_name text, p_icon text, p_sort_order float8 default 1000) returns jsonb
language sql immutable
as $$
  select jsonb_build_object('id', p_id, 'name', p_name, 'quantity', 1, 'sort_order', p_sort_order,
    'checked_at', null, 'checked_by', null, 'icon', p_icon,
    'created_at', '2026-11-29T00:00:00Z', 'updated_at', '2026-11-29T00:00:00Z')
$$;
-- an item as the old app sends it (no 'icon' key)
create function tests.old_item_json(p_id uuid, p_name text, p_sort_order float8 default 1000) returns jsonb
language sql immutable
as $$ select tests.item_json(p_id, p_name, null, p_sort_order) - 'icon' $$;
-- the stored icon (read past RLS)
create function tests.icon_of(p_id uuid) returns text
language sql security definer set search_path = ''
as $$ select icon from public.items where id = p_id $$;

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
    jsonb_build_array(tests.item_json('eb000000-0000-4000-8000-000000000001', 'Bの靴下', 'socks')), '{}');
end $$;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}';
do $$ begin perform public.create_household('パパ'); end $$;
reset role;

select plan(26);

-- ===== schema =====
select has_column('public', 'items', 'icon', 'items.icon exists');
select col_type_is('public', 'items', 'icon', 'text', 'items.icon is text');
select col_is_null('public', 'items', 'icon', 'items.icon is nullable');
select col_hasnt_default('public', 'items', 'icon', 'items.icon has no default');
select ok(exists (select 1 from pg_constraint where conrelid = 'public.items'::regclass
                  and conname = 'items_icon_format' and contype = 'c'),
  'items has the check constraint items_icon_format');
select ok((select bool_and(prosecdef) from pg_proc
           where oid in ('public.save_checklist(text, jsonb, jsonb, uuid[])'::regprocedure,
                         'public.replace_all_checklists(jsonb)'::regprocedure,
                         'public.import_checklists(jsonb)'::regprocedure)),
  'the write RPCs are still SECURITY DEFINER');
select ok(not has_function_privilege('anon', 'public.save_checklist(text, jsonb, jsonb, uuid[])', 'execute')
          and has_function_privilege('authenticated', 'public.save_checklist(text, jsonb, jsonb, uuid[])', 'execute'),
  'save_checklist: anon cannot execute, authenticated can');

-- ===== save_checklist =====
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}';

select lives_ok($$
  select public.save_checklist('upsert', tests.list_json('ca000000-0000-4000-8000-000000000001', '保育園'),
    jsonb_build_array(
      tests.item_json('ea000000-0000-4000-8000-000000000001', 'Tシャツ', 'tshirt', 1000),
      tests.item_json('ea000000-0000-4000-8000-000000000002', '連絡帳', null, 2000),
      tests.old_item_json('ea000000-0000-4000-8000-000000000003', '上履き', 3000)),
    '{}')
$$, 'a new list with items with an icon, with icon null, and without an icon key');
select is(tests.icon_of('ea000000-0000-4000-8000-000000000001'), 'tshirt', 'new item: the icon is stored');
select is(tests.icon_of('ea000000-0000-4000-8000-000000000002'), null, 'new item with icon null: null');
select is(tests.icon_of('ea000000-0000-4000-8000-000000000003'), null, 'new item without an icon key: null');

select lives_ok($$
  select public.save_checklist('items_only', tests.list_json('ca000000-0000-4000-8000-000000000001', 'x'),
    jsonb_build_array(tests.item_json('ea000000-0000-4000-8000-000000000003', '上履き', 'indoor-shoes', 3000)), '{}')
$$, 'set an icon on an existing item');
select is(tests.icon_of('ea000000-0000-4000-8000-000000000003'), 'indoor-shoes', '... the icon is updated');

select lives_ok($$
  select public.save_checklist('items_only', tests.list_json('ca000000-0000-4000-8000-000000000001', 'x'),
    jsonb_build_array(tests.old_item_json('ea000000-0000-4000-8000-000000000001', 'シャツ', 1000)), '{}')
$$, 'an old app renames Tシャツ (no icon key)');
select ok((select name = 'シャツ' and icon = 'tshirt' from public.items
           where id = 'ea000000-0000-4000-8000-000000000001'),
  'payload without an icon key: the other fields are saved and the stored icon is kept');

select lives_ok($$
  select public.save_checklist('update', tests.list_json('ca000000-0000-4000-8000-000000000001', '保育園（月）'),
    jsonb_build_array(
      tests.item_json('ea000000-0000-4000-8000-000000000001', 'シャツ', null, 1000),
      tests.old_item_json('ea000000-0000-4000-8000-000000000003', '上履き', 3000)), '{}')
$$, 'one item sets icon null, another has no icon key (same call)');
select is(tests.icon_of('ea000000-0000-4000-8000-000000000001'), null, 'an explicit null clears the icon');
select is(tests.icon_of('ea000000-0000-4000-8000-000000000003'), 'indoor-shoes',
  '... while the item without the key keeps its icon');

select throws_ok($$
  select public.save_checklist('items_only', tests.list_json('ca000000-0000-4000-8000-000000000001', 'x'),
    jsonb_build_array(tests.item_json('ea000000-0000-4000-8000-000000000002', '連絡帳', 'Contact Book', 2000)), '{}')
$$, '23514', null, 'an icon in the wrong format is refused');
select throws_ok($$
  select public.save_checklist('items_only', tests.list_json('ca000000-0000-4000-8000-000000000001', 'x'),
    jsonb_build_array(tests.item_json('ea000000-0000-4000-8000-000000000002', '連絡帳', repeat('a', 41), 2000)), '{}')
$$, '23514', null, 'an icon longer than 40 characters is refused');

-- ===== replace_all_checklists / import_checklists =====
select lives_ok($$
  select public.replace_all_checklists(jsonb_build_array(
    tests.list_json('ca000000-0000-4000-8000-000000000002', '旅行', jsonb_build_array(
      tests.item_json('ea000000-0000-4000-8000-000000000011', '水着', 'swimsuit'),
      tests.old_item_json('ea000000-0000-4000-8000-000000000012', '帽子', 2000)))))
$$, 'replace_all_checklists with an icon and an item without the key');
select ok(tests.icon_of('ea000000-0000-4000-8000-000000000011') = 'swimsuit'
          and tests.icon_of('ea000000-0000-4000-8000-000000000012') is null,
  'replace_all_checklists carries the icon (no key: null)');

select is(public.import_checklists(jsonb_build_array(
    tests.list_json('ca000000-0000-4000-8000-000000000003', 'ローカル', jsonb_build_array(
      tests.item_json('ea000000-0000-4000-8000-000000000021', '水筒', 'water-bottle'))))) ->> 'imported', '1',
  'import_checklists imports a list with an icon');
select is(tests.icon_of('ea000000-0000-4000-8000-000000000021'), 'water-bottle', 'import_checklists carries the icon');

-- ===== RLS unchanged =====
select results_eq($$ select icon from public.items order by icon nulls first $$,
  $$ values (null::text), ('swimsuit'::text), ('water-bottle'::text) $$,
  'A sees only the icons of its own household');
reset role;
select is(tests.icon_of('eb000000-0000-4000-8000-000000000001'), 'socks', 'household B''s icon is untouched');

select * from finish();
rollback;
