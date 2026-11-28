-- save_checklist: the three modes, atomicity, row-level last-writer-wins, checked_by / last_reset_by
-- of members outside the household. design.md 9.4 / 9.14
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
  p_id uuid, p_name text, p_sort_order float8 default 1000, p_quantity int default 1,
  p_checked_at timestamptz default null, p_checked_by uuid default null,
  p_updated_at timestamptz default '2026-11-28T00:00:00Z'
) returns jsonb
language sql immutable
as $$
  select jsonb_build_object('id', p_id, 'name', p_name, 'quantity', p_quantity, 'sort_order', p_sort_order,
    'checked_at', p_checked_at, 'checked_by', p_checked_by,
    'created_at', '2026-11-28T00:00:00Z', 'updated_at', p_updated_at)
$$;

-- a1 / a2: household A, b: household B
do $$ begin
  perform tests.create_user('a0000000-0000-4000-8000-000000000001');
  perform tests.create_user('a0000000-0000-4000-8000-000000000002');
  perform tests.create_user('b0000000-0000-4000-8000-000000000001');
end $$;
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}';
do $$ begin perform public.create_household('パパ'); perform public.create_invite(); end $$;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000002","role":"authenticated"}';
do $$ begin perform public.join_household(tests.invite_code('a0000000-0000-4000-8000-000000000001'), 'ママ'); end $$;
set local request.jwt.claims = '{"sub":"b0000000-0000-4000-8000-000000000001","role":"authenticated"}';
do $$ begin perform public.create_household('B'); end $$;

select plan(52);

-- Lists: L1 = c...01, L2 = c...02. Items: i...01..
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}';

-- ================= upsert =================
select lives_ok($$
  select public.save_checklist('upsert',
    tests.list_json('c0000000-0000-4000-8000-000000000001', '保育園', '2026-11-28T01:00:00Z')
      || jsonb_build_object('household_id', tests.household_id('b0000000-0000-4000-8000-000000000001')),
    jsonb_build_array(
      tests.item_json('e0000000-0000-4000-8000-000000000001', 'タオル', 1000, 1,
                      '2026-11-28T07:30:00Z', tests.member_id('a0000000-0000-4000-8000-000000000001')),
      tests.item_json('e0000000-0000-4000-8000-000000000002', '着替え', 2000, 3)),
    '{}')
$$, 'upsert a new list with 2 items');
select is((select household_id from public.checklists where id = 'c0000000-0000-4000-8000-000000000001'),
  tests.household_id('a0000000-0000-4000-8000-000000000001'),
  'the list goes into the caller''s household (household_id in the payload is ignored)');
select ok((select name = '保育園' and created_at = '2026-11-28T00:00:00Z' and updated_at = '2026-11-28T01:00:00Z'
             and last_reset_at is null and last_reset_by is null
           from public.checklists where id = 'c0000000-0000-4000-8000-000000000001'),
  'list columns are stored as sent (created_at / updated_at are the client''s values)');
select results_eq(
  $$ select id, household_id, checklist_id, name, quantity, sort_order, checked_at, checked_by
     from public.items order by sort_order $$,
  $$ values
     ('e0000000-0000-4000-8000-000000000001'::uuid, tests.household_id('a0000000-0000-4000-8000-000000000001'),
      'c0000000-0000-4000-8000-000000000001'::uuid, 'タオル'::text, 1, 1000::float8,
      '2026-11-28T07:30:00Z'::timestamptz, tests.member_id('a0000000-0000-4000-8000-000000000001')),
     ('e0000000-0000-4000-8000-000000000002'::uuid, tests.household_id('a0000000-0000-4000-8000-000000000001'),
      'c0000000-0000-4000-8000-000000000001'::uuid, '着替え'::text, 3, 2000::float8,
      null::timestamptz, null::uuid) $$,
  'items are stored with the household and list of the call');
select lives_ok($$
  select public.save_checklist('upsert',
    tests.list_json('c0000000-0000-4000-8000-000000000001', '保育園', '2026-11-28T01:00:00Z'),
    jsonb_build_array(tests.item_json('e0000000-0000-4000-8000-000000000002', '着替え', 2000, 3)), '{}')
$$, 'upsert the same list again (resend)');
select is((select count(*) from public.checklists), 1::bigint, 'resending upsert does not duplicate the list');
select is((select count(*) from public.items), 2::bigint, 'resending upsert does not duplicate items');
select lives_ok($$
  select public.save_checklist('upsert',
    tests.list_json('c0000000-0000-4000-8000-000000000001', '保育園（月）', '2026-11-28T02:00:00Z'), '[]', '{}')
$$, 'upsert with a new name');
select ok((select name = '保育園（月）' and updated_at = '2026-11-28T02:00:00Z' from public.checklists),
  'upsert updates an existing list of the household');

-- ================= update =================
select lives_ok($$
  select public.save_checklist('update',
    tests.list_json('c0000000-0000-4000-8000-000000000001', '保育園', '2026-11-28T03:00:00Z',
                    '2026-11-28T06:50:00Z', tests.member_id('a0000000-0000-4000-8000-000000000001')),
    '[]', '{}')
$$, 'update the list row (reset by パパ, the caller)');
select ok((select name = '保育園' and updated_at = '2026-11-28T03:00:00Z' and last_reset_at = '2026-11-28T06:50:00Z'
             and last_reset_by = tests.member_id('a0000000-0000-4000-8000-000000000001')
           from public.checklists where id = 'c0000000-0000-4000-8000-000000000001'),
  'update stores name / updated_at / last_reset_at / last_reset_by');
select is((select checked_at from public.items where id = 'e0000000-0000-4000-8000-000000000001'),
  '2026-11-28T07:30:00Z'::timestamptz, 'a reset does not rewrite the items');
select throws_ok($$
  select public.save_checklist('update', tests.list_json('c0000000-0000-4000-8000-0000000000ff', '無い'),
    jsonb_build_array(tests.item_json('e0000000-0000-4000-8000-0000000000ff', 'x')), '{}')
$$, 'P0001', 'checklist_not_found', 'update of a list that does not exist: checklist_not_found');
select ok(not exists (select 1 from public.checklists where id = 'c0000000-0000-4000-8000-0000000000ff')
          and not exists (select 1 from public.items where id = 'e0000000-0000-4000-8000-0000000000ff'),
  '... and creates neither the list nor the item');

-- ================= items_only =================
select lives_ok($$
  select public.save_checklist('items_only', tests.list_json('c0000000-0000-4000-8000-000000000001', 'ignored'),
    jsonb_build_array(tests.item_json('e0000000-0000-4000-8000-000000000003', '水筒', 3000)),
    array['e0000000-0000-4000-8000-000000000002'::uuid])
$$, 'items_only: add one item and delete another in one call');
select is((select array_agg(name order by sort_order) from public.items), array['タオル', '水筒'],
  'the item was added and the other deleted');
select is((select name from public.checklists where id = 'c0000000-0000-4000-8000-000000000001'), '保育園',
  'items_only does not touch the list row');
select throws_ok($$
  select public.save_checklist('items_only', tests.list_json('c0000000-0000-4000-8000-0000000000ff', 'x'),
    jsonb_build_array(tests.item_json('e0000000-0000-4000-8000-0000000000ff', 'x')), '{}')
$$, 'P0001', 'checklist_not_found', 'items_only on a list that does not exist: checklist_not_found');

-- ================= payload errors =================
select throws_ok($$ select public.save_checklist('insert', tests.list_json('c0000000-0000-4000-8000-000000000001', 'x'), '[]', '{}') $$,
  'P0001', 'invalid_payload', 'unknown mode: invalid_payload');
select throws_ok($$ select public.save_checklist('upsert', '{"name":"x"}', '[]', '{}') $$,
  'P0001', 'invalid_payload', 'missing id: invalid_payload');
select throws_ok($$ select public.save_checklist('upsert', null, '[]', '{}') $$,
  'P0001', 'invalid_payload', 'null checklist: invalid_payload');
select lives_ok($$ select public.save_checklist('items_only', tests.list_json('c0000000-0000-4000-8000-000000000001', 'x'), null, null) $$,
  'null item arrays are treated as empty');

-- ================= atomicity (CHECK violations roll back everything) =================
select throws_ok($$
  select public.save_checklist('update',
    tests.list_json('c0000000-0000-4000-8000-000000000001', '名前を変えた', '2026-11-28T04:00:00Z'),
    jsonb_build_array(tests.item_json('e0000000-0000-4000-8000-000000000004', '帽子', 4000),
                      tests.item_json('e0000000-0000-4000-8000-000000000005', '多すぎ', 5000, 100)),
    array['e0000000-0000-4000-8000-000000000001'::uuid])
$$, '23514', null, 'quantity 100 violates the CHECK constraint');
select ok((select name = '保育園' and updated_at = '2026-11-28T03:00:00Z' from public.checklists
           where id = 'c0000000-0000-4000-8000-000000000001'),
  '... the list row update is rolled back');
select is((select array_agg(name order by sort_order) from public.items), array['タオル', '水筒'],
  '... and so are the item insert and delete');
select throws_ok($$
  select public.save_checklist('update', tests.list_json('c0000000-0000-4000-8000-000000000001',
    'あいうえおかきくけこあいうえおかきくけこあいうえおかきくけこさ'), '[]', '{}')
$$, '23514', null, 'list name of 31 characters is refused');
select throws_ok($$
  select public.save_checklist('items_only', tests.list_json('c0000000-0000-4000-8000-000000000001', 'x'),
    jsonb_build_array(tests.item_json('e0000000-0000-4000-8000-000000000006', '', 6000)), '{}')
$$, '23514', null, 'empty item name is refused');
select throws_ok($$
  select public.save_checklist('items_only', tests.list_json('c0000000-0000-4000-8000-000000000001', 'x'),
    jsonb_build_array(tests.item_json('e0000000-0000-4000-8000-000000000006', 'x', 'Infinity')), '{}')
$$, '23514', null, 'sort_order Infinity is refused');
select throws_ok($$
  select public.save_checklist('items_only', tests.list_json('c0000000-0000-4000-8000-000000000001', 'x'),
    jsonb_build_array(tests.item_json('e0000000-0000-4000-8000-000000000006', 'x', 'NaN')), '{}')
$$, '23514', null, 'sort_order NaN is refused');
select throws_ok($$
  select public.save_checklist('items_only', tests.list_json('c0000000-0000-4000-8000-000000000001', 'x'),
    jsonb_build_array(tests.item_json('e0000000-0000-4000-8000-000000000006', 'x', 6000, 1, null,
      tests.member_id('a0000000-0000-4000-8000-000000000001'))), '{}')
$$, '23514', null, 'checked_by without checked_at is refused');

-- ================= row-level last-writer-wins =================
-- ママ checks 水筒; then パパ, whose screen still shows it unchecked, renames タオル only
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000002","role":"authenticated"}';
select lives_ok($$
  select public.save_checklist('items_only', tests.list_json('c0000000-0000-4000-8000-000000000001', 'x'),
    jsonb_build_array(tests.item_json('e0000000-0000-4000-8000-000000000003', '水筒', 3000, 1,
      '2026-11-28T07:40:00Z', tests.member_id('a0000000-0000-4000-8000-000000000002'))), '{}')
$$, 'ママ checks 水筒');
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}';
select lives_ok($$
  select public.save_checklist('items_only', tests.list_json('c0000000-0000-4000-8000-000000000001', 'x'),
    jsonb_build_array(tests.item_json('e0000000-0000-4000-8000-000000000001', 'バスタオル', 1000, 1,
      '2026-11-28T07:30:00Z', tests.member_id('a0000000-0000-4000-8000-000000000002'), '2026-11-28T07:45:00Z')), '{}')
$$, 'パパ saves only his change to タオル');
select ok((select checked_at = '2026-11-28T07:40:00Z'
             and checked_by = tests.member_id('a0000000-0000-4000-8000-000000000002')
           from public.items where id = 'e0000000-0000-4000-8000-000000000003'),
  'the partner''s check on another item survives');
select is((select name from public.items where id = 'e0000000-0000-4000-8000-000000000001'), 'バスタオル',
  'and パパ''s change is saved');
-- ママ deletes 水筒 while パパ unchecks it: the later write (パパ's upsert) brings it back
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000002","role":"authenticated"}';
select lives_ok($$
  select public.save_checklist('update',
    tests.list_json('c0000000-0000-4000-8000-000000000001', '保育園', '2026-11-28T08:00:00Z'),
    '[]', array['e0000000-0000-4000-8000-000000000003'::uuid])
$$, 'ママ deletes 水筒');
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}';
select lives_ok($$
  select public.save_checklist('items_only', tests.list_json('c0000000-0000-4000-8000-000000000001', 'x'),
    jsonb_build_array(tests.item_json('e0000000-0000-4000-8000-000000000003', '水筒', 3000)), '{}')
$$, 'パパ, unaware, unchecks 水筒');
select is((select checked_at from public.items where id = 'e0000000-0000-4000-8000-000000000003'), null,
  'an item deleted by the partner comes back with the later write (row-level last-writer-wins)');

-- ================= ids belonging to another list =================
select lives_ok($$
  select public.save_checklist('upsert', tests.list_json('c0000000-0000-4000-8000-000000000002', '習い事'),
    jsonb_build_array(tests.item_json('e0000000-0000-4000-8000-000000000021', '月謝袋')), '{}')
$$, 'create list L2 with one item');
select lives_ok($$
  select public.save_checklist('items_only', tests.list_json('c0000000-0000-4000-8000-000000000001', 'x'),
    jsonb_build_array(tests.item_json('e0000000-0000-4000-8000-000000000021', '奪う')),
    array['e0000000-0000-4000-8000-000000000021'::uuid])
$$, 'save L1 with the id of an L2 item in both arrays');
select ok((select checklist_id = 'c0000000-0000-4000-8000-000000000002' and name = '月謝袋'
           from public.items where id = 'e0000000-0000-4000-8000-000000000021'),
  'the L2 item is neither deleted nor moved nor renamed');

-- ================= checked_by / last_reset_by of non-members =================
select lives_ok($$
  select public.save_checklist('update',
    tests.list_json('c0000000-0000-4000-8000-000000000002', '習い事', '2026-11-28T09:00:00Z',
                    '2026-11-28T09:00:00Z', tests.member_id('b0000000-0000-4000-8000-000000000001')),
    jsonb_build_array(
      tests.item_json('e0000000-0000-4000-8000-000000000022', 'B', 2000, 1, '2026-11-28T09:10:00Z',
                      tests.member_id('b0000000-0000-4000-8000-000000000001')),
      tests.item_json('e0000000-0000-4000-8000-000000000023', '不明', 3000, 1, '2026-11-28T09:20:00Z',
                      'f0000000-0000-4000-8000-000000000000'),
      tests.item_json('e0000000-0000-4000-8000-000000000024', 'ママ', 4000, 1, '2026-11-28T09:30:00Z',
                      tests.member_id('a0000000-0000-4000-8000-000000000002'))),
    '{}')
$$, 'save with checked_by / last_reset_by of another household''s member and an unknown id');
select ok((select last_reset_by is null and last_reset_at = '2026-11-28T09:00:00Z' from public.checklists
           where id = 'c0000000-0000-4000-8000-000000000002'),
  'last_reset_by of another household''s member becomes null (the time is kept)');
select results_eq(
  $$ select name, checked_at, checked_by from public.items
     where id in ('e0000000-0000-4000-8000-000000000022', 'e0000000-0000-4000-8000-000000000023',
                  'e0000000-0000-4000-8000-000000000024') order by sort_order $$,
  $$ values ('B'::text, '2026-11-28T09:10:00Z'::timestamptz, null::uuid),
            ('不明', '2026-11-28T09:20:00Z', null),
            ('ママ', '2026-11-28T09:30:00Z', null) $$,
  'checked_by of a non-member becomes null, and so does another member''s (only the caller is accepted)');
select lives_ok($$
  select public.save_checklist('upsert',
    tests.list_json('c0000000-0000-4000-8000-000000000003', '旅行', '2026-11-28T09:00:00Z',
                    '2026-11-28T09:00:00Z', tests.member_id('b0000000-0000-4000-8000-000000000001')),
    '[]', '{}')
$$, 'upsert a new list with last_reset_by of another household''s member');
select is((select last_reset_by from public.checklists where id = 'c0000000-0000-4000-8000-000000000003'), null,
  '... is stored as null too');

-- a member row removed (e.g. by hand in the Table Editor): their records become "unknown"
reset role;
update public.checklists set last_reset_by = tests.member_id('a0000000-0000-4000-8000-000000000002')
  where id = 'c0000000-0000-4000-8000-000000000002';
update public.items set checked_by = tests.member_id('a0000000-0000-4000-8000-000000000002')
  where id = 'e0000000-0000-4000-8000-000000000024';
delete from public.household_members where user_id = 'a0000000-0000-4000-8000-000000000002';
select ok((select checked_by is null and checked_at = '2026-11-28T09:30:00Z' from public.items
           where id = 'e0000000-0000-4000-8000-000000000024'),
  'deleting a member sets checked_by to null and keeps checked_at');
select ok((select last_reset_by is null and last_reset_at is not null from public.checklists
           where id = 'c0000000-0000-4000-8000-000000000002'),
  'deleting a member sets last_reset_by to null and keeps last_reset_at');

-- ================= list deleted by the partner =================
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}';
select isnt_empty($$ delete from public.checklists where id = 'c0000000-0000-4000-8000-000000000001' returning id $$,
  'the list is deleted through the Data API');
select is((select count(*) from public.items where checklist_id = 'c0000000-0000-4000-8000-000000000001'),
  0::bigint, 'its items are deleted by cascade');
select throws_ok($$
  select public.save_checklist('items_only', tests.list_json('c0000000-0000-4000-8000-000000000001', 'x'),
    jsonb_build_array(tests.item_json('e0000000-0000-4000-8000-000000000001', 'タオル')), '{}')
$$, 'P0001', 'checklist_not_found', 'items_only on the deleted list: checklist_not_found');
select throws_ok($$
  select public.save_checklist('update', tests.list_json('c0000000-0000-4000-8000-000000000001', '保育園'),
    jsonb_build_array(tests.item_json('e0000000-0000-4000-8000-000000000001', 'タオル')), '{}')
$$, 'P0001', 'checklist_not_found', 'update on the deleted list: checklist_not_found');
select ok(not exists (select 1 from public.checklists where id = 'c0000000-0000-4000-8000-000000000001')
          and not exists (select 1 from public.items where id = 'e0000000-0000-4000-8000-000000000001'),
  'the deleted list is not resurrected');
reset role;

select * from finish();
rollback;
