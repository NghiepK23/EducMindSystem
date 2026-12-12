begin;

create or replace function public.admin_send_notification_to_recipients(
  p_user_ids uuid[],
  p_role text,
  p_title text,
  p_content text,
  p_broadcast_id uuid,
  p_attachments jsonb default '[]'::jsonb
) returns integer
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_attachments jsonb := coalesce(p_attachments,'[]'::jsonb);
  v_count integer;
  v_mode text;
begin
  perform public.admin_require();
  if p_broadcast_id is null then raise exception 'Mã thông báo không hợp lệ'; end if;
  if length(btrim(coalesce(p_title,''))) not between 1 and 200 then
    raise exception 'Tiêu đề phải có từ 1 đến 200 ký tự';
  end if;
  if length(btrim(coalesce(p_content,''))) not between 1 and 5000 then
    raise exception 'Nội dung phải có từ 1 đến 5000 ký tự';
  end if;
  if (p_user_ids is not null and p_role is not null)
     or (p_user_ids is not null and cardinality(p_user_ids)=0) then
    raise exception 'Cách chọn người nhận không hợp lệ';
  end if;
  if p_user_ids is not null then
    v_mode := 'USERS';
    select count(*) into v_count
    from public.profiles p
    where p.id=any(p_user_ids)
      and p.role::text in ('TEACHER','STUDENT');
    if v_count<>cardinality(p_user_ids) then
      raise exception 'Chỉ được chọn tài khoản giáo viên hoặc học sinh';
    end if;
  elsif p_role is not null then
    if p_role not in ('TEACHER','STUDENT') then
      raise exception 'Chỉ có thể gửi theo vai trò giáo viên hoặc học sinh';
    end if;
    v_mode := 'ROLE';
  else
    v_mode := 'ALL';
  end if;
  if jsonb_typeof(v_attachments)<>'array' then
    raise exception 'Danh sách tư liệu không hợp lệ hoặc vượt quá 10 mục';
  end if;
  if jsonb_array_length(v_attachments)>10 then
    raise exception 'Danh sách tư liệu không hợp lệ hoặc vượt quá 10 mục';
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
  from public.profiles p
  where (v_mode='ALL' and p.id<>auth.uid())
     or (v_mode='USERS' and p.id=any(p_user_ids))
     or (v_mode='ROLE' and p.role::text=p_role and p.role::text in ('TEACHER','STUDENT'));
  get diagnostics v_count = row_count;
  if v_count=0 then raise exception 'Không có người nhận phù hợp'; end if;

  perform public.admin_audit(
    'SEND_ADMIN_NOTIFICATION','NOTIFICATION',p_broadcast_id,
    case
      when v_mode='ALL' then 'Tất cả người dùng'
      when v_mode='ROLE' then 'Vai trò '||case p_role when 'TEACHER' then 'Giáo viên' else 'Học sinh' end
      else v_count||' tài khoản được chọn'
    end,
    'SUCCESS',
    jsonb_build_object(
      'recipient_count',v_count,
      'attachment_count',jsonb_array_length(v_attachments),
      'recipient_mode',v_mode,
      'target_role',case when v_mode='ROLE' then p_role else null end
    )
  );
  return v_count;
end
$$;

revoke all on function public.admin_send_notification_to_recipients(uuid[],text,text,text,uuid,jsonb) from public,anon;
grant execute on function public.admin_send_notification_to_recipients(uuid[],text,text,text,uuid,jsonb) to authenticated;

commit;
