drop index if exists public.profiles_email_lower_uq;
create unique index profiles_email_normalized_uq
  on public.profiles (lower(btrim(email)));

create or replace function public.create_student_account(
  p_email text,
  p_full_name text,
  p_password text,
  p_class_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path=public,extensions,pg_temp
as $$
declare
  v_id uuid;
  v_email text := lower(btrim(coalesce(p_email,'')));
begin
  if auth.uid() is null or public.current_app_role()<>'TEACHER' then
    raise exception 'Only teachers can create student accounts';
  end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Email không hợp lệ';
  end if;
  if length(coalesce(p_password,'')) < 6 then
    raise exception 'Mật khẩu phải có ít nhất 6 ký tự';
  end if;
  if length(btrim(coalesce(p_full_name,''))) < 2 then
    raise exception 'Nhập họ tên học sinh';
  end if;
  if exists(
    select 1 from auth.users u
    where lower(btrim(u.email))=v_email and u.deleted_at is null
  ) or exists(
    select 1 from public.profiles p
    where lower(btrim(p.email))=v_email
  ) then
    raise exception 'Email đã được sử dụng cho một tài khoản khác';
  end if;
  if p_class_id is not null and not public.can_manage_class(p_class_id) then
    raise exception 'Bạn không quản lý lớp này';
  end if;

  v_id := gen_random_uuid();
  insert into auth.users(
    id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,
    raw_app_meta_data,raw_user_meta_data,created_at,updated_at
  )
  values(
    v_id,'00000000-0000-0000-0000-000000000000','authenticated','authenticated',
    v_email,extensions.crypt(p_password,extensions.gen_salt('bf')),now(),
    '{"provider":"email","providers":["email"]}',
    jsonb_build_object('sub',v_id::text,'full_name',btrim(p_full_name)),
    now(),now()
  );
  if p_class_id is not null then
    insert into public.class_members(class_id,student_id)
    values(p_class_id,v_id) on conflict do nothing;
  end if;
  return v_id;
end
$$;

revoke all on function public.create_student_account(text,text,text,uuid) from public,anon;
grant execute on function public.create_student_account(text,text,text,uuid) to authenticated;

notify pgrst, 'reload schema';
