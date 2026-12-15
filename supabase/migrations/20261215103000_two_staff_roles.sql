begin;

-- Accept only the matching, restrictive UID policies installed by owner-journal-access.sql.
-- Abort the transaction if the deployed schema cannot identify one existing owner.
create table account_private.staff_owner (
  singleton boolean primary key default true check (singleton),
  uid uuid not null references auth.users(id)
);
alter table account_private.staff_owner enable row level security;
revoke all on account_private.staff_owner from public, anon, authenticated;

do $$
declare
  p record;
  matched text[];
  owner_uid uuid;
  policy_count integer := 0;
  policy_pattern constant text := '^\(\(SELECTauth\.uid\(\)ASuid\)=''([0-9a-f-]{36})''::uuid\)$';
begin
  for p in select * from pg_policies where schemaname = 'public'
    and tablename in ('journal_entries','students') and policyname = 'owner_required'
  loop
    matched := regexp_match(regexp_replace(p.qual, '\s', '', 'g'), policy_pattern);
    if matched is null or p.permissive <> 'RESTRICTIVE' or p.cmd <> 'ALL'
      or p.roles <> array['public']::name[] or p.qual is distinct from p.with_check
      or (owner_uid is not null and owner_uid <> matched[1]::uuid) then
      raise exception 'Owner policies differ from the expected owner_required policies';
    end if;
    owner_uid := matched[1]::uuid;
    policy_count := policy_count + 1;
  end loop;
  if policy_count <> 2 or not exists (
    select 1 from auth.users u where u.id = owner_uid and u.email_confirmed_at is not null
      and u.email is not null and u.email !~* '@staff\.schedule\.invalid$'
  ) or exists (select 1 from public.profiles where id = owner_uid and login is not null) then
    raise exception 'Owner is missing, unconfirmed or belongs to a managed account';
  end if;
  if exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname in ('journal_entries','students') and not c.relrowsecurity) then
    raise exception 'Owner policies must have RLS enabled';
  end if;

  insert into account_private.staff_owner(uid) values (owner_uid);
  insert into public.profiles(id, full_name, role)
    values (owner_uid, 'Владелец', 'admin')
    on conflict (id) do update set role = 'admin';
  update public.profiles set role = 'teacher' where id <> owner_uid and role <> 'teacher';
  update public.account_requests set details = jsonb_set(details, '{role}', '"teacher"')
    where kind = 'create' and completed_at is null and details ->> 'role' <> 'teacher';

  -- Existing RLS rules still supply permissive access for the owner and staff reads.
  execute format(
    'create policy staff_owner_schedule_insert on public.schedule_data as restrictive for insert to public
      with check ((select auth.uid()) = %L::uuid)', owner_uid);
  execute format(
    'create policy staff_owner_schedule_update on public.schedule_data as restrictive for update to public
      using ((select auth.uid()) = %L::uuid) with check ((select auth.uid()) = %L::uuid)', owner_uid, owner_uid);
  execute format(
    'create policy staff_owner_subgroups on public.app_metadata as restrictive for all to public
      using (key <> ''student_subgroups'' or (select auth.uid()) = %L::uuid)
      with check (key <> ''student_subgroups'' or (select auth.uid()) = %L::uuid)', owner_uid, owner_uid);
end;
$$;

alter table public.profiles add constraint staff_profile_role check (role in ('teacher','admin'));
create unique index staff_one_admin on public.profiles(role) where role = 'admin';

create function account_private.confirm_staff_role() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.role <> (case when exists (
    select 1 from account_private.staff_owner where uid = new.id
  ) then 'admin' else 'teacher' end) then
    raise exception 'Role does not match the confirmed owner';
  end if;
  return new;
end;
$$;
revoke all on function account_private.confirm_staff_role() from public;
create trigger enforce_staff_role before insert or update of id, role on public.profiles
  for each row execute function account_private.confirm_staff_role();

alter function public.reserve_staff_account(uuid, uuid, text, text, text, text)
  set schema account_private;
revoke all on function account_private.reserve_staff_account(uuid, uuid, text, text, text, text) from public, anon, authenticated;
grant select on account_private.staff_owner to service_role;

create function public.reserve_staff_account(
  request_id uuid, owner_uid uuid, base text, surname text, schedule_label text, account_role text
) returns public.account_requests
language plpgsql security invoker set search_path = ''
as $$
begin
  if account_role is distinct from 'teacher' or not exists (
    select 1 from account_private.staff_owner where uid = owner_uid
  ) then
    raise exception 'Only the confirmed owner can create teacher accounts';
  end if;
  return account_private.reserve_staff_account(request_id, owner_uid, base, surname, schedule_label, account_role);
end;
$$;
revoke all on function public.reserve_staff_account(uuid, uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function public.reserve_staff_account(uuid, uuid, text, text, text, text) to service_role;

create or replace function public.staff_session_active(uid uuid, sid uuid) returns boolean
language sql security invoker set search_path = ''
as $$
  select exists (select 1 from account_private.staff_owner o where o.uid = $1)
    and account_private.staff_session_active($1, $2);
$$;

notify pgrst, 'reload schema';
commit;
