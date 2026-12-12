begin;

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
          and (
            exists(
              select 1
              from public.assignment_questions aq
              join public.assignments a on a.id=aq.assignment_id
              where aq.question_id=q.id and a.status='PUBLISHED' and a.deleted_at is null
                and public.student_content(a.course_id,a.topic_id,a.lesson_id)
                and (
                  public.student_assignment_unlocked(a.id)
                  or exists(
                    select 1
                    from public.assignment_submissions s
                    where s.assignment_id=a.id and s.student_id=auth.uid()
                  )
                )
            )
            or exists(
              select 1
              from public.practice_session_questions pq
              join public.practice_sessions ps on ps.id=pq.session_id
              where pq.question_id=q.id and ps.student_id=auth.uid()
                and ps.class_id=c.class_id and ps.status='IN_PROGRESS'
            )
          )
        )
      )
  )
$$;

revoke all on function public.can_read_question_media(text) from public,anon;
grant execute on function public.can_read_question_media(text) to authenticated;

drop policy if exists educmind_question_media_read on storage.objects;
create policy educmind_question_media_read on storage.objects for select to authenticated
  using (bucket_id='educmind-resources' and public.can_read_question_media(name));

commit;
