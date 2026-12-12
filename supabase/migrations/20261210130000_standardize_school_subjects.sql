-- Keep course subjects aligned with the supported school-subject list.
update public.courses
set title = 'Tin học'
where title ~ '^Tin học (3|4|5|6|7|8|9|10|11|12)$';

create function public.guard_course_subject() returns trigger
language plpgsql set search_path=public,pg_temp as $$
begin
  if new.title not in (
    'Tin học',
    'Toán học',
    'Văn học',
    'Vật lý',
    'Sinh học',
    'Hoá học',
    'Giáo dục công dân',
    'Ngoại ngữ',
    'Địa lý',
    'Công nghệ',
    'Lịch sử'
  ) then
    raise exception 'Choose a subject from the supported list' using errcode='22023';
  end if;
  return new;
end $$;

create trigger courses_validate_subject
before insert or update of title on public.courses
for each row execute function public.guard_course_subject();

revoke all on function public.guard_course_subject() from public,anon,authenticated;
