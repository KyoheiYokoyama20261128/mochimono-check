-- 20261216002300_push_notifications.sql: notification settings shared by the household and
-- per-device push subscriptions (design.md 5.17, Q28).
begin;
create extension if not exists pgtap with schema extensions;

create schema tests;
grant usage on schema tests to anon, authenticated;
create function tests.create_user(p_id uuid) returns uuid
language sql security definer set search_path = ''
as $$ insert into auth.users (id, email) values (p_id, p_id::text || '@example.test') returning id $$;
-- the settings plus the given extra keys (an older app sends no notify_* key)
create function tests.settings(p_extra jsonb) returns jsonb
language sql immutable
as $$
  select jsonb_build_object('audience_keywords', '[]'::jsonb, 'advice_target', 'all',
    'advice_checklist_ids', '[]'::jsonb, 'no_day_off_checklist_ids', '[]'::jsonb, 'use_ai', true) || p_extra
$$;
-- a valid p256dh (87 chars) / auth (22 chars) in base64url
create function tests.p256dh() returns text language sql immutable as $$ select 'B' || repeat('a', 86) $$;
create function tests.auth() returns text language sql immutable as $$ select repeat('c', 22) $$;
grant execute on all functions in schema tests to authenticated;

do $$ begin
  perform tests.create_user('a0000000-0000-4000-8000-000000000001');
  perform tests.create_user('a0000000-0000-4000-8000-000000000002');
  perform tests.create_user('b0000000-0000-4000-8000-000000000001');
end $$;
set local role authenticated;
set local request.jwt.claims = '{"sub":"b0000000-0000-4000-8000-000000000001","role":"authenticated"}';
do $$ begin perform public.create_household('B'); end $$;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}';
do $$ declare c text; begin
  perform public.create_household('A1');
  -- the second member of A joins with an invite code
  c := public.create_invite() ->> 'code';
  set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000002","role":"authenticated"}';
  perform public.join_household(c, 'A2');
end $$;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}';

select plan(39);

-- ===== settings: schema =====
select has_column('public', 'household_advice_settings', 'notify_checklist_ids', 'notify_checklist_ids exists');
select col_default_is('public', 'household_advice_settings', 'notify_checklist_ids', '{}', 'no list is notified by default');
select col_default_is('public', 'household_advice_settings', 'notify_not_ready', 'true', 'not-ready is on by default');
select col_default_is('public', 'household_advice_settings', 'notify_not_ready_at', '20:30', 'the not-ready time is 20:30 by default');
select col_default_is('public', 'household_advice_settings', 'notify_upcoming', 'true', 'the preview is on by default');
select col_default_is('public', 'household_advice_settings', 'notify_partner_ready', 'true', 'partner-ready is on by default');

-- ===== settings: defaults and saving =====
select is(public.save_advice_settings(tests.settings('{}')) -> 'notify_checklist_ids', '[]'::jsonb,
  'without the keys, no list is notified');
select is((select notify_not_ready_at from public.household_advice_settings), '20:30', 'without the keys, the time is 20:30');
select is(public.save_advice_settings(tests.settings(jsonb_build_object(
    'notify_checklist_ids', jsonb_build_array('c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001',
                                              'c0000000-0000-4000-8000-000000000002'),
    'notify_not_ready', false, 'notify_not_ready_at', '21:30', 'notify_upcoming', false, 'notify_partner_ready', false)))
  -> 'notify_checklist_ids',
  '["c0000000-0000-4000-8000-000000000001", "c0000000-0000-4000-8000-000000000002"]'::jsonb,
  'the lists are saved (a duplicate is merged)');
select ok((select not notify_not_ready and notify_not_ready_at = '21:30' and not notify_upcoming and not notify_partner_ready
           from public.household_advice_settings), 'the kinds and the time are saved');

-- an older app (without the keys) keeps the saved values
select lives_ok($$ select public.save_advice_settings(tests.settings('{"use_ai": false}')) $$, 'an older app saves the settings');
select ok((select cardinality(notify_checklist_ids) = 2 and notify_not_ready_at = '21:30' and not notify_partner_ready
           from public.household_advice_settings), 'the notification settings stay when the keys are left out');

-- ===== settings: validation =====
select throws_ok($$ select public.save_advice_settings(tests.settings('{"notify_not_ready_at": "21:15"}')) $$,
  'P0001', 'invalid_payload', 'a time that is not on the half hour is rejected');
select throws_ok($$ select public.save_advice_settings(tests.settings('{"notify_not_ready_at": 2130}')) $$,
  'P0001', 'invalid_payload', 'a time that is not a string is rejected');
select throws_ok($$ select public.save_advice_settings(tests.settings('{"notify_upcoming": "true"}')) $$,
  'P0001', 'invalid_payload', 'a kind that is not a boolean is rejected');
select throws_ok($$ select public.save_advice_settings(tests.settings('{"notify_checklist_ids": ["x"]}')) $$,
  'P0001', 'invalid_payload', 'a list id that is not a uuid is rejected');

-- ===== subscriptions: schema and privileges =====
select has_table('public', 'push_subscriptions', 'push_subscriptions exists');
select ok((select relrowsecurity from pg_class where oid = 'public.push_subscriptions'::regclass), 'RLS is on');
select ok(not has_table_privilege('authenticated', 'public.push_subscriptions', 'insert')
          and not has_table_privilege('authenticated', 'public.push_subscriptions', 'update')
          and not has_table_privilege('authenticated', 'public.push_subscriptions', 'delete')
          and not has_table_privilege('anon', 'public.push_subscriptions', 'select'),
  'members cannot write the table directly; anon cannot read it');
select ok(has_table_privilege('service_role', 'public.push_subscriptions', 'select')
          and has_table_privilege('service_role', 'public.push_subscriptions', 'delete'),
  'the relay (service_role) can read and delete subscriptions');
select ok(not has_function_privilege('anon', 'public.save_push_subscription(text, text, text)', 'execute')
          and not has_function_privilege('anon', 'public.delete_push_subscription(text)', 'execute')
          and has_function_privilege('authenticated', 'public.save_push_subscription(text, text, text)', 'execute'),
  'only signed-in users can call the subscription RPCs');

-- ===== subscriptions: saving =====
select lives_ok($$ select public.save_push_subscription('https://web.push.apple.com/QAbc', tests.p256dh(), tests.auth()) $$,
  'an Apple endpoint is saved');
select is((select count(*) from public.push_subscriptions), 1::bigint, 'the member reads the own subscription');
select lives_ok($$ select public.save_push_subscription('https://web.push.apple.com/QAbc', tests.p256dh(), 'd' || repeat('c', 21)) $$,
  'saving the same endpoint again updates it');
select is((select auth from public.push_subscriptions), 'd' || repeat('c', 21), 'the keys are updated (one row)');
select lives_ok($$ select public.save_push_subscription('https://fcm.googleapis.com/fcm/send/xyz', tests.p256dh(), tests.auth()) $$,
  'a Google endpoint is saved');

select throws_ok($$ select public.save_push_subscription('https://example.com/push', tests.p256dh(), tests.auth()) $$,
  'P0001', 'invalid_payload', 'an unknown push service is rejected');
select throws_ok($$ select public.save_push_subscription('http://web.push.apple.com/QAbc', tests.p256dh(), tests.auth()) $$,
  'P0001', 'invalid_payload', 'an http endpoint is rejected');
select throws_ok($$ select public.save_push_subscription('https://web.push.apple.com.example.com/Q', tests.p256dh(), tests.auth()) $$,
  'P0001', 'invalid_payload', 'a host that only starts with a push service is rejected');
select throws_ok($$ select public.save_push_subscription('https://web.push.apple.com/QAbc', 'short', tests.auth()) $$,
  'P0001', 'invalid_payload', 'a malformed p256dh is rejected');
select throws_ok($$ select public.save_push_subscription('https://web.push.apple.com/QAbc', tests.p256dh(), 'a+b/') $$,
  'P0001', 'invalid_payload', 'a malformed auth is rejected');

-- up to 10 subscriptions per member: the oldest is removed
do $$ begin
  for i in 1..10 loop
    perform public.save_push_subscription('https://web.push.apple.com/Q' || i, tests.p256dh(), tests.auth());
  end loop;
end $$;
select is((select count(*) from public.push_subscriptions), 10::bigint, 'a member keeps at most 10 subscriptions');
select is((select count(*) from public.push_subscriptions where endpoint = 'https://web.push.apple.com/QAbc'), 0::bigint,
  'the least recently saved subscription is removed');

-- ===== subscriptions: other members =====
-- the second member of A cannot read A1's subscriptions, and takes over an endpoint saved on the same device
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000002","role":"authenticated"}';
select is((select count(*) from public.push_subscriptions), 0::bigint, 'another member cannot read the subscriptions');
do $$ begin perform public.delete_push_subscription('https://web.push.apple.com/Q1'); end $$;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}';
select is((select count(*) from public.push_subscriptions where endpoint = 'https://web.push.apple.com/Q1'), 1::bigint,
  'another member cannot delete the subscription');
do $$ begin perform public.delete_push_subscription('https://web.push.apple.com/Q1'); end $$;
select is((select count(*) from public.push_subscriptions where endpoint = 'https://web.push.apple.com/Q1'), 0::bigint,
  'the member deletes the own subscription');

-- leaving the household removes the member's subscriptions
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000002","role":"authenticated"}';
do $$ begin
  perform public.save_push_subscription('https://web.push.apple.com/A2', tests.p256dh(), tests.auth());
  perform public.leave_household();
end $$;
reset role;
select is((select count(*) from public.push_subscriptions where endpoint = 'https://web.push.apple.com/A2'), 0::bigint,
  'leaving the household removes the subscriptions');

-- ===== the relay (Cloudflare Workers) reads with the service key, outside RLS =====
-- (granted explicitly by 20261217002400_relay_service_role_grants.sql: the local shim, like a project
-- created without Supabase's default privileges, does not grant service_role anything by itself)
select ok(
  has_table_privilege('service_role', 'public.push_subscriptions', 'select')
  and has_table_privilege('service_role', 'public.push_subscriptions', 'delete')
  and has_table_privilege('service_role', 'public.household_members', 'select')
  and has_table_privilege('service_role', 'public.household_advice_settings', 'select')
  and has_table_privilege('service_role', 'public.checklists', 'select')
  and has_table_privilege('service_role', 'public.items', 'select')
  and has_table_privilege('service_role', 'public.info_sources', 'select')
  and has_table_privilege('service_role', 'public.info_entries', 'select'),
  'the relay (service_role) can read what it needs and delete subscriptions');
set local role service_role;
select ok((select count(*) from public.push_subscriptions) > 0,
  'the relay reads the subscriptions of every member (RLS does not apply to the service key)');
reset role;

select * from finish();
rollback;
