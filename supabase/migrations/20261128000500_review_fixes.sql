-- レビュー指摘への対応（design.md 9.3・9.4）。適用済みのマイグレーションは書き換えず、ここで足す。
-- 1. 空白だけの名前を拒否する CHECK 制約（既存の空白だけの名前は「（名前なし）」に直す）
-- 2. checklists / items への直接の INSERT / UPDATE を禁止し、書き込みは RPC だけにする
-- 3. 書き込み RPC を SECURITY DEFINER にし、世帯を関数の中で確かめる。checked_by / last_reset_by は本人のときだけ
-- 4. join_household の試行回数の確認をユーザーごとに直列化する

-- ===== 1. 空白だけの名前 =====
-- 空白 = JavaScript の String.prototype.trim() が除く文字（ドメインの normalizeName と同じ）:
--   U+0009〜U+000D, U+0020, U+00A0, U+1680, U+2000〜U+200A, U+2028, U+2029, U+202F, U+205F, U+3000, U+FEFF

-- 表示名の前後の空白を除き、1〜10文字でなければエラー（空白の集合をドメインに合わせる）
create or replace function private.normalize_display_name(p_name text) returns text
language plpgsql immutable set search_path = ''
as $$
declare v text := regexp_replace(coalesce(p_name, ''),
  '^[\u0009-\u000D    -     　﻿]+|[\u0009-\u000D    -     　﻿]+$',
  '', 'g');
begin
  if char_length(v) < 1 or char_length(v) > 10 then
    raise exception using errcode = 'P0001', message = 'invalid_display_name';
  end if;
  return v;
end $$;

update public.checklists set name = '（名前なし）'
  where name !~ '[^\u0009-\u000D    -     　﻿]';
update public.items set name = '（名前なし）'
  where name !~ '[^\u0009-\u000D    -     　﻿]';
update public.household_members set display_name = '（名前なし）', updated_at = now()
  where display_name !~ '[^\u0009-\u000D    -     　﻿]';

alter table public.checklists add constraint checklists_name_not_blank
  check (name ~ '[^\u0009-\u000D    -     　﻿]');
alter table public.items add constraint items_name_not_blank
  check (name ~ '[^\u0009-\u000D    -     　﻿]');
alter table public.household_members add constraint household_members_display_name_not_blank
  check (display_name ~ '[^\u0009-\u000D    -     　﻿]');

-- ===== 2. 直接の INSERT / UPDATE を禁止（読み込みとリストの削除は Data API から直接、RLS の下で） =====
revoke insert, update on table public.checklists, public.items from authenticated;
drop policy checklists_insert on public.checklists;
drop policy checklists_update on public.checklists;
drop policy items_insert on public.items;
drop policy items_update on public.items;

-- ===== 3. 書き込み RPC（SECURITY DEFINER: RLS は効かないので、どの文も呼び出した人の世帯に絞る） =====

-- 1リスト分の変更を1トランザクションで保存する（引数は 20261128000300_functions.sql と同じ）。
-- checked_by / last_reset_by: その行の checked_at / last_reset_at が保存済みの値から変わったときだけ受け付け、
-- 呼び出した本人のメンバー ID でなければ null にする。変わらないときは保存済みの値を残す。新しい行は本人なら保存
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

  insert into public.items as i (id, household_id, checklist_id, name, quantity, sort_order,
                                 checked_at, checked_by, created_at, updated_at)
    select r.id, v_household, v_id, r.name, r.quantity, r.sort_order,
           r.checked_at, case when r.checked_by = v_me then v_me end, r.created_at, r.updated_at
    from jsonb_populate_recordset(null::public.items, coalesce(p_upsert_items, '[]'::jsonb)) r
  on conflict (id) do update set
    name = excluded.name, quantity = excluded.quantity, sort_order = excluded.sort_order,
    checked_at = excluded.checked_at,
    checked_by = case when excluded.checked_at is distinct from i.checked_at
                      then excluded.checked_by else i.checked_by end,
    updated_at = excluded.updated_at
    where i.checklist_id = excluded.checklist_id;
end $$;

-- 世帯の全リストを置き換える（バックアップ復元）。中身は以前と同じで、DEFINER にしただけ
-- （checked_by / last_reset_by は世帯のメンバーなら残す。design.md 9.4）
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
                            checked_at, checked_by, created_at, updated_at)
    select r.id, v_household, (c ->> 'id')::uuid, r.name, r.quantity, r.sort_order,
           r.checked_at, private.member_or_null(v_household, r.checked_by), r.created_at, r.updated_at
    from jsonb_array_elements(p_checklists) c
    cross join lateral jsonb_populate_recordset(null::public.items, coalesce(c -> 'items', '[]'::jsonb)) r;
end $$;

-- ローカルのリストを世帯に追加する（9.11）。中身は以前と同じで、DEFINER にしただけ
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
                            checked_at, checked_by, created_at, updated_at)
    select r.id, v_household, (c ->> 'id')::uuid, r.name, r.quantity, r.sort_order,
           r.checked_at, private.member_or_null(v_household, r.checked_by), r.created_at, r.updated_at
    from jsonb_array_elements(p_checklists) c
    cross join lateral jsonb_populate_recordset(null::public.items, coalesce(c -> 'items', '[]'::jsonb)) r
    where (c ->> 'id')::uuid = any (v_ids)
  on conflict (id) do nothing;

  return jsonb_build_object('imported', cardinality(v_ids),
                            'skipped', jsonb_array_length(p_checklists) - cardinality(v_ids));
end $$;

-- ===== 4. 招待コードで参加する（試行回数の確認の前にユーザーごとのロックを取る。ほかは以前と同じ） =====
create or replace function public.join_household(p_code text, p_display_name text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_name text := private.normalize_display_name(p_display_name);
  v_code text := upper(regexp_replace(coalesce(p_code, ''), '[^0-9A-Za-z]', '', 'g'));
  v_invite public.household_invites;
  v_current public.household_members;
  v_member uuid;
begin
  if v_uid is null then raise exception using errcode = 'P0001', message = 'not_authenticated'; end if;
  -- 同じユーザーの同時の呼び出しを直列化し、「数える→記録する」の間をすり抜けられないようにする
  perform pg_advisory_xact_lock(hashtext(v_uid::text));
  delete from public.household_join_attempts where attempted_at < now() - interval '1 day';
  if (select count(*) from public.household_join_attempts
      where user_id = v_uid and attempted_at > now() - interval '1 hour') >= 10 then
    return jsonb_build_object('status', 'too_many_attempts');
  end if;

  select * into v_invite from public.household_invites
    where code = v_code and used_at is null and expires_at > now()
    for update;
  if not found then
    insert into public.household_join_attempts (user_id) values (v_uid);
    return jsonb_build_object('status', 'invalid_invite');     -- 例外にしない（試行の記録を残すため）
  end if;

  select * into v_current from public.household_members where user_id = v_uid;
  if found then
    if v_current.household_id = v_invite.household_id then
      return jsonb_build_object('status', 'joined', 'household_id', v_current.household_id,
        'member_id', v_current.id, 'display_name', v_current.display_name);
    end if;
    -- 間違えて自分で世帯を作った場合の救済: 自分ひとり・リスト0件の世帯なら消して参加し直せる
    if exists (select 1 from public.household_members where household_id = v_current.household_id and id <> v_current.id)
       or exists (select 1 from public.checklists where household_id = v_current.household_id) then
      raise exception using errcode = 'P0001', message = 'already_in_household';
    end if;
    delete from public.households where id = v_current.household_id;  -- メンバー行も cascade で消える
  end if;

  if (select count(*) from public.household_members where household_id = v_invite.household_id) >= 10 then
    raise exception using errcode = 'P0001', message = 'household_full';
  end if;
  insert into public.household_members (household_id, user_id, display_name)
    values (v_invite.household_id, v_uid, v_name) returning id into v_member;
  update public.household_invites set used_at = now(), used_by = v_member where code = v_invite.code;
  return jsonb_build_object('status', 'joined', 'household_id', v_invite.household_id,
    'member_id', v_member, 'display_name', v_name);
end $$;

-- create or replace は権限を保つが、念のため明示する（anon / PUBLIC は実行不可）
revoke execute on function
  public.save_checklist(text, jsonb, jsonb, uuid[]), public.replace_all_checklists(jsonb),
  public.import_checklists(jsonb), public.join_household(text, text)
from public, anon;
grant execute on function
  public.save_checklist(text, jsonb, jsonb, uuid[]), public.replace_all_checklists(jsonb),
  public.import_checklists(jsonb), public.join_household(text, text)
to authenticated;
