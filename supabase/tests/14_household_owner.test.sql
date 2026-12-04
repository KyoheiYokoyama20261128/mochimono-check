-- 20261207001400_household_owner.sql: only the household owner can remove members (design.md 9.4, Q18)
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
-- all members are created in one transaction (same now()), so set the join order explicitly
create function tests.set_joined(p_user uuid, p_at timestamptz) returns void
language sql security definer set search_path = ''
as $$ update public.household_members set created_at = p_at where user_id = p_user $$;
create function tests.owner_of_my_household() returns uuid
language sql security invoker set search_path = ''
as $$ select member_id from public.list_household_members() where is_owner $$;
create function tests.owner_count() returns bigint
language sql security invoker set search_path = ''
as $$ select count(*) from public.list_household_members() where is_owner $$;

-- a1 creates household A, a2 then a3 join
do $$ begin
  perform tests.create_user('a0000000-0000-4000-8000-000000000001');
  perform tests.create_user('a0000000-0000-4000-8000-000000000002');
  perform tests.create_user('a0000000-0000-4000-8000-000000000003');
end $$;

set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}';
do $$ declare c text; begin
  perform public.create_household('A1');
  c := public.create_invite() ->> 'code';
  set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000002","role":"authenticated"}';
  perform public.join_household(c, 'A2');
  c := public.create_invite() ->> 'code';
  set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000003","role":"authenticated"}';
  perform public.join_household(c, 'A3');
end $$;
-- a1 is the creator but joined "last" by time: the creator wins over the join order
select tests.set_joined('a0000000-0000-4000-8000-000000000001', '2026-12-03T00:00:00Z');
select tests.set_joined('a0000000-0000-4000-8000-000000000002', '2026-12-01T00:00:00Z');
select tests.set_joined('a0000000-0000-4000-8000-000000000003', '2026-12-02T00:00:00Z');

select plan(9);

-- ===== the creator is the owner =====
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000003","role":"authenticated"}';
select is(tests.owner_count(), 1::bigint, 'exactly one owner in the member list');
select is(tests.owner_of_my_household(), tests.member_id('a0000000-0000-4000-8000-000000000001'),
  'the creator a1 is the owner');

-- ===== a non-owner cannot remove =====
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000002","role":"authenticated"}';
select throws_ok($$ select public.remove_household_member(tests.member_id('a0000000-0000-4000-8000-000000000003')) $$,
  'P0001', 'not_household_owner', 'a2 (not the owner) cannot remove a3');
select isnt(tests.member_id('a0000000-0000-4000-8000-000000000003'), null, 'a3 is still in A');

-- ===== when the creator leaves, the earliest member becomes the owner =====
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}';
select lives_ok($$ select public.leave_household() $$, 'the creator a1 leaves');
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000003","role":"authenticated"}';
select is(tests.owner_of_my_household(), tests.member_id('a0000000-0000-4000-8000-000000000002'),
  'a2 (joined earliest) becomes the owner');
select throws_ok($$ select public.remove_household_member(tests.member_id('a0000000-0000-4000-8000-000000000002')) $$,
  'P0001', 'not_household_owner', 'a3 cannot remove the owner a2');
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000002","role":"authenticated"}';
select lives_ok($$ select public.remove_household_member(tests.member_id('a0000000-0000-4000-8000-000000000003')) $$,
  'the owner a2 removes a3');
select is(tests.member_id('a0000000-0000-4000-8000-000000000003'), null, 'a3 is removed');

select * from finish();
rollback;
