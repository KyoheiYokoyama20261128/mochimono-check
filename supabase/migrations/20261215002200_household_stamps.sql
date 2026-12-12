-- スタンプ帳（design.md 5.15、Q26）。世帯で1日1個。準備OKにできた日（チェック画面の対象日）の分を押す。
-- 読み込みは RLS の下で select、書き込みは RPC add_stamp だけ（テーブルへの直接の insert / update / delete の権限は与えない）。
-- 一度押したスタンプは消さない（消す RPC は作らない）。世帯を消すと消える
create table public.household_stamps (
  household_id uuid not null references public.households (id) on delete cascade,
  day date not null,
  stamped_at timestamptz not null default now(),
  primary key (household_id, day)
);

alter table public.household_stamps enable row level security;

create policy household_stamps_select on public.household_stamps
  for select to authenticated using (household_id = (select private.my_household_id()));

revoke all on table public.household_stamps from anon, authenticated;
grant select on table public.household_stamps to authenticated;

-- その日のスタンプを押す（無ければ入れる・あれば何もしない）。その日の行を返す。
-- 日付はサーバーの今日の前後7日だけ（端末の時計のずれ・時差は吸収し、遠い日付は invalid_payload）
create function public.add_stamp(p_day date) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_me public.household_members := private.my_membership();
  v_row public.household_stamps;
begin
  if p_day is null or p_day not between current_date - 7 and current_date + 7 then
    raise exception using errcode = 'P0001', message = 'invalid_payload';
  end if;
  insert into public.household_stamps (household_id, day) values (v_me.household_id, p_day)
    on conflict (household_id, day) do nothing;
  select * into v_row from public.household_stamps where household_id = v_me.household_id and day = p_day;
  return to_jsonb(v_row) - 'household_id';
end $$;

revoke execute on function public.add_stamp(date) from public, anon;
grant execute on function public.add_stamp(date) to authenticated;

alter publication supabase_realtime add table public.household_stamps;
