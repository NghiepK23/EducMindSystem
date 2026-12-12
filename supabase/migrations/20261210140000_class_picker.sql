-- Keep a class code's stored grade synchronized with its selected name.
update public.classes
set grade = substring(name from '^([0-9]+)A')::smallint
where name ~ '^(3|4|5|6|7|8|9|10|11|12)A[1-5]$'
  and grade is distinct from substring(name from '^([0-9]+)A')::smallint;

create function public.guard_class_name_and_grade() returns trigger
language plpgsql set search_path=public,pg_temp as $$
declare
  v_grade smallint;
begin
  if new.name !~ '^(3|4|5|6|7|8|9|10|11|12)A[1-5]$' then
    raise exception 'Hãy chọn lớp theo dạng Khối 3–12, lớp A1–A5.' using errcode='22023';
  end if;
  v_grade := substring(new.name from '^([0-9]+)A')::smallint;
  new.grade := v_grade;
  return new;
end $$;

create trigger classes_validate_name_on_insert
before insert on public.classes
for each row execute function public.guard_class_name_and_grade();

create trigger classes_validate_name_on_update
before update of name,grade on public.classes
for each row execute function public.guard_class_name_and_grade();

revoke all on function public.guard_class_name_and_grade() from public,anon,authenticated;
