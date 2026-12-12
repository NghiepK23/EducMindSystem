-- Question media metadata can reference public URLs or private Storage objects.
alter table public.questions
  add column if not exists media jsonb not null default '[]'::jsonb;

alter table public.questions
  add constraint questions_media_array_check
  check (jsonb_typeof(media) = 'array');

comment on column public.questions.media is
  'Question attachment metadata as a JSON array referencing HTTP(S) URLs or private Storage paths.';

create or replace function public.can_read_question_media(p text)
returns boolean
language sql stable security definer set search_path=public,pg_temp as $$
  select exists(
    select 1
    from public.questions q
    join public.courses c on c.id=q.course_id
    where (storage.foldername(p))[1]=c.class_id::text
      and exists(
        select 1
        from jsonb_array_elements(q.media) as asset(value)
        where asset.value->>'storage_path'=p
      )
      and (
        (public.current_app_role()='TEACHER' and public.can_manage_class(c.class_id))
        or (
          public.current_app_role()='STUDENT'
          and exists(
            select 1
            from public.assignment_questions aq
            join public.assignments a on a.id=aq.assignment_id
            where aq.question_id=q.id and a.status='PUBLISHED' and a.deleted_at is null
              and public.student_content(a.course_id,a.topic_id,a.lesson_id)
              and public.student_assignment_unlocked(a.id)
              and (
                now()<=a.due_at
                or (a.allow_late and now()<=a.late_close_at)
                or exists(
                  select 1 from public.assignment_submissions s
                  where s.assignment_id=a.id and s.student_id=auth.uid()
                )
              )
          )
        )
      )
  );
$$;

revoke all on function public.can_read_question_media(text) from public,anon;
grant execute on function public.can_read_question_media(text) to authenticated;

drop policy if exists educmind_question_media_read on storage.objects;
create policy educmind_question_media_read on storage.objects for select to authenticated
  using (bucket_id='educmind-resources' and public.can_read_question_media(name));

-- Extend the student-safe RPC with attachments without exposing correct answers.
drop function public.student_assignment_questions(uuid);
create function public.student_assignment_questions(x uuid)
returns table(question_id uuid,content text,kind text,options jsonb,display_order integer,weight numeric,media jsonb)
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_course uuid;
begin
  select a.course_id into v_course
  from public.assignments a
  where a.id=x and a.deleted_at is null;
  if auth.uid() is null or v_course is null or not public.can_access_course(v_course) then
    raise exception 'Assignment unavailable';
  end if;
  if public.current_app_role()='TEACHER' and not public.can_manage_assignment(x) then
    raise exception 'Assignment unavailable';
  end if;
  if public.current_app_role()='STUDENT' and not exists(
    select 1 from public.assignments a
    where a.id=x and a.status='PUBLISHED' and a.deleted_at is null
      and public.student_content(a.course_id,a.topic_id,a.lesson_id)
      and public.student_assignment_unlocked(a.id)
  ) then
    raise exception 'Assignment unavailable';
  end if;
  return query
    select q.id,q.content,q.kind,q.options,aq.display_order,aq.weight,q.media
    from public.assignment_questions aq
    join public.questions q on q.id=aq.question_id
    where aq.assignment_id=x
    order by aq.display_order,aq.question_id;
end $$;

revoke all on function public.student_assignment_questions(uuid) from public,anon;
grant execute on function public.student_assignment_questions(uuid) to authenticated;
