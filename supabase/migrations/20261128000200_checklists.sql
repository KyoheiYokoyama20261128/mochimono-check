create table public.checklists (
  id uuid primary key,
  household_id uuid not null references public.households (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 30),
  last_reset_at timestamptz,
  last_reset_by uuid,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  unique (household_id, id),
  foreign key (household_id, last_reset_by)
    references public.household_members (household_id, id) on delete set null (last_reset_by),
  check (last_reset_by is null or last_reset_at is not null)
);
create index checklists_household_created_idx on public.checklists (household_id, created_at, id);

create table public.items (
  id uuid primary key,
  household_id uuid not null,
  checklist_id uuid not null,
  name text not null check (char_length(name) between 1 and 30),
  quantity integer not null check (quantity between 1 and 99),
  sort_order double precision not null
    check (sort_order > '-Infinity'::float8 and sort_order < 'Infinity'::float8), -- NaN も除外される
  checked_at timestamptz,
  checked_by uuid,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  -- 持ち物の世帯 = リストの世帯 を保証する
  foreign key (household_id, checklist_id)
    references public.checklists (household_id, id) on delete cascade,
  foreign key (household_id, checked_by)
    references public.household_members (household_id, id) on delete set null (checked_by),
  check (checked_by is null or checked_at is not null)
);
create index items_checklist_id_idx on public.items (checklist_id);
create index items_household_id_idx on public.items (household_id);

alter table public.checklists enable row level security;
alter table public.items enable row level security;

create policy checklists_select on public.checklists for select to authenticated
  using (household_id = (select private.my_household_id()));
create policy checklists_insert on public.checklists for insert to authenticated
  with check (household_id = (select private.my_household_id()));
create policy checklists_update on public.checklists for update to authenticated
  using (household_id = (select private.my_household_id()))
  with check (household_id = (select private.my_household_id()));
create policy checklists_delete on public.checklists for delete to authenticated
  using (household_id = (select private.my_household_id()));

create policy items_select on public.items for select to authenticated
  using (household_id = (select private.my_household_id()));
create policy items_insert on public.items for insert to authenticated
  with check (household_id = (select private.my_household_id()));
create policy items_update on public.items for update to authenticated
  using (household_id = (select private.my_household_id()))
  with check (household_id = (select private.my_household_id()));
create policy items_delete on public.items for delete to authenticated
  using (household_id = (select private.my_household_id()));

revoke all on table public.checklists, public.items from anon, authenticated;
grant select, insert, update, delete on table public.checklists, public.items to authenticated;
