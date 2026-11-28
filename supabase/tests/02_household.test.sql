-- Household management RPCs: create_household, create_invite, join_household,
-- update_my_display_name, get_my_membership, list_household_members. design.md 9.4 / 9.14
begin;
create extension if not exists pgtap with schema extensions;

-- ===== test helpers (rolled back with the transaction) =====
-- (volatile on purpose: they must see rows written earlier in the same statement)
create schema tests;
grant usage on schema tests to anon, authenticated;
create table tests.kv (k text primary key, v text);
grant all on table tests.kv to anon, authenticated;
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
create function tests.attempts(p_user uuid) returns bigint
language sql security definer set search_path = ''
as $$ select count(*) from public.household_join_attempts where user_id = p_user $$;

-- Users
--   h1, h2: household H          x: rate limit           e: expired / used codes
--   s: switches from its own empty household             t: own household with a list
--   u, v: household U (2 members)                         f01..f10, g: full household
--   z: never joins a household
do $$ begin
  perform tests.create_user('10000000-0000-4000-8000-000000000001'); -- h1
  perform tests.create_user('10000000-0000-4000-8000-000000000002'); -- h2
  perform tests.create_user('20000000-0000-4000-8000-000000000001'); -- x
  perform tests.create_user('30000000-0000-4000-8000-000000000001'); -- e
  perform tests.create_user('40000000-0000-4000-8000-000000000001'); -- s
  perform tests.create_user('50000000-0000-4000-8000-000000000001'); -- t
  perform tests.create_user('60000000-0000-4000-8000-000000000001'); -- u
  perform tests.create_user('60000000-0000-4000-8000-000000000002'); -- v
  for i in 1..10 loop
    perform tests.create_user(('70000000-0000-4000-8000-0000000000' || lpad(i::text, 2, '0'))::uuid); -- f01..f10
  end loop;
  perform tests.create_user('80000000-0000-4000-8000-000000000001'); -- g
  perform tests.create_user('90000000-0000-4000-8000-000000000001'); -- z
end $$;

select plan(63);

-- ================= create_household =================
set local role authenticated;
set local request.jwt.claims = '{"role":"authenticated"}';
select throws_ok($$ select public.create_household('パパ') $$, 'P0001', 'not_authenticated',
  'create_household without a user: not_authenticated');

set local request.jwt.claims = '{"sub":"10000000-0000-4000-8000-000000000001","role":"authenticated"}';
select throws_ok($$ select public.create_household('') $$, 'P0001', 'invalid_display_name',
  'create_household: empty name is invalid');
select throws_ok($$ select public.create_household(' 　 ') $$, 'P0001', 'invalid_display_name',
  'create_household: blank name (incl. full-width space) is invalid');
select throws_ok($$ select public.create_household(null) $$, 'P0001', 'invalid_display_name',
  'create_household: null name is invalid');
select throws_ok($$ select public.create_household('あいうえおかきくけこさ') $$, 'P0001', 'invalid_display_name',
  'create_household: 11 characters is invalid');
select is(tests.household_id('10000000-0000-4000-8000-000000000001'), null,
  'failed create_household leaves no membership');

select ok(r ->> 'display_name' = 'パパ'
          and (r ->> 'household_id')::uuid = tests.household_id('10000000-0000-4000-8000-000000000001')
          and (r ->> 'member_id')::uuid = tests.member_id('10000000-0000-4000-8000-000000000001'),
  'create_household returns household_id / member_id / trimmed display_name')
  from (select public.create_household('　パパ ') as r) x;
select is((select created_by from public.households), '10000000-0000-4000-8000-000000000001'::uuid,
  'households.created_by is the creator');
select throws_ok($$ select public.create_household('パパ') $$, 'P0001', 'already_in_household',
  'create_household twice: already_in_household');

set local request.jwt.claims = '{"sub":"60000000-0000-4000-8000-000000000001","role":"authenticated"}';
select is(public.create_household('あいうえおかきくけこ') ->> 'display_name', 'あいうえおかきくけこ',
  'create_household: 10 characters is valid');

-- ================= create_invite =================
set local request.jwt.claims = '{"sub":"10000000-0000-4000-8000-000000000001","role":"authenticated"}';
select matches(public.create_invite() ->> 'code', '^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$',
  'invite code is 6 characters from the 31-character alphabet');
select ok((select bool_and(public.create_invite() ->> 'code' ~ '^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$')
           from generate_series(1, 200)),
  '200 more invite codes all have the right format');
insert into tests.kv values ('old_code', tests.invite_code('10000000-0000-4000-8000-000000000001'));
select is((public.create_invite() ->> 'expires_at')::timestamptz, now() + interval '24 hours',
  'invite expires 24 hours after issue');
select isnt(tests.invite_code('10000000-0000-4000-8000-000000000001'), (select v from tests.kv where k = 'old_code'),
  're-issuing gives a new code');

reset role;
select is((select count(*) from public.household_invites
           where household_id = tests.household_id('10000000-0000-4000-8000-000000000001') and used_at is null),
  1::bigint, 'only the latest unused invite of the household is kept');
-- old records: one expired 8 days ago (purged), one used and expired 2 days ago (kept)
insert into public.household_invites (code, household_id, created_by, created_at, expires_at, used_at)
values
  ('XPD222', tests.household_id('60000000-0000-4000-8000-000000000001'),
   tests.member_id('60000000-0000-4000-8000-000000000001'),
   now() - interval '9 days', now() - interval '8 days', null),
  ('XPD333', tests.household_id('60000000-0000-4000-8000-000000000001'),
   tests.member_id('60000000-0000-4000-8000-000000000001'),
   now() - interval '3 days', now() - interval '2 days', now() - interval '2 days');
set local role authenticated;
set local request.jwt.claims = '{"sub":"10000000-0000-4000-8000-000000000001","role":"authenticated"}';
select lives_ok($$ select public.create_invite() $$, 'create_invite again');
reset role;
select is((select array_agg(code order by code collate "C") from public.household_invites where code like 'XPD%'),
  array['XPD333'], 'create_invite purges invites expired more than 7 days ago, of any household');
select is((select count(*) from public.household_invites
           where household_id = tests.household_id('60000000-0000-4000-8000-000000000001')),
  1::bigint, 'create_invite of household H does not cancel household U''s records otherwise');
insert into tests.kv values ('h_code', tests.invite_code('10000000-0000-4000-8000-000000000001'));

-- ================= join_household =================
set local role authenticated;
set local request.jwt.claims = '{"role":"authenticated"}';
select throws_ok($$ select public.join_household('AAAAAA', 'ママ') $$, 'P0001', 'not_authenticated',
  'join_household without a user: not_authenticated');

set local request.jwt.claims = '{"sub":"10000000-0000-4000-8000-000000000002","role":"authenticated"}';
select throws_ok($$ select public.join_household((select v from tests.kv where k = 'h_code'), '') $$,
  'P0001', 'invalid_display_name', 'join_household: invalid display name');
select is(public.join_household((select v from tests.kv where k = 'old_code'), 'ママ') ->> 'status',
  'invalid_invite', 'a code replaced by a newer one is invalid');
select is(tests.attempts('10000000-0000-4000-8000-000000000002'), 1::bigint, 'the failed attempt is recorded');
select ok(r ->> 'status' = 'joined'
          and (r ->> 'household_id')::uuid = tests.household_id('10000000-0000-4000-8000-000000000001')
          and (r ->> 'member_id')::uuid = tests.member_id('10000000-0000-4000-8000-000000000002')
          and r ->> 'display_name' = 'ママ',
  'join_household accepts lower case and a hyphen (k7q-4mz) and returns the membership')
  from (select public.join_household(
          lower(substr(v, 1, 3)) || '-' || lower(substr(v, 4)), ' ママ　') as r
        from tests.kv where k = 'h_code') x;
select is(tests.attempts('10000000-0000-4000-8000-000000000002'), 1::bigint,
  'a successful join is not recorded as a failed attempt');
select is((select count(*) from public.household_members), 2::bigint, 'household H has 2 members');
select is((select array_agg(display_name order by display_name collate "C") from public.list_household_members()),
  array['パパ', 'ママ'], 'list_household_members shows both');
select is(public.get_my_membership(),
  jsonb_build_object('household_id', tests.household_id('10000000-0000-4000-8000-000000000002'),
                     'member_id', tests.member_id('10000000-0000-4000-8000-000000000002'),
                     'display_name', 'ママ'),
  'get_my_membership returns the new membership');
reset role;
select ok((select used_at is not null and used_by = tests.member_id('10000000-0000-4000-8000-000000000002')
           from public.household_invites where code = (select v from tests.kv where k = 'h_code')),
  'the invite is marked used by the new member');

-- single use
set local role authenticated;
set local request.jwt.claims = '{"sub":"30000000-0000-4000-8000-000000000001","role":"authenticated"}';
select is(public.join_household((select v from tests.kv where k = 'h_code'), 'E') ->> 'status',
  'invalid_invite', 'a used code cannot be used again');

-- already a member of that household: joined, the invite is not consumed
set local request.jwt.claims = '{"sub":"10000000-0000-4000-8000-000000000002","role":"authenticated"}';
select lives_ok($$ select public.create_invite() $$, 'any member can issue an invite');
select is(public.join_household(tests.invite_code('10000000-0000-4000-8000-000000000002'), '別名') ->> 'member_id',
  tests.member_id('10000000-0000-4000-8000-000000000002')::text,
  'joining your own household again returns the existing membership');
select isnt(tests.invite_code('10000000-0000-4000-8000-000000000002'), null,
  '... and does not consume the invite');
select is((select display_name from public.household_members
           where user_id = '10000000-0000-4000-8000-000000000002'), 'ママ', '... and does not rename');

-- expired
reset role;
update public.household_invites set expires_at = now() - interval '1 second'
  where household_id = tests.household_id('10000000-0000-4000-8000-000000000001') and used_at is null;
set local role authenticated;
set local request.jwt.claims = '{"sub":"30000000-0000-4000-8000-000000000001","role":"authenticated"}';
select is(public.join_household(tests.invite_code('10000000-0000-4000-8000-000000000001'), 'E') ->> 'status',
  'invalid_invite', 'an expired code is invalid');
select is(tests.household_id('30000000-0000-4000-8000-000000000001'), null, 'E did not join');

-- rate limit: 10 failures per hour
set local request.jwt.claims = '{"sub":"10000000-0000-4000-8000-000000000001","role":"authenticated"}';
select lives_ok($$ select public.create_invite() $$, 'issue a fresh invite for H');
set local request.jwt.claims = '{"sub":"20000000-0000-4000-8000-000000000001","role":"authenticated"}';
select is((select count(*) from generate_series(1, 10) g
           where public.join_household('WRONG' || chr(64 + g), 'X') ->> 'status' = 'invalid_invite'),
  10::bigint, '10 wrong codes are invalid_invite');
select is(public.join_household(tests.invite_code('10000000-0000-4000-8000-000000000001'), 'X') ->> 'status',
  'too_many_attempts', 'the 11th attempt is refused even with a valid code');
select is(tests.household_id('20000000-0000-4000-8000-000000000001'), null, 'X did not join');
select is(tests.attempts('20000000-0000-4000-8000-000000000001'), 10::bigint,
  'too_many_attempts is not recorded as another attempt');
set local request.jwt.claims = '{"sub":"30000000-0000-4000-8000-000000000001","role":"authenticated"}';
select is(public.join_household('WRONGX', 'E') ->> 'status', 'invalid_invite',
  'the limit is per user (E is not limited by X''s failures)');
reset role;
update public.household_join_attempts set attempted_at = now() - interval '61 minutes'
  where user_id = '20000000-0000-4000-8000-000000000001';
insert into public.household_join_attempts (user_id, attempted_at)
  values ('30000000-0000-4000-8000-000000000001', now() - interval '25 hours');
set local role authenticated;
set local request.jwt.claims = '{"sub":"20000000-0000-4000-8000-000000000001","role":"authenticated"}';
select is(public.join_household(tests.invite_code('10000000-0000-4000-8000-000000000001'), 'X') ->> 'status',
  'joined', 'failures older than 1 hour do not count');
select is(tests.attempts('30000000-0000-4000-8000-000000000001'), 3::bigint,
  'attempts older than 1 day are purged (E keeps only its 3 recent failures)');

-- the "own empty household" switch rule
set local request.jwt.claims = '{"sub":"40000000-0000-4000-8000-000000000001","role":"authenticated"}';
insert into tests.kv select 's_household', public.create_household('S') ->> 'household_id';
set local request.jwt.claims = '{"sub":"10000000-0000-4000-8000-000000000001","role":"authenticated"}';
select lives_ok($$ select public.create_invite() $$, 'issue an invite for S');
set local request.jwt.claims = '{"sub":"40000000-0000-4000-8000-000000000001","role":"authenticated"}';
select is(public.join_household(tests.invite_code('10000000-0000-4000-8000-000000000001'), 'S') ->> 'household_id',
  tests.household_id('10000000-0000-4000-8000-000000000001')::text,
  'a user alone in a household with no lists can switch to another household');
reset role;
select is((select count(*) from public.households where id = (select v::uuid from tests.kv where k = 's_household')),
  0::bigint, 'the empty household is deleted');

set local role authenticated;
set local request.jwt.claims = '{"sub":"50000000-0000-4000-8000-000000000001","role":"authenticated"}';
insert into tests.kv select 't_household', public.create_household('T') ->> 'household_id';
select lives_ok($$ select public.save_checklist('upsert',
  '{"id":"5c000000-0000-4000-8000-000000000001","name":"Tのリスト","created_at":"2026-11-28T00:00:00Z","updated_at":"2026-11-28T00:00:00Z"}',
  '[]', '{}') $$, 'T creates a list in its own household');
set local request.jwt.claims = '{"sub":"10000000-0000-4000-8000-000000000001","role":"authenticated"}';
select lives_ok($$ select public.create_invite() $$, 'issue an invite for T');
set local request.jwt.claims = '{"sub":"50000000-0000-4000-8000-000000000001","role":"authenticated"}';
select throws_ok(
  $$ select public.join_household(tests.invite_code('10000000-0000-4000-8000-000000000001'), 'T') $$,
  'P0001', 'already_in_household', 'a household with a list cannot be left');
select is(tests.household_id('50000000-0000-4000-8000-000000000001')::text,
  (select v from tests.kv where k = 't_household'), 'T stays in its household');
select isnt(tests.invite_code('10000000-0000-4000-8000-000000000001'), null, 'the invite is not consumed');

set local request.jwt.claims = '{"sub":"60000000-0000-4000-8000-000000000001","role":"authenticated"}';
select lives_ok($$ select public.create_invite() $$, 'U issues an invite');
set local request.jwt.claims = '{"sub":"60000000-0000-4000-8000-000000000002","role":"authenticated"}';
select is(public.join_household(tests.invite_code('60000000-0000-4000-8000-000000000001'), 'V') ->> 'status',
  'joined', 'V joins household U');
set local request.jwt.claims = '{"sub":"60000000-0000-4000-8000-000000000001","role":"authenticated"}';
select throws_ok(
  $$ select public.join_household(tests.invite_code('10000000-0000-4000-8000-000000000001'), 'U') $$,
  'P0001', 'already_in_household', 'a household with another member cannot be left');

-- at most 10 members
set local request.jwt.claims = '{"sub":"70000000-0000-4000-8000-000000000001","role":"authenticated"}';
select lives_ok($$ select public.create_household('F01'), public.create_invite() $$, 'F01 creates household F');
reset role;
insert into public.household_members (household_id, user_id, display_name)
  select tests.household_id('70000000-0000-4000-8000-000000000001'),
         ('70000000-0000-4000-8000-0000000000' || lpad(i::text, 2, '0'))::uuid, 'F' || i
  from generate_series(2, 10) i;
set local role authenticated;
set local request.jwt.claims = '{"sub":"80000000-0000-4000-8000-000000000001","role":"authenticated"}';
select throws_ok(
  $$ select public.join_household(tests.invite_code('70000000-0000-4000-8000-000000000001'), 'G') $$,
  'P0001', 'household_full', 'the 11th member is refused: household_full');
select isnt(tests.invite_code('70000000-0000-4000-8000-000000000001'), null,
  'the invite is not consumed by a refused join');

-- ================= update_my_display_name =================
reset role;
update public.household_members set updated_at = now() - interval '1 day'
  where user_id = '10000000-0000-4000-8000-000000000002';
set local role authenticated;
set local request.jwt.claims = '{"sub":"10000000-0000-4000-8000-000000000002","role":"authenticated"}';
select is(public.update_my_display_name(' おかあさん　'),
  jsonb_build_object('member_id', tests.member_id('10000000-0000-4000-8000-000000000002'), 'display_name', 'おかあさん'),
  'update_my_display_name trims and returns the new name');
select ok((select display_name = 'おかあさん' and updated_at = now() from public.household_members
           where user_id = '10000000-0000-4000-8000-000000000002'),
  'the member row is renamed and updated_at is set');
select throws_ok($$ select public.update_my_display_name('　') $$, 'P0001', 'invalid_display_name',
  'update_my_display_name: blank is invalid');
select throws_ok($$ select public.update_my_display_name('あいうえおかきくけこさ') $$, 'P0001', 'invalid_display_name',
  'update_my_display_name: 11 characters is invalid');
select is((select array_agg(display_name order by display_name collate "C") from public.household_members
           where user_id in ('10000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000002')),
  array['おかあさん', 'パパ'], 'only the caller''s own name changed');
set local request.jwt.claims = '{"sub":"90000000-0000-4000-8000-000000000001","role":"authenticated"}';
select throws_ok($$ select public.update_my_display_name('Z') $$, 'P0001', 'not_in_household',
  'update_my_display_name without a household: not_in_household');
reset role;

select * from finish();
rollback;
