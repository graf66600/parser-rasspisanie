begin;

-- Drop permissive anonymous/public policies left from earlier migrations.
do $$
begin
  if to_regclass('public.teachers') is not null then
    alter table public.teachers enable row level security;
    drop policy if exists allow_all_teachers on public.teachers;
    drop policy if exists pwa_staff_read_teachers on public.teachers;
    revoke all on public.teachers from public, anon, authenticated;
    grant select on public.teachers to authenticated;
    grant all on public.teachers to service_role;
    create policy pwa_staff_read_teachers on public.teachers
      for select to authenticated
      using ((select exists (select 1 from public.profiles where id = (select auth.uid()))));
  end if;

  if to_regclass('public.lessons') is not null then
    alter table public.lessons enable row level security;
    drop policy if exists allow_all_lessons on public.lessons;
    drop policy if exists pwa_staff_read_lessons on public.lessons;
    revoke all on public.lessons from public, anon, authenticated;
    grant select on public.lessons to authenticated;
    grant all on public.lessons to service_role;
    create policy pwa_staff_read_lessons on public.lessons
      for select to authenticated
      using ((select exists (select 1 from public.profiles where id = (select auth.uid()))));
  end if;

  if to_regclass('public.lesson_overrides') is not null then
    alter table public.lesson_overrides enable row level security;
    drop policy if exists allow_all_lesson_overrides on public.lesson_overrides;
    drop policy if exists pwa_staff_read_lesson_overrides on public.lesson_overrides;
    revoke all on public.lesson_overrides from public, anon, authenticated;
    grant select on public.lesson_overrides to authenticated;
    grant all on public.lesson_overrides to service_role;
    create policy pwa_staff_read_lesson_overrides on public.lesson_overrides
      for select to authenticated
      using ((select exists (select 1 from public.profiles where id = (select auth.uid()))));
  end if;
end;
$$;

notify pgrst, 'reload schema';
commit;
