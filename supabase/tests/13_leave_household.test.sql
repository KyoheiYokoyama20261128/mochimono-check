-- 20261206001300_leave_household.sql: leave_household / remove_household_member (design.md 9.4, Q17)
begin;
create extension if not exists pgtap with schema extensions;

create schema tests;
grant usage on schema tests to anon, authenticated;
create function tests.create_user(p_id uuid) returns uuid
language sql security definer set search_path = ''
as $$ insert into auth.users (id, email) values (p_id, p_id::text || '@example.test') returning id $$;
create function tests.member_id(p_user uuid) returns uuid
language sql security definer set search_path = ''
as $$ select id from public.household_members where user_id = p_user $$;
create function tests.member_count(p_household uuid) returns bigint
language sql security definer set search_path = ''
as $$ select count(*) from public.household_members where household_id = p_household $$;
create function tests.checked_by(p_item uuid) returns uuid
language sql security definer set search_path = ''
as $$ select checked_by from public.items where id = p_item $$;
create function tests.checklist_count(p_household uuid) returns bigint
language sql security definer set search_path = ''
as $$ select count(*) from public.checklists where household_id = p_household $$;
create table tests.kv (k text primary key, v uuid);
grant all on table tests.kv to authenticated;

-- a1, a2, a3: household A    b1: household B (alone)    z: no household
do $$ begin
  perform tests.create_user('a0000000-0000-4000-8000-000000000001');
  perform tests.create_user('a0000000-0000-4000-8000-000000000002');
  perform tests.create_user('a0000000-0000-4000-8000-000000000003');
  perform tests.create_user('b0000000-0000-4000-8000-000000000001');
  perform tests.create_user('f0000000-0000-4000-8000-000000000001');
end $$;

set local role authenticated;
-- A: a1 creates, a2 / a3 join
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}';
insert into tests.kv values ('A', (public.create_household('A1') ->> 'household_id')::uuid);
do $$ declare c text; begin
  c := public.create_invite() ->> 'code';
  set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000002","role":"authenticated"}';
  perform public.join_household(c, 'A2');
  c := public.create_invite() ->> 'code';
  set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000003","role":"authenticated"}';
  perform public.join_household(c, 'A3');
end $$;
-- a2 checks an item of a list of A
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000002","role":"authenticated"}';
select public.save_checklist('upsert',
  jsonb_build_object('id', 'c0000000-0000-4000-8000-000000000001', 'name', 'L', 'last_reset_at', null,
    'last_reset_by', null, 'created_at', now(), 'updated_at', now()),
  jsonb_build_array(jsonb_build_object('id', 'd0000000-0000-4000-8000-000000000001', 'name', 'I', 'quantity', 1,
    'sort_order', 0, 'checked_at', now(), 'checked_by', tests.member_id('a0000000-0000-4000-8000-000000000002'),
    'created_at', now(), 'updated_at', now())),
  '{}');
-- B: b1 alone
set local request.jwt.claims = '{"sub":"b0000000-0000-4000-8000-000000000001","role":"authenticated"}';
do $$ begin perform public.create_household('B1'); end $$;

select plan(14);

select is(tests.checked_by('d0000000-0000-4000-8000-000000000001'),
  tests.member_id('a0000000-0000-4000-8000-000000000002'), 'setup: a2 checked the item');

-- ===== leave_household =====
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000002","role":"authenticated"}';
select lives_ok($$ select public.leave_household() $$, 'a2 leaves household A');
select is(tests.member_id('a0000000-0000-4000-8000-000000000002'), null, 'a2 has no membership any more');
select is(public.get_my_membership(), null, 'get_my_membership is null after leaving');
select is(tests.checked_by('d0000000-0000-4000-8000-000000000001'), null, 'the check by a2 becomes unknown');
select is(tests.checklist_count((select v from tests.kv where k = 'A')), 1::bigint, 'the lists of A remain');
select throws_ok($$ select public.leave_household() $$, 'P0001', 'not_in_household',
  'leaving again: not_in_household');

-- the last member cannot leave
set local request.jwt.claims = '{"sub":"b0000000-0000-4000-8000-000000000001","role":"authenticated"}';
select throws_ok($$ select public.leave_household() $$, 'P0001', 'last_member', 'the last member cannot leave');

-- ===== remove_household_member =====
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}';
select throws_ok($$ select public.remove_household_member(tests.member_id('a0000000-0000-4000-8000-000000000001')) $$,
  'P0001', 'cannot_remove_self', 'a member cannot remove themself');
-- a member of another household is not touched
select lives_ok($$ select public.remove_household_member(tests.member_id('b0000000-0000-4000-8000-000000000001')) $$,
  'removing a member of another household does nothing');
select isnt(tests.member_id('b0000000-0000-4000-8000-000000000001'), null, 'b1 is still in household B');
select lives_ok($$ select public.remove_household_member(tests.member_id('a0000000-0000-4000-8000-000000000003')) $$,
  'a1 removes a3');
select is(tests.member_count((select v from tests.kv where k = 'A')), 1::bigint, 'only a1 remains in A');

-- ===== privileges =====
reset role;
set local role anon;
select throws_ok($$ select public.leave_household() $$, '42501', null, 'anon cannot call leave_household');

select * from finish();
rollback;
