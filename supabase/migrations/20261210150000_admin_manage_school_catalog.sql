create table if not exists public.school_grades (
  grade integer primary key check (grade between 1 and 32767)
);

create table if not exists public.school_classes (
  class_name text primary key,
  grade integer not null references public.school_grades(grade) on delete cascade,
  class_number integer not null check (class_number > 0),
  unique (grade, class_number),
  check (length(class_name) <= 100),
  check (class_name = grade::text || 'A' || class_number::text)
);

create table if not exists public.school_subjects (
  name text primary key check (length(btrim(name)) between 1 and 80)
);

insert into public.school_grades (grade)
select generate_series(3, 12)
on conflict do nothing;

insert into public.school_classes (class_name, grade, class_number)
select grade::text || 'A' || class_number::text, grade, class_number
from generate_series(3, 12) as grade
cross join generate_series(1, 5) as class_number
on conflict do nothing;

insert into public.school_subjects (name) values
  ('Tin học'),
  ('Toán học'),
  ('Văn học'),
  ('Vật lý'),
  ('Sinh học'),
  ('Hoá học'),
  ('Giáo dục công dân'),
  ('Ngoại ngữ'),
  ('Địa lý'),
  ('Công nghệ'),
  ('Lịch sử')
on conflict do nothing;

alter table public.classes
  drop constraint if exists classes_grade_check;

alter table public.classes
  add constraint classes_grade_check
  check (grade is null or grade between 1 and 32767);

alter table public.school_grades enable row level security;
alter table public.school_classes enable row level security;
alter table public.school_subjects enable row level security;

drop policy if exists school_grades_read on public.school_grades;
create policy school_grades_read on public.school_grades
  for select to anon, authenticated using (true);

drop policy if exists school_classes_read on public.school_classes;
create policy school_classes_read on public.school_classes
  for select to anon, authenticated using (true);

drop policy if exists school_subjects_read on public.school_subjects;
create policy school_subjects_read on public.school_subjects
  for select to anon, authenticated using (true);

grant select on public.school_grades, public.school_classes, public.school_subjects to anon, authenticated;
revoke insert, update, delete, truncate, references, trigger on public.school_grades, public.school_classes, public.school_subjects from anon, authenticated;

create or replace function public.guard_class_name_and_grade() returns trigger
language plpgsql set search_path=public,pg_temp as $$
declare
  v_grade integer;
  v_grade_numeric numeric;
  v_class_numeric numeric;
begin
  if new.name !~ '^([1-9][0-9]*)A([1-9][0-9]*)$' then
    raise exception 'Mã lớp phải theo dạng X[A]N, ví dụ 10A1.' using errcode='22023';
  end if;
  v_grade_numeric := substring(new.name from '^([0-9]+)A')::numeric;
  v_class_numeric := substring(new.name from 'A([0-9]+)$')::numeric;
  if length(new.name) > 100 or v_grade_numeric > 32767 or v_class_numeric > 2147483647 then
    raise exception 'Khối lớp hoặc số lớp vượt quá giới hạn được hỗ trợ.' using errcode='22023';
  end if;
  v_grade := v_grade_numeric::integer;
  if not exists (
    select 1 from public.school_classes c
    where c.class_name = new.name and c.grade = v_grade
  ) then
    raise exception 'Lớp này không có trong danh mục lớp đang được quản trị.' using errcode='22023';
  end if;
  new.grade := v_grade;
  return new;
end $$;

create or replace function public.guard_course_subject() returns trigger
language plpgsql set search_path=public,pg_temp as $$
begin
  if not exists (select 1 from public.school_subjects s where s.name = new.title) then
    raise exception 'Môn học này không có trong danh mục môn học đang được quản trị.' using errcode='22023';
  end if;
  return new;
end $$;

revoke all on function public.guard_class_name_and_grade() from public,anon,authenticated;
revoke all on function public.guard_course_subject() from public,anon,authenticated;

create or replace function public.create_class_with_subject(
  p_name text,
  p_grade smallint,
  p_school_year text,
  p_subject text
) returns table(class_id uuid,join_code text)
language plpgsql security definer set search_path=public,extensions,pg_temp as $$
declare
  v_class_id uuid;
  v_code text;
  v_name text := btrim(coalesce(p_name,''));
  v_subject text := btrim(coalesce(p_subject,''));
begin
  if auth.uid() is null or public.current_app_role()<>'TEACHER' then
    raise exception 'Only teachers can create a class';
  end if;
  if length(v_name) not between 1 and 100 then
    raise exception 'Class name must be 1–100 characters';
  end if;
  if length(v_subject) not between 1 and 120 then
    raise exception 'Subject name must be 1–120 characters';
  end if;

  insert into public.classes(name,grade,school_year,owner_teacher_id)
  values(v_name,p_grade,nullif(btrim(coalesce(p_school_year,'')),''),auth.uid())
  returning id into v_class_id;

  loop
    v_code := upper(substr(encode(extensions.gen_random_bytes(8),'hex'),1,8));
    exit when not exists(select 1 from public.class_invites where code=v_code);
  end loop;
  insert into public.class_invites(class_id,code,created_by)
  values(v_class_id,v_code,auth.uid());
  insert into public.courses(class_id,title)
  values(v_class_id,v_subject);
  return query select v_class_id,v_code;
end $$;

create or replace function public.update_class_with_subject(
  p_class uuid,
  p_name text,
  p_grade smallint,
  p_school_year text,
  p_subject text
) returns void
language plpgsql security definer set search_path=public,extensions,pg_temp as $$
declare
  v_name text := btrim(coalesce(p_name,''));
  v_subject text := btrim(coalesce(p_subject,''));
  v_course_id uuid;
begin
  if auth.uid() is null or not public.can_manage_class(p_class) then
    raise exception 'Class not found';
  end if;
  if length(v_name) not between 1 and 100 then
    raise exception 'Class name must be 1–100 characters';
  end if;
  if length(v_subject) not between 1 and 120 then
    raise exception 'Subject name must be 1–120 characters';
  end if;

  update public.classes
  set name=v_name,grade=p_grade,school_year=nullif(btrim(coalesce(p_school_year,'')),'')
  where id=p_class and owner_teacher_id=auth.uid() and deleted_at is null;
  if not found then raise exception 'Class not found'; end if;

  select id into v_course_id
  from public.courses
  where class_id=p_class and deleted_at is null
  order by created_at
  limit 1;
  if v_course_id is null then
    insert into public.courses(class_id,title) values(p_class,v_subject);
  else
    update public.courses set title=v_subject where id=v_course_id;
  end if;
end $$;

create or replace function public.admin_save_school_catalog(
  p_grades integer[],
  p_classes text[],
  p_subjects text[],
  p_class_renames jsonb default '[]'::jsonb,
  p_subject_renames jsonb default '[]'::jsonb
) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_item jsonb;
  v_from text;
  v_to text;
  v_old_classes text[];
  v_old_subjects text[];
begin
  perform public.admin_require();
  perform pg_advisory_xact_lock(hashtext('educmind_school_catalog'));

  if coalesce(cardinality(p_grades), 0) = 0 then
    raise exception 'Cần có ít nhất một khối lớp.';
  end if;
  if exists (select 1 from unnest(p_grades) as item(grade) where item.grade is null or item.grade < 1 or item.grade > 32767)
     or (select count(*) from unnest(p_grades) as item(grade))
       <> (select count(distinct item.grade) from unnest(p_grades) as item(grade)) then
    raise exception 'Khối lớp phải là số nguyên từ 1 đến 32767 và không được trùng.';
  end if;
  if exists (
    select 1 from unnest(coalesce(p_classes, '{}'::text[])) as item(class_name)
    where item.class_name is null
       or item.class_name !~ '^([1-9][0-9]*)A([1-9][0-9]*)$'
       or length(item.class_name) > 100
       or substring(item.class_name from '^([0-9]+)A')::numeric > 32767
       or substring(item.class_name from 'A([0-9]+)$')::numeric > 2147483647
       or substring(item.class_name from '^([0-9]+)A')::numeric <> all(p_grades)
  ) then
    raise exception 'Mã lớp phải theo dạng X[A]N, có khối đã khai báo và số lớp trong giới hạn hỗ trợ.';
  end if;
  if (select count(*) from unnest(coalesce(p_classes, '{}'::text[])) as item(class_name))
     <> (select count(distinct item.class_name) from unnest(coalesce(p_classes, '{}'::text[])) as item(class_name)) then
    raise exception 'Danh sách mã lớp bị trùng.';
  end if;
  if coalesce(cardinality(p_subjects), 0) = 0 then
    raise exception 'Cần có ít nhất một môn học.';
  end if;
  if exists (select 1 from unnest(p_subjects) as item(subject) where item.subject is null or length(btrim(item.subject)) not between 1 and 80)
     or (select count(*) from unnest(p_subjects) as item(subject))
       <> (select count(distinct lower(btrim(item.subject))) from unnest(p_subjects) as item(subject)) then
    raise exception 'Tên môn học phải dài 1–80 ký tự và không được trùng.';
  end if;
  if jsonb_typeof(coalesce(p_class_renames, '[]'::jsonb)) <> 'array'
     or jsonb_typeof(coalesce(p_subject_renames, '[]'::jsonb)) <> 'array' then
    raise exception 'Thông tin đổi tên danh mục không hợp lệ.';
  end if;

  select coalesce(array_agg(class_name), '{}'::text[]) into v_old_classes from public.school_classes;
  select coalesce(array_agg(name), '{}'::text[]) into v_old_subjects from public.school_subjects;

  for v_item in select value from jsonb_array_elements(coalesce(p_class_renames, '[]'::jsonb))
  loop
    v_from := v_item->>'from';
    v_to := v_item->>'to';
    if v_from is null or v_to is null or v_from = v_to
       or not (v_from = any(v_old_classes)) or not (v_to = any(coalesce(p_classes, '{}'::text[]))) then
      raise exception 'Thông tin đổi tên lớp không hợp lệ.';
    end if;
  end loop;
  if (select count(*) from jsonb_array_elements(coalesce(p_class_renames, '[]'::jsonb)))
     <> (select count(distinct value->>'from') from jsonb_array_elements(coalesce(p_class_renames, '[]'::jsonb)))
     or (select count(*) from jsonb_array_elements(coalesce(p_class_renames, '[]'::jsonb)))
     <> (select count(distinct value->>'to') from jsonb_array_elements(coalesce(p_class_renames, '[]'::jsonb))) then
    raise exception 'Danh sách đổi tên lớp bị trùng.';
  end if;

  for v_item in select value from jsonb_array_elements(coalesce(p_subject_renames, '[]'::jsonb))
  loop
    v_from := v_item->>'from';
    v_to := v_item->>'to';
    if v_from is null or v_to is null or v_from = v_to
       or not (v_from = any(v_old_subjects))
       or not exists (select 1 from unnest(p_subjects) as item(subject) where item.subject = v_to) then
      raise exception 'Thông tin đổi tên môn học không hợp lệ.';
    end if;
  end loop;
  if (select count(*) from jsonb_array_elements(coalesce(p_subject_renames, '[]'::jsonb)))
     <> (select count(distinct value->>'from') from jsonb_array_elements(coalesce(p_subject_renames, '[]'::jsonb)))
     or (select count(*) from jsonb_array_elements(coalesce(p_subject_renames, '[]'::jsonb)))
     <> (select count(distinct value->>'to') from jsonb_array_elements(coalesce(p_subject_renames, '[]'::jsonb))) then
    raise exception 'Danh sách đổi tên môn học bị trùng.';
  end if;

  insert into public.school_grades(grade)
  select item.grade from unnest(p_grades) as item(grade) on conflict do nothing;
  insert into public.school_classes(class_name, grade, class_number)
  select item.class_name,
    substring(item.class_name from '^([0-9]+)A')::integer,
    substring(item.class_name from 'A([0-9]+)$')::integer
  from unnest(coalesce(p_classes, '{}'::text[])) as item(class_name)
  on conflict (class_name) do update
    set grade=excluded.grade, class_number=excluded.class_number;
  insert into public.school_subjects(name)
  select item.subject from unnest(p_subjects) as item(subject) on conflict do nothing;

  for v_item in select value from jsonb_array_elements(coalesce(p_class_renames, '[]'::jsonb))
  loop
    update public.classes
    set name=v_item->>'to', grade=substring(v_item->>'to' from '^([0-9]+)A')::smallint, updated_at=now()
    where name=v_item->>'from';
  end loop;
  for v_item in select value from jsonb_array_elements(coalesce(p_subject_renames, '[]'::jsonb))
  loop
    update public.courses set title=v_item->>'to', updated_at=now()
    where title=v_item->>'from';
  end loop;

  if exists (
    select 1 from public.classes c
    where c.grade <> all(p_grades)
       or (c.name = any(v_old_classes) and not (c.name = any(coalesce(p_classes, '{}'::text[]))))
  ) then
    raise exception 'Không thể xóa khối hoặc mã lớp đang được lớp học thực tế sử dụng. Hãy đổi tên lựa chọn đó trước.';
  end if;
  if exists (
    select 1 from public.courses c
    where c.title = any(v_old_subjects)
      and not (c.title = any(p_subjects))
  ) then
    raise exception 'Không thể xóa môn học đang được lớp học sử dụng. Hãy đổi tên môn học trước.';
  end if;

  delete from public.school_classes
  where not (class_name = any(coalesce(p_classes, '{}'::text[])));
  delete from public.school_grades
  where not (grade = any(p_grades));
  delete from public.school_subjects
  where not (name = any(p_subjects));

  perform public.admin_audit(
    'UPDATE_SCHOOL_CATALOG',
    'SCHOOL_CATALOG',
    null,
    'Cấu hình khối lớp, lớp học và môn học',
    'SUCCESS',
    jsonb_build_object(
      'grades', to_jsonb(p_grades),
      'classes', to_jsonb(coalesce(p_classes, '{}'::text[])),
      'subjects', to_jsonb(p_subjects),
      'class_renames', coalesce(p_class_renames, '[]'::jsonb),
      'subject_renames', coalesce(p_subject_renames, '[]'::jsonb)
    )
  );

  return jsonb_build_object(
    'grades', (select coalesce(jsonb_agg(grade order by grade), '[]'::jsonb) from public.school_grades),
    'classes', (select coalesce(jsonb_agg(jsonb_build_object('name',class_name,'grade',grade,'number',class_number) order by grade,class_number), '[]'::jsonb) from public.school_classes),
    'subjects', (select coalesce(jsonb_agg(name order by name), '[]'::jsonb) from public.school_subjects)
  );
end $$;

revoke all on function public.admin_save_school_catalog(integer[],text[],text[],jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.admin_save_school_catalog(integer[],text[],text[],jsonb,jsonb) to authenticated;

do $$
declare
  v_table text;
begin
  if exists(select 1 from pg_publication where pubname='supabase_realtime') then
    foreach v_table in array array['school_grades','school_classes','school_subjects'] loop
      if not exists (
        select 1 from pg_publication_tables
        where pubname='supabase_realtime' and schemaname='public' and tablename=v_table
      ) then
        execute format('alter publication supabase_realtime add table public.%I', v_table);
      end if;
    end loop;
  end if;
end $$;

notify pgrst, 'reload schema';
