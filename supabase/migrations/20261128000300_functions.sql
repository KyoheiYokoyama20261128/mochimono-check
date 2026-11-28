-- ===== 世帯の管理（SECURITY DEFINER: RLS を越えて招待を検証・メンバーを追加するため） =====

create function public.create_household(p_display_name text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_name text := private.normalize_display_name(p_display_name);
  v_household uuid;
  v_member uuid;
begin
  if v_uid is null then raise exception using errcode = 'P0001', message = 'not_authenticated'; end if;
  if exists (select 1 from public.household_members where user_id = v_uid) then
    raise exception using errcode = 'P0001', message = 'already_in_household';
  end if;
  insert into public.households (created_by) values (v_uid) returning id into v_household;
  insert into public.household_members (household_id, user_id, display_name)
    values (v_household, v_uid, v_name) returning id into v_member;
  return jsonb_build_object('household_id', v_household, 'member_id', v_member, 'display_name', v_name);
end $$;

-- 招待コードを発行する。同じ世帯の未使用コードは無効にし（最新の1つだけ有効）、古い記録も掃除する
create function public.create_invite() returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; -- 0 O 1 I L を除く31文字
  v_member public.household_members;
  v_expires timestamptz := now() + interval '24 hours';
  v_bytes bytea;
  v_code text;
begin
  select * into v_member from public.household_members where user_id = auth.uid();
  if not found then raise exception using errcode = 'P0001', message = 'not_in_household'; end if;
  delete from public.household_invites where household_id = v_member.household_id and used_at is null;
  delete from public.household_invites where expires_at < now() - interval '7 days';
  loop
    v_bytes := extensions.gen_random_bytes(6);
    v_code := '';
    for i in 0..5 loop
      v_code := v_code || substr(v_alphabet, (get_byte(v_bytes, i) % 31) + 1, 1);
    end loop;
    begin
      insert into public.household_invites (code, household_id, created_by, expires_at)
        values (v_code, v_member.household_id, v_member.id, v_expires);
      exit;
    exception when unique_violation then
      -- まれな衝突。作り直す
    end;
  end loop;
  return jsonb_build_object('code', v_code, 'expires_at', v_expires);
end $$;

-- 招待コードで参加する。戻り値の status: 'joined' | 'invalid_invite' | 'too_many_attempts'
create function public.join_household(p_code text, p_display_name text) returns jsonb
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

create function public.update_my_display_name(p_display_name text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_name text := private.normalize_display_name(p_display_name);
  v_member uuid;
begin
  update public.household_members set display_name = v_name, updated_at = now()
    where user_id = auth.uid() returning id into v_member;
  if v_member is null then raise exception using errcode = 'P0001', message = 'not_in_household'; end if;
  return jsonb_build_object('member_id', v_member, 'display_name', v_name);
end $$;

-- ===== 読み取り（SECURITY INVOKER: RLS の範囲で読む） =====

-- 自分の所属。属していなければ null
create function public.get_my_membership() returns jsonb
language sql stable security invoker set search_path = ''
as $$
  select jsonb_build_object('household_id', m.household_id, 'member_id', m.id, 'display_name', m.display_name)
  from public.household_members m where m.user_id = auth.uid()
$$;

create function public.list_household_members()
returns table (member_id uuid, display_name text, joined_at timestamptz)
language sql stable security invoker set search_path = ''
as $$
  select m.id, m.display_name, m.created_at from public.household_members m
  where m.household_id = (select private.my_household_id())
  order by m.created_at, m.id
$$;

-- ===== リストの書き込み（SECURITY INVOKER: checklists / items の RLS がそのまま効く） =====

-- 1リスト分の変更を1トランザクションで保存する。
-- p_mode: 'upsert'（新しいリスト。再送されても重複しない）| 'update'（リスト行も変わった）| 'items_only'（持ち物だけ）
-- p_checklist: {id, name, last_reset_at, last_reset_by, created_at, updated_at}（items_only でも id は必須）
-- p_upsert_items: 追加・変更した持ち物 [{id, name, quantity, sort_order, checked_at, checked_by, created_at, updated_at}]
-- p_delete_item_ids: 削除した持ち物の ID
create function public.save_checklist(
  p_mode text, p_checklist jsonb, p_upsert_items jsonb, p_delete_item_ids uuid[]
) returns void
language plpgsql security invoker set search_path = ''
as $$
declare
  v_household uuid := (select private.my_household_id());
  v_id uuid := (p_checklist ->> 'id')::uuid;
begin
  if v_household is null then raise exception using errcode = 'P0001', message = 'not_in_household'; end if;
  if v_id is null then raise exception using errcode = 'P0001', message = 'invalid_payload'; end if;

  if p_mode = 'upsert' then
    insert into public.checklists (id, household_id, name, last_reset_at, last_reset_by, created_at, updated_at)
      select v_id, v_household, r.name, r.last_reset_at,
             private.member_or_null(v_household, r.last_reset_by), r.created_at, r.updated_at
      from jsonb_populate_record(null::public.checklists, p_checklist) r
    on conflict (id) do update set
      name = excluded.name, last_reset_at = excluded.last_reset_at,
      last_reset_by = excluded.last_reset_by, updated_at = excluded.updated_at;
  elsif p_mode = 'update' then
    update public.checklists c set
      name = r.name, last_reset_at = r.last_reset_at,
      last_reset_by = private.member_or_null(v_household, r.last_reset_by), updated_at = r.updated_at
    from jsonb_populate_record(null::public.checklists, p_checklist) r
    where c.id = v_id;
    -- 相手が削除していた（または見えない）。復活させない
    if not found then raise exception using errcode = 'P0001', message = 'checklist_not_found'; end if;
  elsif p_mode = 'items_only' then
    perform 1 from public.checklists where id = v_id for update;
    if not found then raise exception using errcode = 'P0001', message = 'checklist_not_found'; end if;
  else
    raise exception using errcode = 'P0001', message = 'invalid_payload';
  end if;

  delete from public.items where checklist_id = v_id and id = any (coalesce(p_delete_item_ids, '{}'));

  insert into public.items (id, household_id, checklist_id, name, quantity, sort_order,
                            checked_at, checked_by, created_at, updated_at)
    select r.id, v_household, v_id, r.name, r.quantity, r.sort_order,
           r.checked_at, private.member_or_null(v_household, r.checked_by), r.created_at, r.updated_at
    from jsonb_populate_recordset(null::public.items, coalesce(p_upsert_items, '[]'::jsonb)) r
  on conflict (id) do update set
    name = excluded.name, quantity = excluded.quantity, sort_order = excluded.sort_order,
    checked_at = excluded.checked_at, checked_by = excluded.checked_by, updated_at = excluded.updated_at
    where public.items.checklist_id = excluded.checklist_id;
end $$;

-- 世帯の全リストを置き換える（バックアップ復元）。p_checklists: [{...リスト行, items: [...持ち物行]}]
create function public.replace_all_checklists(p_checklists jsonb) returns void
language plpgsql security invoker set search_path = ''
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

-- ローカルのリストを世帯に追加する（9.11）。同じ ID のリストがすでにあれば飛ばす（何度実行しても安全）
create function public.import_checklists(p_checklists jsonb) returns jsonb
language plpgsql security invoker set search_path = ''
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

-- 実行権限: ログインしたユーザーだけ（関数は既定で PUBLIC に実行権限が付くので外す）
revoke execute on function
  public.create_household(text), public.create_invite(), public.join_household(text, text),
  public.update_my_display_name(text), public.get_my_membership(), public.list_household_members(),
  public.save_checklist(text, jsonb, jsonb, uuid[]), public.replace_all_checklists(jsonb),
  public.import_checklists(jsonb)
from public, anon;
grant execute on function
  public.create_household(text), public.create_invite(), public.join_household(text, text),
  public.update_my_display_name(text), public.get_my_membership(), public.list_household_members(),
  public.save_checklist(text, jsonb, jsonb, uuid[]), public.replace_all_checklists(jsonb),
  public.import_checklists(jsonb)
to authenticated;
