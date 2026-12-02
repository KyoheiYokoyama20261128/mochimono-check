-- 20261201000900_info_sources.sql: info_sources / info_entries, RLS and the write RPCs (design-advice.md 2.6)
begin;
create extension if not exists pgtap with schema extensions;

create schema tests;
grant usage on schema tests to anon, authenticated;
create function tests.create_user(p_id uuid) returns uuid
language sql security definer set search_path = ''
as $$ insert into auth.users (id, email) values (p_id, p_id::text || '@example.test') returning id $$;
create function tests.source_json(p_id uuid, p_title text, p_from text default '2026-12', p_to text default '2026-12') returns jsonb
language sql immutable
as $$
  select jsonb_build_object('id', p_id, 'title', p_title, 'method', 'manual', 'file_name', null,
    'period_from', p_from, 'period_to', p_to,
    'created_at', '2026-11-30T00:00:00Z', 'updated_at', '2026-11-30T00:00:00Z')
$$;
create function tests.entry_json(p_id uuid, p_date text, p_content text, p_month text default null) returns jsonb
language sql immutable
as $$
  select jsonb_build_object('id', p_id, 'date', p_date, 'month', p_month, 'heading', '', 'targets', '["さくら組"]'::jsonb,
    'content', p_content, 'created_at', '2026-11-30T00:00:00Z', 'updated_at', '2026-11-30T00:00:00Z')
$$;

-- a1, a2: household A, b1: household B
do $$ begin
  perform tests.create_user('a0000000-0000-4000-8000-000000000001');
  perform tests.create_user('a0000000-0000-4000-8000-000000000002');
  perform tests.create_user('b0000000-0000-4000-8000-000000000001');
end $$;
set local role authenticated;
set local request.jwt.claims = '{"sub":"b0000000-0000-4000-8000-000000000001","role":"authenticated"}';
do $$ begin
  perform public.create_household('B');
  perform public.save_info_source(tests.source_json('5b000000-0000-4000-8000-000000000001', 'Bの資料'),
    jsonb_build_array(tests.entry_json('eb000000-0000-4000-8000-000000000001', '2026-12-02', 'Bの項目')));
end $$;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}';
do $$ begin perform public.create_household('ママ'); end $$;
reset role;
insert into public.household_members (household_id, user_id, display_name)
  select household_id, 'a0000000-0000-4000-8000-000000000002', 'パパ' from public.household_members
  where user_id = 'a0000000-0000-4000-8000-000000000001';

select plan(26);

-- ===== schema =====
select ok((select bool_and(relrowsecurity) from pg_class
           where oid in ('public.info_sources'::regclass, 'public.info_entries'::regclass)),
  'info_sources and info_entries have RLS');
select ok(not has_table_privilege('authenticated', 'public.info_sources', 'insert')
          and not has_table_privilege('authenticated', 'public.info_sources', 'update')
          and not has_table_privilege('authenticated', 'public.info_sources', 'delete')
          and not has_table_privilege('authenticated', 'public.info_entries', 'insert')
          and not has_table_privilege('authenticated', 'public.info_entries', 'delete'),
  'no direct writes to the info tables');
select ok(not has_function_privilege('anon', 'public.save_info_source(jsonb, jsonb)', 'execute')
          and has_function_privilege('authenticated', 'public.save_info_source(jsonb, jsonb)', 'execute')
          and not has_function_privilege('anon', 'public.delete_info_source(uuid)', 'execute'),
  'the info RPCs: anon cannot execute, authenticated can');

set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}';

-- ===== RLS =====
select is((select count(*) from public.info_sources), 0::bigint, 'A cannot read the sources of B');
select is((select count(*) from public.info_entries), 0::bigint, 'A cannot read the entries of B');
select throws_ok($$ insert into public.info_sources (id, household_id, title, method, period_from, period_to, created_at, updated_at)
  select gen_random_uuid(), household_id, 'x', 'manual', '2026-12', '2026-12', now(), now() from public.household_members limit 1 $$,
  '42501', null, 'A cannot insert into info_sources directly');

-- ===== save_info_source =====
select lives_ok($$ select public.save_info_source(tests.source_json('5a000000-0000-4000-8000-000000000001', '12月の園だより'),
  jsonb_build_array(
    tests.entry_json('ea000000-0000-4000-8000-000000000001', '2026-12-02', '上履きを持ち帰ります'),
    tests.entry_json('ea000000-0000-4000-8000-000000000002', null, '避難訓練', '2026-12'),
    tests.entry_json('ea000000-0000-4000-8000-000000000003', null, 'お知らせ'))) $$,
  'A saves a source with entries');
select is((select array_agg(position || ':' || content order by position) from public.info_entries),
  array['0:上履きを持ち帰ります', '1:避難訓練', '2:お知らせ'], 'entries are numbered in the given order');
select is((select targets from public.info_entries where position = 0), array['さくら組'], 'targets are saved');
select is((select created_by = updated_by and created_by is not null from public.info_sources), true,
  'created_by and updated_by are the caller');

-- a2 replaces the source: entries are replaced, created_by is kept
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000002","role":"authenticated"}';
select is((select count(*) from public.info_entries), 3::bigint, 'a2 (same household) reads the entries');
select lives_ok($$ select public.save_info_source(tests.source_json('5a000000-0000-4000-8000-000000000001', '12月の園だより（改）'),
  jsonb_build_array(tests.entry_json('ea000000-0000-4000-8000-000000000004', '2026-12-03', '差し替え'))) $$,
  'a2 replaces the source');
select is((select array_agg(content) from public.info_entries), array['差し替え'], 'the old entries are removed');
select is((select m.display_name from public.info_sources s join public.household_members m on m.id = s.created_by),
  'ママ', 'created_by is kept on replace');
select is((select m.display_name from public.info_sources s join public.household_members m on m.id = s.updated_by),
  'パパ', 'updated_by is the caller');

-- validation (nothing changes on failure)
select throws_ok($$ select public.save_info_source(tests.source_json('5a000000-0000-4000-8000-000000000001', 'x'),
  jsonb_build_array(tests.entry_json('ea000000-0000-4000-8000-000000000005', '2027-01-01', '期間外'))) $$,
  'P0001', 'invalid_payload', 'an entry outside the period is rejected');
select throws_ok($$ select public.save_info_source(tests.source_json('5a000000-0000-4000-8000-000000000001', 'x'),
  jsonb_build_array(tests.entry_json('ea000000-0000-4000-8000-000000000005', null, '期間外の月', '2026-11'))) $$,
  'P0001', 'invalid_payload', 'a month outside the period is rejected');
select throws_ok($$ select public.save_info_source(tests.source_json('5a000000-0000-4000-8000-000000000001', 'x'),
  (select jsonb_agg(tests.entry_json(gen_random_uuid(), null, 'x')) from generate_series(1, 401))) $$,
  'P0001', 'too_many_rows', 'more than 400 entries are rejected');
select throws_ok($$ select public.save_info_source(tests.source_json('5a000000-0000-4000-8000-000000000001', 'x'),
  jsonb_build_array(tests.entry_json('ea000000-0000-4000-8000-000000000005', null, repeat('あ', 301)))) $$,
  'P0001', 'invalid_payload', 'a too long content is rejected');
select is((select array_agg(content) from public.info_entries), array['差し替え'], 'a rejected save changes nothing');

-- another household's source id cannot be used or deleted
select throws_ok($$ select public.save_info_source(tests.source_json('5b000000-0000-4000-8000-000000000001', '乗っ取り'),
  '[]'::jsonb) $$, 'P0001', 'invalid_payload', 'A cannot overwrite the source of B');
select lives_ok($$ select public.delete_info_source('5b000000-0000-4000-8000-000000000001') $$,
  'deleting the source of B does not fail');

-- old sources (period ends more than 13 months ago) are removed on save
select lives_ok($$ select public.save_info_source(tests.source_json('5a000000-0000-4000-8000-000000000009', '昔の資料', '2000-01', '2000-01'), '[]'::jsonb) $$,
  'saves a very old source');
select is((select count(*) from public.info_sources where id = '5a000000-0000-4000-8000-000000000009'), 0::bigint,
  'old sources are removed when saving');

-- ===== delete_info_source =====
select public.delete_info_source('5a000000-0000-4000-8000-000000000001');
reset role;
select is((select count(*) from public.info_entries where source_id = '5a000000-0000-4000-8000-000000000001'),
  0::bigint, 'deleting a source deletes its entries');
select is((select count(*) from public.info_entries where source_id = '5b000000-0000-4000-8000-000000000001'),
  1::bigint, 'the source of B is still there');

select * from finish();
rollback;
