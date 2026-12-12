create or replace function public.guard_learning_objective_code()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_code text;
  v_existing_count integer;
begin
  if tg_op='UPDATE'
     and new.code is not distinct from old.code
     and new.lesson_id is not distinct from old.lesson_id then
    return new;
  end if;

  v_code:=upper(btrim(new.code));
  if v_code is null or v_code !~ '^LO(0?[1-9]|[12][0-9]|30)$' then
    raise exception 'Mã mục tiêu phải có định dạng từ LO01 đến LO30.'
      using errcode='23514';
  end if;
  new.code:='LO'||lpad(substring(v_code from 3),2,'0');

  if tg_op='UPDATE'
     and new.code is distinct from old.code
     and exists(select 1 from public.learning_evidence e where e.objective_id=old.id) then
    raise exception 'OBJECTIVE_CODE_LOCKED_EVIDENCE' using errcode='23514';
  end if;

  perform 1 from public.lessons l where l.id=new.lesson_id for update;
  if tg_op='INSERT' then
    select count(*) into v_existing_count
    from public.learning_objectives o where o.lesson_id=new.lesson_id;
  else
    select count(*) into v_existing_count
    from public.learning_objectives o
    where o.lesson_id=new.lesson_id and o.id<>new.id;
  end if;
  if v_existing_count>=30 then
    raise exception 'Mỗi bài học chỉ hỗ trợ tối đa 30 mã mục tiêu (LO01–LO30).'
      using errcode='23514';
  end if;

  return new;
end $$;

drop trigger if exists educmind_learning_objective_code_guard on public.learning_objectives;
create trigger educmind_learning_objective_code_guard
before insert or update of code,lesson_id on public.learning_objectives
for each row execute function public.guard_learning_objective_code();
