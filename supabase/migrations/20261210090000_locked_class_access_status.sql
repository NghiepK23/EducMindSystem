drop policy if exists class_read on public.classes;
create policy class_read on public.classes
  for select to authenticated
  using (
    public.can_access_class(id)
    or owner_teacher_id=auth.uid()
    or (
      public.current_app_role()='STUDENT'
      and deleted_at is null
      and exists(
        select 1 from public.class_members m
        where m.class_id=classes.id and m.student_id=auth.uid()
      )
    )
  );
