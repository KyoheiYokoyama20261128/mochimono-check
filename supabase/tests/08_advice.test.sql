-- 20261201000800_advice.sql: household_advice_settings / daily_advices, RLS and the write RPCs (design-advice.md 2.6)
begin;
create extension if not exists pgtap with schema extensions;

create schema tests;
grant usage on schema tests to anon, authenticated;
create function tests.create_user(p_id uuid) returns uuid
language sql security definer set search_path = ''
as $$ insert into auth.users (id, email) values (p_id, p_id::text || '@example.test') returning id $$;
create function tests.list_json(p_id uuid, p_name text) returns jsonb
language sql immutable
as $$
  select jsonb_build_object('id', p_id, 'name', p_name, 'last_reset_at', null, 'last_reset_by', null,
    'created_at', '2026-12-01T00:00:00Z', 'updated_at', '2026-12-01T00:00:00Z')
$$;
create function tests.advice_json(p_checklist uuid, p_date text, p_text text) returns jsonb
language sql immutable
as $$
  select jsonb_build_object('checklist_id', p_checklist, 'date', p_date,
    'sections', jsonb_build_array(jsonb_build_object('id', 'note', 'label', 'ひとこと', 'text', p_text)),
    'source', 'rule', 'fallback_reason', null,
    'basis', jsonb_build_object('listName', '保育園', 'isDayOff', false, 'entries', '[]'::jsonb),
    'generated_at', '2026-12-01T12:00:00Z')
$$;
