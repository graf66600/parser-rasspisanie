begin;

create schema if not exists account_private;
revoke all on schema account_private from public;

create table public.account_staff (
  id uuid primary key default gen_random_uuid(),
  surname text not null check (length(btrim(surname)) between 1 and 120),
  schedule_label text check (length(btrim(schedule_label)) between 1 and 120)
);

alter table public.profiles add column staff_id uuid unique references public.account_staff(id);
alter table public.profiles add column login text unique check (login ~ '^[a-z]+[1-9][0-9]*$');

create table public.account_requests (
  id uuid primary key,
  owner_id uuid not null,
  kind text not null check (kind in ('create', 'reset')),
  details jsonb not null,
  login text unique,
  user_id uuid,
  expires_at timestamptz not null default (clock_timestamp() + interval '90 seconds'),
  completed_at timestamptz
);

alter table public.account_staff enable row level security;
alter table public.account_requests enable row level security;
revoke all on public.account_staff, public.account_requests from public, anon, authenticated;
grant select, insert, update on public.account_staff, public.account_requests to service_role;
grant select on public.account_staff to authenticated;
create policy staff_read_own_identity on public.account_staff for select to authenticated using (
  id = (select staff_id from public.profiles where id = (select auth.uid()))
);
revoke insert, update, delete, truncate on public.profiles from public, anon, authenticated;

-- Serialise allocation by transliterated base and retries by request ID.
create function public.reserve_staff_account(
  request_id uuid, owner_uid uuid, base text, surname text, schedule_label text, account_role text
) returns public.account_requests
language plpgsql security invoker set search_path = ''
as $$
declare
  ticket public.account_requests;
  payload jsonb := jsonb_build_object('base', base, 'surname', surname,
    'schedule_label', schedule_label, 'role', account_role);
  suffix bigint;
begin
  if base !~ '^[a-z]{1,45}$' or account_role not in ('teacher','dispatcher','admin') then
    raise exception 'Invalid account options';
  end if;
  perform pg_advisory_xact_lock(hashtext('staff create'), hashtext(request_id::text));
  select * into ticket from public.account_requests where id = request_id;
  if found then
    if ticket.kind <> 'create' or ticket.owner_id <> owner_uid or ticket.details <> payload then
      raise exception 'Request ID already used';
    end if;
    return ticket;
  end if;
  perform pg_advisory_xact_lock(hashtext('staff login'), hashtext(base));
  select coalesce(max(substr(r.login, length(base) + 1)::bigint), 0) + 1 into suffix
    from public.account_requests r where r.login ~ ('^' || base || '[0-9]+$');
  insert into public.account_requests(id, owner_id, kind, details, login)
    values (request_id, owner_uid, 'create', payload, base || suffix)
    returning * into ticket;
  return ticket;
end;
$$;

-- The Auth insert and attachment of the staff identity commit together.
create function account_private.attach_staff_account() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  ticket public.account_requests;
  employee uuid;
  request_marker text;
begin
  -- GoTrue inserts the user before writing app_metadata in the same transaction.
  select raw_app_meta_data ->> 'staff_request' into request_marker from auth.users where id = new.id;
  select * into ticket from public.account_requests
    where id::text = request_marker and kind = 'create' for update;
  if not found or new.email <> ticket.login || '@staff.schedule.invalid' or ticket.completed_at is not null then
    raise exception 'Reserved email namespace';
  end if;
  insert into public.account_staff(surname, schedule_label)
    values (ticket.details ->> 'surname', ticket.details ->> 'schedule_label') returning id into employee;
  insert into public.profiles(id, full_name, role, staff_id, login)
    values (new.id, ticket.details ->> 'surname', ticket.details ->> 'role', employee, ticket.login)
    on conflict (id) do update set full_name = excluded.full_name, role = excluded.role,
      staff_id = excluded.staff_id, login = excluded.login;
  update public.account_requests set user_id = new.id, completed_at = clock_timestamp() where id = ticket.id;
  return new;
end;
$$;
revoke all on function account_private.attach_staff_account() from public;
create constraint trigger zz_attach_staff_account after insert on auth.users
  deferrable initially deferred for each row when (new.email ~* '@staff\.schedule\.invalid$')
  execute function account_private.attach_staff_account();

create function public.reserve_staff_password(request_id uuid, owner_uid uuid, target_uid uuid)
returns jsonb language plpgsql security invoker set search_path = ''
as $$
declare ticket public.account_requests;
begin
  if owner_uid = target_uid or not exists (select 1 from public.profiles where id = target_uid) then
    raise exception 'Invalid password reset target';
  end if;
  perform pg_advisory_xact_lock(hashtext('staff reset'), hashtext(target_uid::text));
  select * into ticket from public.account_requests where id = request_id;
  if found then
    if ticket.kind <> 'reset' or ticket.owner_id <> owner_uid or ticket.user_id <> target_uid then
      raise exception 'Request ID already used';
    end if;
    return jsonb_build_object('state', case when ticket.completed_at is not null then 'complete'
      when ticket.expires_at > clock_timestamp() then 'pending' else 'expired' end);
  end if;
  if exists (select 1 from public.account_requests where user_id = target_uid
    and kind = 'reset' and completed_at is null and expires_at > clock_timestamp()) then
    return jsonb_build_object('state', 'pending');
  end if;
  insert into public.account_requests(id, owner_id, kind, details, user_id)
    values (request_id, owner_uid, 'reset', '{}'::jsonb, target_uid);
  return jsonb_build_object('state', 'start');
end;
$$;

create function account_private.confirm_staff_password() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare ticket public.account_requests;
begin
  if new.email is distinct from old.email and
    (coalesce(old.email, '') ~* '@staff\.schedule\.invalid$'
      or coalesce(new.email, '') ~* '@staff\.schedule\.invalid$') then
    raise exception 'Reserved email namespace';
  end if;
  if (new.raw_app_meta_data ->> 'staff_password_request') is not distinct from
    (old.raw_app_meta_data ->> 'staff_password_request') then return new; end if;
  select * into ticket from public.account_requests
    where id::text = new.raw_app_meta_data ->> 'staff_password_request'
      and kind = 'reset' and user_id = new.id for update;
  if not found or ticket.completed_at is not null or ticket.expires_at <= clock_timestamp() then
    raise exception 'Invalid or expired staff password request';
  end if;
  update public.account_requests set completed_at = clock_timestamp() where id = ticket.id;
  delete from auth.sessions where user_id = new.id;
  return new;
end;
$$;
revoke all on function account_private.confirm_staff_password() from public;
create trigger confirm_staff_password after update on auth.users
  for each row execute function account_private.confirm_staff_password();

create function public.set_staff_schedule(target_uid uuid, label text)
returns void language plpgsql security invoker set search_path = ''
as $$
declare employee uuid;
begin
  select staff_id into employee from public.profiles where id = target_uid for update;
  if not found or employee is null then raise exception 'Unknown staff account'; end if;
  update public.account_staff set schedule_label = label where id = employee;
end;
$$;

-- Expose only a live session check to the service role. JWTs can outlive sign-out.
create function account_private.staff_session_active(uid uuid, sid uuid) returns boolean
language sql security definer set search_path = ''
as $$
  select exists (select 1 from auth.sessions where id = sid and user_id = uid
    and (not_after is null or not_after > now()));
$$;
revoke all on function account_private.staff_session_active(uuid, uuid) from public;
grant usage on schema account_private to service_role;
grant execute on function account_private.staff_session_active(uuid, uuid) to service_role;
create function public.staff_session_active(uid uuid, sid uuid) returns boolean
language sql security invoker set search_path = ''
as $$ select account_private.staff_session_active(uid, sid); $$;

revoke all on function public.reserve_staff_account(uuid, uuid, text, text, text, text),
  public.reserve_staff_password(uuid, uuid, uuid), public.set_staff_schedule(uuid, text),
  public.staff_session_active(uuid, uuid) from public, anon, authenticated;
grant execute on function public.reserve_staff_account(uuid, uuid, text, text, text, text),
  public.reserve_staff_password(uuid, uuid, uuid), public.set_staff_schedule(uuid, text),
  public.staff_session_active(uuid, uuid) to service_role;

-- This restrictive policy cannot add access, even on installations with older permissive policies.
create policy managed_accounts_journal_private on public.journal_entries as restrictive
  for all to authenticated using (not exists (
    select 1 from public.profiles where id = (select auth.uid()) and login is not null
  )) with check (not exists (
    select 1 from public.profiles where id = (select auth.uid()) and login is not null
  ));
create policy managed_accounts_students_private on public.students as restrictive
  for all to authenticated using (not exists (
    select 1 from public.profiles where id = (select auth.uid()) and login is not null
  )) with check (not exists (
    select 1 from public.profiles where id = (select auth.uid()) and login is not null
  ));
create policy managed_accounts_subgroups_private on public.app_metadata as restrictive
  for all to authenticated using (key <> 'student_subgroups' or not exists (
    select 1 from public.profiles where id = (select auth.uid()) and login is not null
  )) with check (key <> 'student_subgroups' or not exists (
    select 1 from public.profiles where id = (select auth.uid()) and login is not null
  ));

notify pgrst, 'reload schema';
commit;
