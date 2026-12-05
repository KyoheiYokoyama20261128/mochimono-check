-- 今回だけの持ち物（design.md 5.10・Q20）。適用済みのマイグレーションは書き換えず、ここで足す。
-- 1. items.only_on 列（今回だけの持ち物の日付。その日だけ使う。今回だけでなければ null）
-- 2. 書き込み RPC（save_checklist / replace_all_checklists / import_checklists）を only_on 付きにする。
--    中身は 20261208001500_item_weekdays.sql と同じ（SECURITY DEFINER・search_path・世帯の絞り込み・
--    checked_by / last_reset_by / icon / weekdays の扱い・権限）で、only_on を足しただけ。
--
-- 古いアプリとの互換: only_on を知らない古いアプリ（相手の iPhone のキャッシュなど）は、save_checklist の
-- 持ち物の JSON に only_on キーを入れない。そのときは保存済みの only_on を残す（新しい行なら null）。
-- キーがあれば（null でも）その値にする（icon・weekdays と同じ）。ただし、そのアプリが曜日を付けた
-- （weekdays キーがあり null でない）ときは only_on を消す（使う日を曜日に変えたことになり、CHECK にも反しない）。
--
-- このファイルは、今回だけの持ち物に対応したアプリを公開する前に適用すること（新しいアプリは only_on 列を select する）。

-- ===== 1. 列 =====
-- 日付は端末のタイムゾーンでの年月日（時刻なし）。曜日と日付は両方持たない（アプリも同じ検証をする）
alter table public.items add column only_on date null;
alter table public.items add constraint items_schedule_exclusive check (weekdays is null or only_on is null);

-- ===== 2. 書き込み RPC =====

-- 1リスト分の変更を1トランザクションで保存する（引数は 20261128000300_functions.sql と同じ。中身は 1500 に only_on を足しただけ）。
-- checked_by / last_reset_by: その行の checked_at / last_reset_at が保存済みの値から変わったときだけ受け付け、
-- 呼び出した本人のメンバー ID でなければ null にする。変わらないときは保存済みの値を残す。新しい行は本人なら保存。
-- icon / weekdays / only_on: 持ち物の JSON にそのキーがあればその値、無ければ保存済みの値を残す（古いアプリとの互換）。
-- ただし only_on キーが無く、weekdays キーがあって null でない（古いアプリが曜日を付けた）ときは only_on を消す
create or replace function public.save_checklist(
  p_mode text, p_checklist jsonb, p_upsert_items jsonb, p_delete_item_ids uuid[]
) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_household uuid;
  v_me uuid;
  v_id uuid := (p_checklist ->> 'id')::uuid;
  v_row public.checklists;
  v_reset_by uuid;
begin
  select m.household_id, m.id into v_household, v_me from public.household_members m where m.user_id = auth.uid();
  if v_household is null then raise exception using errcode = 'P0001', message = 'not_in_household'; end if;
  if v_id is null then raise exception using errcode = 'P0001', message = 'invalid_payload'; end if;

  v_row := jsonb_populate_record(null::public.checklists, p_checklist);
  v_reset_by := case when v_row.last_reset_by = v_me then v_me end;

  if p_mode = 'upsert' then
    insert into public.checklists as c (id, household_id, name, last_reset_at, last_reset_by, created_at, updated_at)
      values (v_id, v_household, v_row.name, v_row.last_reset_at, v_reset_by, v_row.created_at, v_row.updated_at)
    on conflict (id) do update set
      name = excluded.name,
      last_reset_at = excluded.last_reset_at,
      last_reset_by = case when excluded.last_reset_at is distinct from c.last_reset_at
                           then excluded.last_reset_by else c.last_reset_by end,
      updated_at = excluded.updated_at
      where c.household_id = v_household;
    -- 他の世帯のリストと ID が重なった（以前の RLS 違反と同じエラーコード）
    if not found then
      raise exception using errcode = '42501', message = 'checklist_of_another_household';
    end if;
  elsif p_mode = 'update' then
    update public.checklists c set
      name = v_row.name,
      last_reset_at = v_row.last_reset_at,
      last_reset_by = case when v_row.last_reset_at is distinct from c.last_reset_at
                           then v_reset_by else c.last_reset_by end,
      updated_at = v_row.updated_at
    where c.id = v_id and c.household_id = v_household;
    -- 相手が削除していた（または他の世帯のリスト）。復活させない
    if not found then raise exception using errcode = 'P0001', message = 'checklist_not_found'; end if;
  elsif p_mode = 'items_only' then
    perform 1 from public.checklists where id = v_id and household_id = v_household for update;
    if not found then raise exception using errcode = 'P0001', message = 'checklist_not_found'; end if;
  else
    raise exception using errcode = 'P0001', message = 'invalid_payload';
  end if;

  -- ここから先のリスト v_id は自分の世帯のもの（持ち物の世帯 = リストの世帯 は複合外部キーで保証）
  delete from public.items where checklist_id = v_id and id = any (coalesce(p_delete_item_ids, '{}'));

  -- has_icon / has_weekdays / has_only_on: その持ち物の JSON にそのキーがあるか（無ければ保存済みの値を残す）
  with src as (
    select r.*, e ? 'icon' as has_icon, e ? 'weekdays' as has_weekdays, e ? 'only_on' as has_only_on
    from jsonb_array_elements(coalesce(p_upsert_items, '[]'::jsonb)) e
    cross join lateral jsonb_populate_record(null::public.items, e) r
  )
  insert into public.items as i (id, household_id, checklist_id, name, quantity, sort_order,
                                 checked_at, checked_by, icon, weekdays, only_on, created_at, updated_at)
    select s.id, v_household, v_id, s.name, s.quantity, s.sort_order,
           s.checked_at, case when s.checked_by = v_me then v_me end, s.icon, s.weekdays, s.only_on,
           s.created_at, s.updated_at
    from src s
  on conflict (id) do update set
    name = excluded.name, quantity = excluded.quantity, sort_order = excluded.sort_order,
    checked_at = excluded.checked_at,
    checked_by = case when excluded.checked_at is distinct from i.checked_at
                      then excluded.checked_by else i.checked_by end,
    icon = case when (select bool_or(s.has_icon) from src s where s.id = excluded.id)
                then excluded.icon else i.icon end,
    weekdays = case when (select bool_or(s.has_weekdays) from src s where s.id = excluded.id)
                    then excluded.weekdays else i.weekdays end,
    only_on = case when (select bool_or(s.has_only_on) from src s where s.id = excluded.id)
                   then excluded.only_on
                   when (select bool_or(s.has_weekdays) from src s where s.id = excluded.id)
                        and excluded.weekdays is not null
                   then null
                   else i.only_on end,
    updated_at = excluded.updated_at
    where i.checklist_id = excluded.checklist_id;
end $$;

-- 世帯の全リストを置き換える（バックアップ復元）。1500 と同じで only_on を足しただけ
-- （checked_by / last_reset_by は世帯のメンバーなら残す。icon / weekdays / only_on キーが無ければ null。design.md 9.4・5.7・5.9・5.10）
create or replace function public.replace_all_checklists(p_checklists jsonb) returns void
language plpgsql security definer set search_path = ''
as $$
declare v_household uuid := (select private.my_household_id());
begin
  if v_household is null then raise exception using errcode = 'P0001', message = 'not_in_household'; end if;
  if jsonb_typeof(p_checklists) is distinct from 'array' then
    raise exception using errcode = 'P0001', message = 'invalid_payload';
  end if;
  delete from public.checklists where household_id = v_household;   -- 持ち物は cascade
  insert into public.checklists (id, household_id, name, last_reset_at, last_reset_by, created_at, updated_at)
    select r.id, v_household, r.name, r.last_reset_at,
           private.member_or_null(v_household, r.last_reset_by), r.created_at, r.updated_at
    from jsonb_populate_recordset(null::public.checklists, p_checklists) r;
  insert into public.items (id, household_id, checklist_id, name, quantity, sort_order,
                            checked_at, checked_by, icon, weekdays, only_on, created_at, updated_at)
    select r.id, v_household, (c ->> 'id')::uuid, r.name, r.quantity, r.sort_order,
           r.checked_at, private.member_or_null(v_household, r.checked_by), r.icon, r.weekdays, r.only_on,
           r.created_at, r.updated_at
    from jsonb_array_elements(p_checklists) c
    cross join lateral jsonb_populate_recordset(null::public.items, coalesce(c -> 'items', '[]'::jsonb)) r;
end $$;

-- ローカルのリストを世帯に追加する（9.11）。1500 と同じで only_on を足しただけ
create or replace function public.import_checklists(p_checklists jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_household uuid := (select private.my_household_id());
  v_ids uuid[];
begin
  if v_household is null then raise exception using errcode = 'P0001', message = 'not_in_household'; end if;
  if jsonb_typeof(p_checklists) is distinct from 'array' then
    raise exception using errcode = 'P0001', message = 'invalid_payload';
  end if;
  with inserted as (
    insert into public.checklists (id, household_id, name, last_reset_at, last_reset_by, created_at, updated_at)
      select r.id, v_household, r.name, r.last_reset_at,
             private.member_or_null(v_household, r.last_reset_by), r.created_at, r.updated_at
      from jsonb_populate_recordset(null::public.checklists, p_checklists) r
    on conflict (id) do nothing
    returning id
  )
  select coalesce(array_agg(id), '{}') into v_ids from inserted;

  insert into public.items (id, household_id, checklist_id, name, quantity, sort_order,
                            checked_at, checked_by, icon, weekdays, only_on, created_at, updated_at)
    select r.id, v_household, (c ->> 'id')::uuid, r.name, r.quantity, r.sort_order,
           r.checked_at, private.member_or_null(v_household, r.checked_by), r.icon, r.weekdays, r.only_on,
           r.created_at, r.updated_at
    from jsonb_array_elements(p_checklists) c
    cross join lateral jsonb_populate_recordset(null::public.items, coalesce(c -> 'items', '[]'::jsonb)) r
    where (c ->> 'id')::uuid = any (v_ids)
  on conflict (id) do nothing;

  return jsonb_build_object('imported', cardinality(v_ids),
                            'skipped', jsonb_array_length(p_checklists) - cardinality(v_ids));
end $$;

-- create or replace は権限を保つが、念のため明示する（anon / PUBLIC は実行不可）
revoke execute on function
  public.save_checklist(text, jsonb, jsonb, uuid[]), public.replace_all_checklists(jsonb),
  public.import_checklists(jsonb)
from public, anon;
grant execute on function
  public.save_checklist(text, jsonb, jsonb, uuid[]), public.replace_all_checklists(jsonb),
  public.import_checklists(jsonb)
to authenticated;
