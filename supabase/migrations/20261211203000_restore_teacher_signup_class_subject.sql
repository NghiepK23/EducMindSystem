-- Restore the teacher signup provisioning lost when auth_user_profile() was
-- overwritten by administrator migrations. Backfill existing affected accounts.

create or replace function public.auth_user_profile()
returns trigger
language plpgsql
security definer
set search_path=public,extensions,pg_temp
as $$
declare
  v_role public.app_role := 'STUDENT';
  v_class_name text;
  v_subject_name text;
  v_grade integer;
  v_class_id uuid;
  v_code text;
  v_course_id uuid;
begin
  if upper(btrim(coalesce(new.raw_user_meta_data->>'role',''))) in ('TEACHER','T') then
    v_role := 'TEACHER';
  end if;

  insert into public.profiles(id,email,full_name,role)
  values(
    new.id,
    coalesce(new.email,''),
    coalesce(new.raw_user_meta_data->>'full_name',''),
    v_role
  )
  on conflict(id) do update set
    email=excluded.email,
    full_name=excluded.full_name;

  if tg_op='INSERT' and v_role='TEACHER' then
    v_class_name := btrim(coalesce(new.raw_user_meta_data->>'teacher_class_name',''));
    v_subject_name := btrim(coalesce(new.raw_user_meta_data->>'teacher_subject_name',''));

    if v_class_name<>'' or v_subject_name<>'' then
      if length(v_class_name) not between 1 and 100 then
        raise exception 'Teacher signup class name must be 1–100 characters';
      end if;
      if length(v_subject_name) not between 1 and 120 then
        raise exception 'Teacher signup subject name must be 1–120 characters';
      end if;
      if not exists (
        select 1
        from public.school_classes
        where class_name=v_class_name
      ) then
        raise exception 'Teacher signup class is not in the school catalog';
      end if;
      if not exists (
        select 1
        from public.school_subjects
        where name=v_subject_name
      ) then
        raise exception 'Teacher signup subject is not in the school catalog';
      end if;

      v_grade := substring(v_class_name from '^([0-9]+)A')::integer;

      select c.id
      into v_class_id
      from public.classes c
      where c.owner_teacher_id=new.id
        and c.name=v_class_name
        and c.deleted_at is null
      order by c.created_at
      limit 1;

      if v_class_id is null then
        insert into public.classes(name,grade,owner_teacher_id)
        values(v_class_name,v_grade,new.id)
        returning id into v_class_id;
      else
        update public.classes
        set grade=v_grade
        where id=v_class_id;
      end if;

      if not exists (
        select 1
        from public.class_invites
        where class_id=v_class_id
          and revoked_at is null
          and (expires_at is null or expires_at>now())
      ) then
        loop
          v_code := upper(substr(encode(extensions.gen_random_bytes(8),'hex'),1,8));
          exit when not exists(select 1 from public.class_invites where code=v_code);
        end loop;
        insert into public.class_invites(class_id,code,created_by)
        values(v_class_id,v_code,new.id);
      end if;

      select co.id
      into v_course_id
      from public.courses co
      where co.class_id=v_class_id
        and co.deleted_at is null
      order by co.created_at
      limit 1;

      if v_course_id is null then
        insert into public.courses(class_id,title)
        values(v_class_id,v_subject_name);
      else
        update public.courses
        set title=v_subject_name
        where id=v_course_id;
      end if;
    end if;
  end if;

  return new;
end;
$$;

do $$
declare
  v_user record;
  v_class_name text;
  v_subject_name text;
  v_grade integer;
  v_class_id uuid;
  v_course_id uuid;
  v_code text;
begin
  for v_user in
    select u.id,
           btrim(coalesce(u.raw_user_meta_data->>'teacher_class_name','')) as class_name,
           btrim(coalesce(u.raw_user_meta_data->>'teacher_subject_name','')) as subject_name
    from auth.users u
    join public.profiles p on p.id=u.id
    where p.role='TEACHER'
  loop
    v_class_name := v_user.class_name;
    v_subject_name := v_user.subject_name;

    if v_class_name='' or v_subject_name='' then
      continue;
    end if;
    if not exists (
      select 1 from public.school_classes where class_name=v_class_name
    ) then
      continue;
    end if;
    if not exists (
      select 1 from public.school_subjects where name=v_subject_name
    ) then
      continue;
    end if;

    v_grade := substring(v_class_name from '^([0-9]+)A')::integer;

    select c.id
    into v_class_id
    from public.classes c
    where c.owner_teacher_id=v_user.id
      and c.name=v_class_name
      and c.deleted_at is null
    order by c.created_at
    limit 1;

    if v_class_id is null then
      insert into public.classes(name,grade,owner_teacher_id)
      values(v_class_name,v_grade,v_user.id)
      returning id into v_class_id;
    else
      update public.classes
      set grade=v_grade
      where id=v_class_id;
    end if;

    if not exists (
      select 1
      from public.class_invites
      where class_id=v_class_id
        and revoked_at is null
        and (expires_at is null or expires_at>now())
    ) then
      loop
        v_code := upper(substr(encode(extensions.gen_random_bytes(8),'hex'),1,8));
        exit when not exists(select 1 from public.class_invites where code=v_code);
      end loop;
      insert into public.class_invites(class_id,code,created_by)
      values(v_class_id,v_code,v_user.id);
    end if;

    select co.id
    into v_course_id
    from public.courses co
    where co.class_id=v_class_id
      and co.deleted_at is null
    order by co.created_at
    limit 1;

    if v_course_id is null then
      insert into public.courses(class_id,title)
      values(v_class_id,v_subject_name);
    else
      update public.courses
      set title=v_subject_name
      where id=v_course_id;
    end if;
  end loop;
end;
$$;
