begin;

alter table public.classes
  add column if not exists admin_locked boolean not null default false;

create or replace function public.can_manage_class(x uuid)
returns boolean language sql stable security definer set search_path=public,pg_temp as $$
  select exists(
    select 1 from public.classes c
    where c.id=x and c.owner_teacher_id=auth.uid()
      and c.deleted_at is null and not c.admin_locked
  )
$$;

create or replace function public.can_access_class(x uuid)
returns boolean language sql stable security definer set search_path=public,pg_temp as $$
  select public.can_manage_class(x) or exists(
    select 1 from public.class_members m
    join public.classes c on c.id=m.class_id
    where m.class_id=x and m.student_id=auth.uid()
      and c.deleted_at is null and not c.admin_locked
  )
$$;

create or replace function public.join_class_with_code(k text)
returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare c uuid;
begin
  if auth.uid() is null or public.current_app_role()<>'STUDENT' then
    raise exception 'Only students can join a class';
  end if;
  select i.class_id into c
  from public.class_invites i
  join public.classes x on x.id=i.class_id
  where upper(i.code)=upper(trim(k)) and i.revoked_at is null
    and (i.expires_at is null or i.expires_at>now())
    and x.deleted_at is null and not x.admin_locked
  limit 1;
  if c is null then raise exception 'Invalid or expired class code'; end if;
  insert into public.class_members(class_id,student_id)
  values(c,auth.uid()) on conflict do nothing;
  return c;
end
$$;

drop function if exists public.admin_list_classes();
create function public.admin_list_classes()
returns table(
  class_id uuid,
  class_name text,
  grade smallint,
  school_year text,
  owner_id uuid,
  owner_name text,
  owner_email text,
  member_count bigint,
  class_locked boolean,
  updated_at timestamptz
) language plpgsql stable security definer set search_path=public,pg_temp as $$
begin
  perform public.admin_require();
  return query
  select c.id,c.name,c.grade,c.school_year,c.owner_teacher_id,
    coalesce(p.full_name,''),p.email,
    count(cm.student_id),c.admin_locked,c.updated_at
  from public.classes c
  left join public.profiles p on p.id=c.owner_teacher_id
  left join public.class_members cm on cm.class_id=c.id
  group by c.id,c.name,c.grade,c.school_year,c.owner_teacher_id,p.full_name,p.email,
    c.admin_locked,c.updated_at,c.deleted_at
  order by c.deleted_at nulls first,c.updated_at desc;
end
$$;

grant execute on function public.admin_list_classes() to authenticated;

create or replace function public.admin_lock_class(p_class_id uuid,p_locked boolean)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare v_name text;
begin
  perform public.admin_require();
  select name into v_name from public.classes where id=p_class_id;
  if v_name is null then raise exception 'Không tìm thấy lớp học'; end if;
  update public.classes
  set admin_locked=p_locked,updated_at=now()
  where id=p_class_id;
  perform public.admin_audit(
    case when p_locked then 'LOCK_CLASS' else 'UNLOCK_CLASS' end,
    'CLASS',p_class_id,coalesce(v_name,''),'SUCCESS',
    jsonb_build_object('locked',p_locked)
  );
end
$$;

notify pgrst, 'reload schema';
commit;
