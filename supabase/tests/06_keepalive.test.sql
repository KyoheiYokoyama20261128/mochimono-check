-- 20261128000600_keepalive.sql: anon can call keepalive(), which returns true and exposes nothing.
-- design.md 9.15
begin;
create extension if not exists pgtap with schema extensions;
select plan(6);

select has_function('public', 'keepalive', array[]::text[], 'public.keepalive() exists');
select is((select p.prosecdef from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname = 'keepalive'),
          false, 'keepalive() is SECURITY INVOKER');

set local role anon;
select is(public.keepalive(), true, 'anon can call keepalive() and gets true');
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-0000000000aa","role":"authenticated"}';
select is(public.keepalive(), true, 'authenticated can call keepalive()');
reset role;

-- anon still has no table privileges in public
select is(
  (select count(*)::int from information_schema.role_table_grants
   where grantee = 'anon' and table_schema = 'public'),
  0, 'anon has no table privileges in public');
select ok(not has_function_privilege('public', 'public.keepalive()', 'execute'),
          'PUBLIC cannot execute keepalive() (only anon / authenticated)');

select * from finish();
rollback;
