-- 世帯から抜ける・メンバーを外す（design.md 9.4・8.2 Q17）
-- メンバー行を消すと、その人の記録（チェック・リセット・登録した人など）は外部キーの on delete set null で「不明」になり、
-- その人が発行した招待コードは消える。世帯のリスト・登録情報は残る。
-- 世帯の最後の1人は抜けられない（リストが誰のものでもなくなるため。last_member）

-- 自分が世帯から抜ける
create function public.leave_household() returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_me public.household_members := private.my_membership();
begin
  -- 同じ世帯の抜ける・外すを直列化する（2人が同時に抜けて世帯が空になるのを防ぐ）
  perform pg_advisory_xact_lock(hashtext('household:' || v_me.household_id::text));
  if (select count(*) from public.household_members where household_id = v_me.household_id) <= 1 then
    raise exception using errcode = 'P0001', message = 'last_member';
  end if;
  delete from public.household_members where id = v_me.id;
end $$;

-- 同じ世帯の別のメンバーを外す（どのメンバーでもできる。権限の差は付けない）。
-- 自分は外せない（leave_household を使う。cannot_remove_self）。もう外れている・別の世帯の ID なら何もしない
create function public.remove_household_member(p_member_id uuid) returns void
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
  delete from public.household_members where id = p_member_id and household_id = v_me.household_id;
end $$;

revoke execute on function public.leave_household(), public.remove_household_member(uuid) from public, anon;
grant execute on function public.leave_household(), public.remove_household_member(uuid) to authenticated;
