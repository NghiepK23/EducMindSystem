begin;

drop function if exists public.admin_list_classes();
create function public.admin_list_classes()
returns table(
  class_id uuid,
  class_name text,
  grade smallint,
  school_year text,
  subject text,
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
  select c.id,c.name,c.grade,c.school_year,coalesce(course_subject.title,''),
    c.owner_teacher_id,coalesce(p.full_name,''),p.email,
    count(cm.student_id),c.admin_locked,c.updated_at
  from public.classes c
  left join lateral (
    select crs.title
    from public.courses crs
    where crs.class_id=c.id and crs.deleted_at is null
    order by crs.created_at
    limit 1
  ) course_subject on true
  left join public.profiles p on p.id=c.owner_teacher_id
  left join public.class_members cm on cm.class_id=c.id
  group by c.id,c.name,c.grade,c.school_year,course_subject.title,
    c.owner_teacher_id,p.full_name,p.email,c.admin_locked,c.updated_at,c.deleted_at
  order by c.deleted_at nulls first,c.updated_at desc;
end
$$;

revoke all on function public.admin_list_classes() from public,anon;
grant execute on function public.admin_list_classes() to authenticated;

create or replace function public.admin_send_notification(
  p_user_id uuid,
  p_title text,
  p_content text,
  p_broadcast_id uuid,
  p_attachments jsonb default '[]'::jsonb,
  p_action text default null
) returns integer
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_attachments jsonb := coalesce(p_attachments,'[]'::jsonb);
  v_count integer;
begin
  perform public.admin_require();
  if p_broadcast_id is null then raise exception 'Mã thông báo không hợp lệ'; end if;
  if length(btrim(coalesce(p_title,''))) not between 1 and 200 then
    raise exception 'Tiêu đề phải có từ 1 đến 200 ký tự';
  end if;
  if length(btrim(coalesce(p_content,''))) not between 1 and 5000 then
    raise exception 'Nội dung phải có từ 1 đến 5000 ký tự';
  end if;
  if jsonb_typeof(v_attachments)<>'array' then
    raise exception 'Danh sách tư liệu không hợp lệ hoặc vượt quá 10 mục';
  end if;
  if jsonb_array_length(v_attachments)>10 then
    raise exception 'Danh sách tư liệu không hợp lệ hoặc vượt quá 10 mục';
  end if;
  if p_user_id is not null and not exists(select 1 from public.profiles where id=p_user_id) then
    raise exception 'Không tìm thấy người nhận thông báo';
  end if;
  if p_action is not null and p_action<>'CHANGE_PASSWORD' then
    raise exception 'Loại thao tác thông báo không hợp lệ';
  end if;
  if p_action='CHANGE_PASSWORD' and (p_user_id is null or jsonb_array_length(v_attachments)>0) then
    raise exception 'Yêu cầu đổi mật khẩu chỉ được gửi riêng cho một tài khoản';
  end if;
  if exists(
    select 1
    from jsonb_array_elements(v_attachments) item
    where jsonb_typeof(item)<>'object'
      or coalesce(item->>'kind','') not in ('image','audio','video','link')
      or (item->>'kind'='link' and (
        coalesce(item->>'url','') !~* '^https?://'
        or length(item->>'url')>2048
      ))
      or (item->>'kind' in ('image','audio','video') and (
        coalesce(item->>'storage_path','') !~ ('^'||p_broadcast_id::text||'/[A-Za-z0-9._-]+$')
        or coalesce(item->>'mime_type','') !~* ('^'||(item->>'kind')||'/')
        or coalesce(item->>'file_name','')=''
      ))
  ) then
    raise exception 'Thông tin tư liệu đính kèm không hợp lệ';
  end if;

  insert into public.notifications(user_id,type,title,content,payload)
  select p.id,'ADMIN_MESSAGE',btrim(p_title),btrim(p_content),
    jsonb_build_object('broadcast_id',p_broadcast_id,'attachments',v_attachments)
      || case when p_action is null then '{}'::jsonb else jsonb_build_object('action',p_action) end
  from public.profiles p
  where (p_user_id is null and p.id<>auth.uid()) or p.id=p_user_id;
  get diagnostics v_count = row_count;
  if v_count=0 then raise exception 'Không có người nhận để gửi thông báo'; end if;

  perform public.admin_audit(
    'SEND_ADMIN_NOTIFICATION','NOTIFICATION',p_broadcast_id,
    case when p_user_id is null then 'Tất cả người dùng' else btrim(p_title) end,
    'SUCCESS',
    jsonb_build_object('recipient_count',v_count,'attachment_count',jsonb_array_length(v_attachments),'target_user_id',p_user_id)
  );
  return v_count;
end
$$;

revoke all on function public.admin_send_notification(uuid,text,text,uuid,jsonb,text) from public,anon;
grant execute on function public.admin_send_notification(uuid,text,text,uuid,jsonb,text) to authenticated;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values(
  'admin-notification-files','admin-notification-files',false,52428800,
  array[
    'image/png','image/jpeg','image/gif','image/webp','image/avif',
    'audio/mpeg','audio/wav','audio/ogg','audio/mp4','audio/aac',
    'video/mp4','video/webm','video/ogg','video/quicktime'
  ]
)
on conflict(id) do update set
  public=false,
  file_size_limit=excluded.file_size_limit,
  allowed_mime_types=excluded.allowed_mime_types;

drop policy if exists admin_notification_files_insert on storage.objects;
create policy admin_notification_files_insert on storage.objects
  for insert to authenticated
  with check(bucket_id='admin-notification-files' and public.current_app_role()='ADMIN');

drop policy if exists admin_notification_files_read on storage.objects;
create policy admin_notification_files_read on storage.objects
  for select to authenticated
  using(
    bucket_id='admin-notification-files'
    and (
      public.current_app_role()='ADMIN'
      or exists(
        select 1
        from public.notifications n
        where n.user_id=auth.uid()
          and n.type='ADMIN_MESSAGE'
          and n.payload->>'broadcast_id'=(storage.foldername(name))[1]
      )
    )
  );

drop policy if exists admin_notification_files_delete on storage.objects;
create policy admin_notification_files_delete on storage.objects
  for delete to authenticated
  using(bucket_id='admin-notification-files' and public.current_app_role()='ADMIN');

notify pgrst, 'reload schema';
commit;
