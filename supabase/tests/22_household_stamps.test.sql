-- 20261215002200_household_stamps.sql: the stamp book is shared by the household, one stamp a day (design.md 5.15, Q26).
begin;
create extension if not exists pgtap with schema extensions;

create schema tests;
grant usage on schema tests to anon, authenticated;
create function tests.create_user(p_id uuid) returns uuid
language sql security definer set search_path = ''
as $$ insert into auth.users (id, email) values (p_id, p_id::text || '@example.test') returning id $$;

do $$ begin
  perform tests.create_user('a0000000-0000-4000-8000-000000000001');
  perform tests.create_user('b0000000-0000-4000-8000-000000000001');
  perform tests.create_user('c0000000-0000-4000-8000-000000000001');
end $$;
set local role authenticated;
set local request.jwt.claims = '{"sub":"b0000000-0000-4000-8000-000000000001","role":"authenticated"}';
do $$ begin perform public.create_household('B'); end $$;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}';
do $$ begin perform public.create_household('A'); end $$;

select plan(17);

-- ===== schema and privileges =====
select has_table('public', 'household_stamps', 'household_stamps exists');
select col_is_pk('public', 'household_stamps', array['household_id', 'day'], 'one stamp a day per household');
select ok((select relrowsecurity from pg_class where oid = 'public.household_stamps'::regclass), 'RLS is enabled');
select ok(not has_table_privilege('authenticated', 'public.household_stamps', 'insert')
          and not has_table_privilege('authenticated', 'public.household_stamps', 'update')
          and not has_table_privilege('authenticated', 'public.household_stamps', 'delete')
          and has_table_privilege('authenticated', 'public.household_stamps', 'select')
          and not has_table_privilege('anon', 'public.household_stamps', 'select'),
  'authenticated can only select; anon cannot read');
select ok((select prosecdef from pg_proc where oid = 'public.add_stamp(date)'::regprocedure)
          and not has_function_privilege('anon', 'public.add_stamp(date)', 'execute')
          and has_function_privilege('authenticated', 'public.add_stamp(date)', 'execute'),
  'add_stamp is SECURITY DEFINER; anon cannot execute it');
select ok(exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'household_stamps'),
  'household_stamps is published for Realtime');

-- ===== adding =====
select is(public.add_stamp(current_date + 1) ->> 'day', (current_date + 1)::text, 'add_stamp returns the row of that day');
select ok((public.add_stamp(current_date + 1)) ? 'stamped_at' and not (public.add_stamp(current_date + 1)) ? 'household_id',
  'the row has stamped_at and no household_id');
select is((select count(*) from public.household_stamps), 1::bigint, 'adding the same day again does nothing');
select lives_ok($$ select public.add_stamp(current_date - 7) $$, '7 days ago is allowed');
select lives_ok($$ select public.add_stamp(current_date + 7) $$, '7 days ahead is allowed');
select is((select count(*) from public.household_stamps), 3::bigint, 'A has three stamps');

-- ===== validation =====
select throws_ok($$ select public.add_stamp(current_date + 8) $$, 'P0001', 'invalid_payload', 'more than 7 days ahead is rejected');
select throws_ok($$ select public.add_stamp(current_date - 8) $$, 'P0001', 'invalid_payload', 'more than 7 days ago is rejected');
select throws_ok($$ select public.add_stamp(null) $$, 'P0001', 'invalid_payload', 'a null day is rejected');

-- ===== RLS separates the households; a user without a household cannot add =====
set local request.jwt.claims = '{"sub":"b0000000-0000-4000-8000-000000000001","role":"authenticated"}';
select is((select count(*) from public.household_stamps), 0::bigint, 'B cannot read the stamps of A');
set local request.jwt.claims = '{"sub":"c0000000-0000-4000-8000-000000000001","role":"authenticated"}';
select throws_ok($$ select public.add_stamp(current_date) $$, 'P0001', 'not_in_household', 'a user without a household cannot add');

select * from finish();
rollback;
