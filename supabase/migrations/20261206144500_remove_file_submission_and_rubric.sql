-- Chỉ hỗ trợ bài tập dựa trên câu hỏi:
-- đúng/sai, một lựa chọn, nhiều lựa chọn, tự luận ngắn, ghép đôi, điền khuyết.

drop table if exists public.rubric_scores cascade;
drop table if exists public.rubric_criteria cascade;

drop trigger if exists educmind_submission_storage_path on public.assignment_submissions;
drop trigger if exists guard_student_assignment_update on public.assignment_submissions;
drop trigger if exists educmind_submission_notify on public.assignment_submissions;

drop policy if exists educmind_submission_file_read on storage.objects;
drop policy if exists educmind_submission_file_insert on storage.objects;
drop policy if exists educmind_submission_file_update on storage.objects;
drop policy if exists educmind_submission_file_delete on storage.objects;

-- Storage object/bucket cleanup must use the Storage API, not direct table writes.
create or replace function public.guard_student_submission_state() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if auth.uid() is null or public.current_app_role()<>'STUDENT' then return new; end if;

  if tg_table_name='assessment_attempts' and tg_op='UPDATE' then
    if old.student_id<>auth.uid() or old.status<>'IN_PROGRESS' then
      raise exception 'Submitted attempt is locked';
    end if;
    if new.started_at is distinct from old.started_at
       or new.total_score is distinct from old.total_score
       or new.graded_at is distinct from old.graded_at then
      raise exception 'Attempt timestamps and grade are protected';
    end if;
  end if;

  if tg_table_name='assignment_submissions' and tg_op='UPDATE' then
    if old.student_id<>auth.uid()
       or new.status is distinct from old.status
       or new.submitted_at is distinct from old.submitted_at
       or new.graded_at is distinct from old.graded_at
       or new.graded_by is distinct from old.graded_by then
      raise exception 'Submission state and timestamps cannot be changed by students';
    end if;
  end if;

  return new;
end $$;

create trigger guard_student_assignment_update
before update on public.assignment_submissions
for each row execute function public.guard_student_submission_state();

create or replace function public.on_submission_notify() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  a record;
  v_group text := 'assignment:'||new.assignment_id;
  v_payload jsonb;
begin
  select x.title,x.max_score,x.course_id,c.class_id,k.owner_teacher_id,k.name as class_name into a
  from public.assignments x
  join public.courses c on c.id=x.course_id
  join public.classes k on k.id=c.class_id
  where x.id=new.assignment_id;
  v_payload := jsonb_build_object(
    'page','grading',
    'class_id',a.class_id,
    'course_id',a.course_id,
    'assignment_id',new.assignment_id
  );

  if tg_op='INSERT' then
    perform public.notify_grouped(
      a.owner_teacher_id,
      'NEW_SUBMISSION',
      v_group,
      'Bài nộp mới: '||a.title,
      'bài nộp mới: '||a.title,
      'Lớp '||a.class_name,
      v_payload
    );
    return null;
  end if;

  if new.score is not null
     and (new.score is distinct from old.score or new.feedback is distinct from old.feedback) then
    perform public.notify_grouped(
      new.student_id,
      'ASSIGNMENT_GRADED',
      'submission:'||new.id,
      case
        when old.score is null then 'Bài tập đã có điểm: '
        when new.score is distinct from old.score then 'Điểm bài tập đã được cập nhật: '
        else 'Nhận xét bài tập đã được cập nhật: '
      end||a.title,
      null,
      'Điểm: '||trim_scale(new.score)||'/'||trim_scale(a.max_score),
      jsonb_build_object(
        'page','results',
        'class_id',a.class_id,
        'course_id',a.course_id,
        'assignment_id',new.assignment_id,
        'submission_id',new.id
      )
    );
  end if;

  if new.score is distinct from old.score
     and not exists(
       select 1
       from public.assignment_submissions s
       where s.assignment_id=new.assignment_id and s.score is null
     ) then
    update public.notifications set is_read=true,read_at=now()
    where user_id=a.owner_teacher_id
      and type='NEW_SUBMISSION'
      and not is_read
      and payload->>'group'=v_group;
  end if;

  return null;
end $$;

create trigger educmind_submission_notify
after insert or update on public.assignment_submissions
for each row execute function public.on_submission_notify();

delete from public.questions
where kind='ESSAY';

alter table public.questions
  drop constraint if exists questions_kind_check;

alter table public.questions
  add constraint questions_kind_check
  check(kind in (
    'SINGLE_CHOICE',
    'MULTIPLE_CHOICE',
    'TRUE_FALSE',
    'FILL_IN_BLANK',
    'MATCHING',
    'SHORT_ANSWER'
  ));

alter table public.assignment_submissions
  drop constraint if exists assignment_submissions_check;

alter table public.assignment_submissions
  drop column if exists text_content,
  drop column if exists storage_path,
  drop column if exists file_name,
  drop column if exists is_edited;

create or replace function public.guard_assignment_publication() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if new.status='PUBLISHED' then
    if not exists(
      select 1
      from public.assignment_questions aq
      where aq.assignment_id=new.id
    ) then
      raise exception 'Assignment needs at least one question before publication';
    end if;

    if exists(
      select 1
      from public.assignment_questions aq
      join public.questions q on q.id=aq.question_id
      where aq.assignment_id=new.id
        and q.kind not in (
          'SINGLE_CHOICE',
          'MULTIPLE_CHOICE',
          'TRUE_FALSE',
          'FILL_IN_BLANK',
          'MATCHING',
          'SHORT_ANSWER'
        )
    ) then
      raise exception 'Unsupported question type';
    end if;

    if exists(
      select 1
      from public.assignment_questions aq
      join public.questions q on q.id=aq.question_id
      where aq.assignment_id=new.id
        and q.kind in ('SINGLE_CHOICE','MULTIPLE_CHOICE','TRUE_FALSE','FILL_IN_BLANK','MATCHING')
        and (
          q.correct_answer is null
          or jsonb_typeof(q.correct_answer)='null'
        )
    ) then
      raise exception 'Every automatically graded question needs a correct answer';
    end if;
  end if;
  return new;
end $$;
