begin;

create or replace function public.admin_transfer_teacher_classes(
  p_teacher_id uuid,
  p_transfers jsonb
) returns integer
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare
  v_teacher_role text;
  v_owned_count integer;
  v_transfer_count integer;
  v_unique_class_count integer;
  v_transfer record;
begin
  perform public.admin_require();

  if p_teacher_id is null or jsonb_typeof(p_transfers) is distinct from 'array' then
    raise exception 'Danh sách chuyển lớp không hợp lệ';
  end if;

  select role::text into v_teacher_role
  from public.profiles
  where id=p_teacher_id
  for update;
  if v_teacher_role is distinct from 'TEACHER' then
    raise exception 'Tài khoản cần xóa không còn là giáo viên';
  end if;

  perform c.id
  from public.classes c
  where c.owner_teacher_id=p_teacher_id
  order by c.id
  for update;

  select count(*)::integer into v_owned_count
  from public.classes
  where owner_teacher_id=p_teacher_id;

  select count(*)::integer,count(distinct transfer.class_id)::integer
    into v_transfer_count,v_unique_class_count
  from jsonb_to_recordset(p_transfers) as transfer(class_id uuid,teacher_id uuid);

  if v_transfer_count<>v_owned_count or v_unique_class_count<>v_transfer_count then
    raise exception 'Danh sách phải phân công đúng một giáo viên nhận cho tất cả lớp hiện do giáo viên này quản lý';
  end if;

  if exists(
    select 1
    from jsonb_to_recordset(p_transfers) as transfer(class_id uuid,teacher_id uuid)
    where transfer.class_id is null
      or transfer.teacher_id is null
      or transfer.teacher_id=p_teacher_id
      or not exists(
        select 1 from public.profiles p
        where p.id=transfer.teacher_id and p.role='TEACHER' and not p.account_locked
      )
  ) then
    raise exception 'Mỗi lớp phải được chuyển cho một giáo viên khác đang hoạt động';
  end if;

  if exists(
    select 1
    from jsonb_to_recordset(p_transfers) as transfer(class_id uuid,teacher_id uuid)
    left join public.classes c
      on c.id=transfer.class_id and c.owner_teacher_id=p_teacher_id
    where c.id is null
  ) then
    raise exception 'Danh sách lớp đã thay đổi. Hãy tải lại và thử lại';
  end if;

  for v_transfer in
    select transfer.class_id,transfer.teacher_id
    from jsonb_to_recordset(p_transfers) as transfer(class_id uuid,teacher_id uuid)
    order by transfer.class_id
  loop
    perform public.admin_transfer_class(v_transfer.class_id,v_transfer.teacher_id);
  end loop;

  return v_owned_count;
end
$$;

revoke all on function public.admin_transfer_teacher_classes(uuid,jsonb) from public,anon;
grant execute on function public.admin_transfer_teacher_classes(uuid,jsonb) to authenticated;

notify pgrst, 'reload schema';
commit;
