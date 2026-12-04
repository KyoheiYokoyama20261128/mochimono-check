-- メンバーを外せるのは世帯の「代表」だけにする（design.md 9.4・8.2 Q18）
-- 代表 = 世帯を作った人（households.created_by）。作った人がもう世帯にいなければ、いちばん先に入った人。
-- 代表は列に持たず、その時のメンバーから決める（作った人が抜けても、残った人で外せる）

-- 世帯の代表のメンバー ID（メンバーがいなければ null）
create function private.household_owner_id(p_household_id uuid) returns uuid
language sql stable security definer set search_path = ''
as $$
  select coalesce(
    (select m.id from public.household_members m
       join public.households h on h.id = m.household_id and m.user_id = h.created_by
     where m.household_id = p_household_id),
    (select m.id from public.household_members m
     where m.household_id = p_household_id order by m.created_at, m.id limit 1))
$$;
revoke all on function private.household_owner_id(uuid) from public, anon;
grant execute on function private.household_owner_id(uuid) to authenticated;

-- メンバー一覧に is_owner（代表か）を足す。戻り値の列が変わるので作り直す
drop function public.list_household_members();
create function public.list_household_members()
returns table (member_id uuid, display_name text, joined_at timestamptz, is_owner boolean)
language sql stable security invoker set search_path = ''
as $$
  select m.id, m.display_name, m.created_at, m.id = private.household_owner_id(m.household_id)
  from public.household_members m
  where m.household_id = (select private.my_household_id())
  order by m.created_at, m.id
$$;
revoke execute on function public.list_household_members() from public, anon;
grant execute on function public.list_household_members() to authenticated;

-- 同じ世帯の別のメンバーを外す。代表だけができる（not_household_owner）。
-- 自分は外せない（cannot_remove_self）。もう外れている・別の世帯の ID なら何もしない
create or replace function public.remove_household_member(p_member_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_me public.household_members := private.my_membership();
begin
  if p_member_id is null then
    raise exception using errcode = 'P0001', message = 'invalid_payload';
  end if;
  if p_member_id = v_me.id then
    raise exception using errcode = 'P0001', message = 'cannot_remove_self';
  end if;
  perform pg_advisory_xact_lock(hashtext('household:' || v_me.household_id::text));
  if private.household_owner_id(v_me.household_id) is distinct from v_me.id then
    raise exception using errcode = 'P0001', message = 'not_household_owner';
  end if;
  delete from public.household_members where id = p_member_id and household_id = v_me.household_id;
end $$;
