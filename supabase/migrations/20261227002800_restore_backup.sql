-- バックアップからの復元（design.md 5.21・Q38）。リスト・登録した資料・設定・スタンプを1トランザクションで戻す。
-- 途中で1つでも失敗したら、全部が元のまま。
--
-- p_backup: {
--   "checklists":   [...]                                  必須。replace_all_checklists と同じ形（全置き換え）
--   "info_sources": [{"source": {...}, "entries": [...]}]  無ければ資料は変えない。あれば全置き換え。
--                    source / entries は save_info_source と同じ形 ＋ source.created_by / updated_by
--   "settings":     {...}                                  無ければ設定は変えない。save_advice_settings と同じ形
--   "stamps":       [{"day": "2026-12-11", "stamped_at": "..."}]  無ければ変えない。あっても足すだけ（消さない。5.15）
-- }
-- 新しいアプリを公開する前に適用すること（適用前は、共有モードの復元だけができない）。
-- 古いアプリはこれまでどおり replace_all_checklists を使うので、そちらは残す。
create function public.restore_backup(p_backup jsonb) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_me public.household_members := private.my_membership();
  v_item jsonb;
begin
  if jsonb_typeof(p_backup) is distinct from 'object'
     or jsonb_typeof(p_backup -> 'checklists') is distinct from 'array'
     or (p_backup ? 'info_sources' and jsonb_typeof(p_backup -> 'info_sources') is distinct from 'array')
     or (p_backup ? 'settings' and jsonb_typeof(p_backup -> 'settings') is distinct from 'object')
     or (p_backup ? 'stamps' and jsonb_typeof(p_backup -> 'stamps') is distinct from 'array') then
    raise exception using errcode = 'P0001', message = 'invalid_payload';
  end if;

  perform public.replace_all_checklists(p_backup -> 'checklists');

  if p_backup ? 'info_sources' then
    if jsonb_array_length(p_backup -> 'info_sources') > 500 then
      raise exception using errcode = 'P0001', message = 'too_many_rows';
    end if;
    if exists (select 1 from jsonb_array_elements(p_backup -> 'info_sources') e
               where jsonb_typeof(e) is distinct from 'object'
                  or jsonb_typeof(e -> 'source') is distinct from 'object'
                  or jsonb_typeof(e -> 'entries') is distinct from 'array') then
      raise exception using errcode = 'P0001', message = 'invalid_payload';
    end if;
    -- 世帯の資料を先に全部消す（項目は cascade）。同じ世帯の ID とは重ならなくなる
    delete from public.info_sources where household_id = v_me.household_id;
    begin
      -- まだ重なるのは他の世帯の資料・項目だけ。リスト（replace_all_checklists）と同じ 23505 にする
      if exists (select 1 from jsonb_array_elements(p_backup -> 'info_sources') e
                 join public.info_sources s on s.id = (e -> 'source' ->> 'id')::uuid)
         or exists (select 1 from jsonb_array_elements(p_backup -> 'info_sources') e
                    cross join lateral jsonb_array_elements(e -> 'entries') x
                    join public.info_entries n on n.id = (x ->> 'id')::uuid) then
        raise exception using errcode = '23505', message = 'info_of_another_household';
      end if;
      for v_item in select e from jsonb_array_elements(p_backup -> 'info_sources') e loop
        perform public.save_info_source(v_item -> 'source', v_item -> 'entries');
        -- 登録した人・直した人はファイルのとおりに戻す（いまの世帯のメンバーでなければ null）
        update public.info_sources set
            created_by = private.member_or_null(v_me.household_id, (v_item -> 'source' ->> 'created_by')::uuid),
            updated_by = private.member_or_null(v_me.household_id, (v_item -> 'source' ->> 'updated_by')::uuid)
          where id = (v_item -> 'source' ->> 'id')::uuid and household_id = v_me.household_id;
      end loop;
    exception when invalid_text_representation then
      raise exception using errcode = 'P0001', message = 'invalid_payload';
    end;
  end if;

  if p_backup ? 'settings' then
    perform public.save_advice_settings(p_backup -> 'settings');
  end if;

  if p_backup ? 'stamps' then
    if jsonb_array_length(p_backup -> 'stamps') > 10000 then
      raise exception using errcode = 'P0001', message = 'too_many_rows';
    end if;
    if exists (select 1 from jsonb_array_elements(p_backup -> 'stamps') e
               where jsonb_typeof(e) is distinct from 'object'
                  or jsonb_typeof(e -> 'day') is distinct from 'string'
                  or (e ->> 'day') !~ '^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$'
                  or jsonb_typeof(e -> 'stamped_at') is distinct from 'string'
                  or (e ->> 'stamped_at') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T') then
      raise exception using errcode = 'P0001', message = 'invalid_payload';
    end if;
    begin
      if exists (select 1 from jsonb_array_elements(p_backup -> 'stamps') e
                 where (e ->> 'day')::date not between date '2000-01-01' and current_date + 7) then
        raise exception using errcode = 'P0001', message = 'invalid_payload';
      end if;
      -- 今ある日はそのまま（一度押したスタンプは変えない・消さない）
      insert into public.household_stamps (household_id, day, stamped_at)
        select v_me.household_id, (e ->> 'day')::date, (e ->> 'stamped_at')::timestamptz
        from jsonb_array_elements(p_backup -> 'stamps') e
        on conflict (household_id, day) do nothing;
    exception when invalid_datetime_format or datetime_field_overflow then
      raise exception using errcode = 'P0001', message = 'invalid_payload';
    end;
  end if;
end $$;

revoke execute on function public.restore_backup(jsonb) from public, anon;
grant execute on function public.restore_backup(jsonb) to authenticated;
