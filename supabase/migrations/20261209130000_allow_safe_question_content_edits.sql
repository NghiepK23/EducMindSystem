begin;

create or replace function public.guard_question_content_edit() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if public.educmind_is_system() then
    return new;
  end if;

  -- Sau khi đã có học sinh nộp bài, cho phép sửa câu chữ, giải thích, độ khó,
  -- Bloom và media, nhưng không được thay dạng câu hoặc đáp án đúng.
  if old.id is not null and exists(
    select 1
    from public.assignment_questions aq
    join public.assignment_submissions s on s.assignment_id=aq.assignment_id
    where aq.question_id=old.id
  ) then
    if new.kind is distinct from old.kind
       or new.correct_answer is distinct from old.correct_answer then
      raise exception 'Correct answer and question kind cannot change after submissions';
    end if;
  end if;

  return new;
end $$;

drop trigger if exists educmind_question_content_edit_guard on public.questions;
create trigger educmind_question_content_edit_guard
before update on public.questions
for each row execute function public.guard_question_content_edit();

-- Cho phép học sinh xem lại câu hỏi và tư liệu sau khi đã nộp bài,
-- ngay cả khi thứ tự mở bài học hoặc trạng thái unlock thay đổi sau đó.
drop function public.student_assignment_questions(uuid);
create function public.student_assignment_questions(x uuid)
returns table(
  question_id uuid,
  content text,
  kind text,
  options jsonb,
  display_order integer,
  weight numeric,
  media jsonb,
  difficulty text
)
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
    select 1
    from public.assignments a
    where a.id=x and a.status='PUBLISHED' and a.deleted_at is null
      and public.student_content(a.course_id,a.topic_id,a.lesson_id)
      and (
        public.student_assignment_unlocked(a.id)
        or exists(
          select 1
          from public.assignment_submissions s
          where s.assignment_id=a.id and s.student_id=auth.uid()
        )
      )
  ) then
    raise exception 'Assignment unavailable';
  end if;

  return query
    select q.id,q.content,q.kind,q.options,aq.display_order,aq.weight,q.media,q.difficulty
    from public.assignment_questions aq
    join public.questions q on q.id=aq.question_id
    where aq.assignment_id=x
    order by
      case q.difficulty when 'EASY' then 1 when 'MEDIUM' then 2 when 'HARD' then 3 else 2 end,
      aq.display_order,
      aq.question_id;
end $$;

revoke all on function public.student_assignment_questions(uuid) from public,anon;
grant execute on function public.student_assignment_questions(uuid) to authenticated;

-- Bổ sung quyền đọc tư liệu theo bài đã nộp, độc lập với unlock mới của bài học.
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
                and ps.class_id=c.class_id
                and ps.status='IN_PROGRESS'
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

revoke all on function public.guard_question_content_edit() from public,anon;
grant execute on function public.guard_question_content_edit() to authenticated;

commit;
