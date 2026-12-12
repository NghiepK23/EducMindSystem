insert into public.profiles(id,email,full_name,role)
select
  u.id,
  u.email,
  coalesce(u.raw_user_meta_data->>'full_name','Quản trị viên'),
  'ADMIN'::public.app_role
from auth.users u
where lower(u.email)=lower('hoihnghiep92@gmail.com')
on conflict(id) do update
set email=excluded.email,
    full_name=case
      when public.profiles.full_name is null or btrim(public.profiles.full_name)=''
      then excluded.full_name
      else public.profiles.full_name
    end,
    role='ADMIN'::public.app_role,
    updated_at=now();

update auth.users
set email_confirmed_at=coalesce(email_confirmed_at,now()),
    banned_until=null,
    updated_at=now(),
    raw_app_meta_data=coalesce(raw_app_meta_data,'{}'::jsonb)||jsonb_build_object('educmind_role','ADMIN')
where lower(email)=lower('hoihnghiep92@gmail.com');
