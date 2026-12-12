-- 1回だけスキップ（design.md 5.13・Q24）。適用済みのマイグレーションは書き換えず、ここで足す。
-- 1. items.skipped_at / items.skipped_by 列（今回だけスキップした時刻と人。checked_at / checked_by と同じ扱い）
-- 2. 書き込み RPC（save_checklist / replace_all_checklists / import_checklists）を skipped_at / skipped_by 付きにする。
--    中身は 20261210001700_checklist_sort_order.sql と同じ（SECURITY DEFINER・search_path・世帯の絞り込み・
--    checked_by / last_reset_by / icon / weekdays / only_on / sort_order の扱い・権限）で、スキップの2列を足しただけ。
--
-- 古いアプリとの互換: スキップを知らない古いアプリは、save_checklist の持ち物の JSON に skipped_at キーを入れない。
-- そのときは保存済みの skipped_at / skipped_by を残す。古いアプリがスキップ中の持ち物をチェックすると両方が残るが、
-- アプリは時刻が後の方（チェック）を正とする（design.md 5.13）。リセットは last_reset_at だけなので古いアプリでも外れる。
--
-- このファイルは、スキップに対応したアプリを公開する前に適用すること（新しいアプリは skipped_at 列を select する）。

-- ===== 1. 列 =====
alter table public.items add column skipped_at timestamptz null;
alter table public.items add column skipped_by uuid null;
-- skipped_by は checked_by と同じく世帯のメンバー（抜けたら null）。時刻の無い人だけの記録は持たない
alter table public.items add constraint items_skipped_by_member
  foreign key (household_id, skipped_by)
  references public.household_members (household_id, id) on delete set null (skipped_by);
alter table public.items add constraint items_skipped_by_needs_at check (skipped_by is null or skipped_at is not null);

-- ===== 2. 書き込み RPC =====

-- 1リスト分の変更を1トランザクションで保存する（引数は 20261128000300_functions.sql と同じ。中身は 1700 に
-- 持ち物の skipped_at / skipped_by を足しただけ）。
-- skipped_at: 持ち物の JSON に skipped_at キーがあればその値、無ければ保存済みの値を残す（古いアプリとの互換）。
-- skipped_by: checked_by と同じく呼び出した本人のときだけ受け付け、skipped_at が変わったときだけ書き換える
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
  v_has_sort boolean := jsonb_typeof(p_checklist -> 'sort_order') is distinct from 'null'
                        and p_checklist ? 'sort_order';
  v_sort double precision;
begin
  select m.household_id, m.id into v_household, v_me from public.household_members m where m.user_id = auth.uid();
  if v_household is null then raise exception using errcode = 'P0001', message = 'not_in_household'; end if;
  if v_id is null then raise exception using errcode = 'P0001', message = 'invalid_payload'; end if;

  v_row := jsonb_populate_record(null::public.checklists, p_checklist);
  v_reset_by := case when v_row.last_reset_by = v_me then v_me end;

  if p_mode = 'upsert' then
    -- 新しいリストの並び順（キーが無ければ世帯の末尾）。既存のリストに当たったときは下の on conflict で決める
    v_sort := case when v_has_sort then v_row.sort_order
                   else (select coalesce(max(c.sort_order), 0) + 1000 from public.checklists c
                         where c.household_id = v_household) end;
    insert into public.checklists as c (id, household_id, name, last_reset_at, last_reset_by, sort_order,
                                        created_at, updated_at)
      values (v_id, v_household, v_row.name, v_row.last_reset_at, v_reset_by, v_sort,
              v_row.created_at, v_row.updated_at)
    on conflict (id) do update set
      name = excluded.name,
      last_reset_at = excluded.last_reset_at,
      last_reset_by = case when excluded.last_reset_at is distinct from c.last_reset_at
                           then excluded.last_reset_by else c.last_reset_by end,
      sort_order = case when v_has_sort then excluded.sort_order else c.sort_order end,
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
      sort_order = case when v_has_sort then v_row.sort_order else c.sort_order end,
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

  -- has_icon / has_weekdays / has_only_on / has_skipped: その持ち物の JSON にそのキーがあるか（無ければ保存済みの値を残す）
  with src as (
    select r.*, e ? 'icon' as has_icon, e ? 'weekdays' as has_weekdays, e ? 'only_on' as has_only_on,
           e ? 'skipped_at' as has_skipped
    from jsonb_array_elements(coalesce(p_upsert_items, '[]'::jsonb)) e
    cross join lateral jsonb_populate_record(null::public.items, e) r
  )
  insert into public.items as i (id, household_id, checklist_id, name, quantity, sort_order,
                                 checked_at, checked_by, icon, weekdays, only_on, skipped_at, skipped_by,
                                 created_at, updated_at)
    select s.id, v_household, v_id, s.name, s.quantity, s.sort_order,
           s.checked_at, case when s.checked_by = v_me then v_me end, s.icon, s.weekdays, s.only_on,
           s.skipped_at, case when s.skipped_at is not null and s.skipped_by = v_me then v_me end,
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
    skipped_at = case when (select bool_or(s.has_skipped) from src s where s.id = excluded.id)
                      then excluded.skipped_at else i.skipped_at end,
    skipped_by = case when (select bool_or(s.has_skipped) from src s where s.id = excluded.id)
                      then case when excluded.skipped_at is distinct from i.skipped_at then excluded.skipped_by
                                when excluded.skipped_at is null then null
                                else i.skipped_by end
                      else i.skipped_by end,
    updated_at = excluded.updated_at
    where i.checklist_id = excluded.checklist_id;
end $$;

-- 世帯の全リストを置き換える（バックアップ復元）。1700 と同じで持ち物の skipped_at / skipped_by を足しただけ
-- （キーが無ければ null。skipped_by は世帯のメンバーで、skipped_at があるときだけ残す。design.md 5.13）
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
  insert into public.checklists (id, household_id, name, last_reset_at, last_reset_by, sort_order,
                                 created_at, updated_at)
    select r.id, v_household, r.name, r.last_reset_at,
           private.member_or_null(v_household, r.last_reset_by),
           case when jsonb_typeof(a.e -> 'sort_order') is distinct from 'null' and a.e ? 'sort_order'
                then r.sort_order else a.n * 1000 end,
           r.created_at, r.updated_at
    from jsonb_array_elements(p_checklists) with ordinality as a(e, n)
    cross join lateral jsonb_populate_record(null::public.checklists, a.e) r;
  insert into public.items (id, household_id, checklist_id, name, quantity, sort_order,
                            checked_at, checked_by, icon, weekdays, only_on, skipped_at, skipped_by,
                            created_at, updated_at)
    select r.id, v_household, (c ->> 'id')::uuid, r.name, r.quantity, r.sort_order,
           r.checked_at, private.member_or_null(v_household, r.checked_by), r.icon, r.weekdays, r.only_on,
           r.skipped_at, case when r.skipped_at is not null then private.member_or_null(v_household, r.skipped_by) end,
           r.created_at, r.updated_at
    from jsonb_array_elements(p_checklists) c
    cross join lateral jsonb_populate_recordset(null::public.items, coalesce(c -> 'items', '[]'::jsonb)) r;
end $$;

-- ローカルのリストを世帯に追加する（9.11）。1700 と同じで持ち物の skipped_at / skipped_by を足しただけ。
-- 世帯の今のリストの後ろに、配列の順で 最大 + 1000, + 2000, … を入れる（送られた sort_order は使わない。
-- 世帯のリストと混ざらないように。design.md 5.11）
create or replace function public.import_checklists(p_checklists jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_household uuid := (select private.my_household_id());
  v_ids uuid[];
  v_base double precision;
begin
  if v_household is null then raise exception using errcode = 'P0001', message = 'not_in_household'; end if;
  if jsonb_typeof(p_checklists) is distinct from 'array' then
    raise exception using errcode = 'P0001', message = 'invalid_payload';
  end if;
  select coalesce(max(c.sort_order), 0) into v_base from public.checklists c where c.household_id = v_household;
  with inserted as (
    insert into public.checklists (id, household_id, name, last_reset_at, last_reset_by, sort_order,
                                   created_at, updated_at)
      select r.id, v_household, r.name, r.last_reset_at,
             private.member_or_null(v_household, r.last_reset_by), v_base + a.n * 1000,
             r.created_at, r.updated_at
      from jsonb_array_elements(p_checklists) with ordinality as a(e, n)
      cross join lateral jsonb_populate_record(null::public.checklists, a.e) r
    on conflict (id) do nothing
    returning id
  )
  select coalesce(array_agg(id), '{}') into v_ids from inserted;

  insert into public.items (id, household_id, checklist_id, name, quantity, sort_order,
                            checked_at, checked_by, icon, weekdays, only_on, skipped_at, skipped_by,
                            created_at, updated_at)
    select r.id, v_household, (c ->> 'id')::uuid, r.name, r.quantity, r.sort_order,
           r.checked_at, private.member_or_null(v_household, r.checked_by), r.icon, r.weekdays, r.only_on,
           r.skipped_at, case when r.skipped_at is not null then private.member_or_null(v_household, r.skipped_by) end,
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
