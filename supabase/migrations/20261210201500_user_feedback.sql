begin;

create table public.user_feedback (
  id uuid primary key,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  sender_role public.app_role not null check (sender_role in ('TEACHER', 'STUDENT')),
  title text not null check (length(btrim(title)) between 1 and 200),
  content text not null check (length(btrim(content)) between 1 and 5000),
  attachments jsonb not null default '[]'::jsonb check (jsonb_typeof(attachments) = 'array'),
  created_at timestamptz not null default now()
);

create index user_feedback_created_at_idx on public.user_feedback(created_at desc);
alter table public.user_feedback enable row level security;
revoke all on public.user_feedback from public, anon, authenticated;

create policy user_feedback_admin_read on public.user_feedback
  for select to authenticated
  using (public.current_app_role() = 'ADMIN');

create or replace function public.user_feedback_file_referenced(p_path text)
returns boolean
language sql stable security definer set search_path=public,pg_temp as $$
  select exists (
    select 1
    from public.user_feedback f,
      jsonb_array_elements(f.attachments) as attachment(value)
    where attachment.value->>'storage_path' = p_path
      and (public.current_app_role() = 'ADMIN' or f.sender_id = auth.uid())
  )
$$;

revoke all on function public.user_feedback_file_referenced(text) from public, anon;
grant execute on function public.user_feedback_file_referenced(text) to authenticated;

create or replace function public.submit_user_feedback(
  p_feedback_id uuid,
  p_title text,
  p_content text,
  p_attachments jsonb default '[]'::jsonb
) returns uuid
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_role public.app_role;
  v_attachments jsonb := coalesce(p_attachments, '[]'::jsonb);
  v_total_size bigint;
begin
  if auth.uid() is null then raise exception 'Bạn cần đăng nhập để gửi góp ý'; end if;
  v_role := public.current_app_role();
  if v_role not in ('TEACHER', 'STUDENT') then
    raise exception 'Chỉ giáo viên và học sinh mới được gửi góp ý';
  end if;
  if p_feedback_id is null then raise exception 'Mã góp ý không hợp lệ'; end if;
  if length(btrim(coalesce(p_title, ''))) not between 1 and 200 then
    raise exception 'Tiêu đề phải có từ 1 đến 200 ký tự';
  end if;
  if length(btrim(coalesce(p_content, ''))) not between 1 and 5000 then
    raise exception 'Nội dung phải có từ 1 đến 5000 ký tự';
  end if;
  if jsonb_typeof(v_attachments) is distinct from 'array' then
    raise exception 'Danh sách tệp đính kèm không hợp lệ';
  end if;
  if jsonb_array_length(v_attachments) > 10 then
    raise exception 'Tối đa 10 tệp đính kèm';
  end if;
  if exists (
    select 1
    from jsonb_array_elements(v_attachments) as items(item)
    where jsonb_typeof(item) <> 'object'
      or coalesce(item->>'storage_path', '') !~ (
        '^' || auth.uid()::text || '/' || p_feedback_id::text || '/[A-Za-z0-9._-]+$'
      )
      or length(btrim(coalesce(item->>'file_name', ''))) not between 1 and 200
      or not (
        case coalesce(item->>'kind', '')
          when 'image' then coalesce(item->>'mime_type', '') in ('image/png','image/jpeg','image/gif','image/webp','image/avif')
          when 'audio' then coalesce(item->>'mime_type', '') in ('audio/mpeg','audio/wav','audio/ogg','audio/mp4','audio/aac')
          when 'video' then coalesce(item->>'mime_type', '') in ('video/mp4','video/webm','video/ogg','video/quicktime')
          else false
        end
      )
      or not (
        case
          when coalesce(item->>'size', '') ~ '^[1-9][0-9]{0,7}$'
            then (item->>'size')::bigint between 1 and 52428800
          else false
        end
      )
      or not exists (
        select 1 from storage.objects stored_object
        where stored_object.bucket_id = 'user-feedback-files'
          and stored_object.name = item->>'storage_path'
      )
  ) then
    raise exception 'Thông tin tệp đính kèm không hợp lệ hoặc tệp chưa tải lên';
  end if;

  select coalesce(sum((item->>'size')::bigint), 0)
    into v_total_size
  from jsonb_array_elements(v_attachments) as items(item);
  if v_total_size > 52428800 then
    raise exception 'Tổng dung lượng tệp đính kèm tối đa 50 MB';
  end if;

  insert into public.user_feedback(id, sender_id, sender_role, title, content, attachments)
  values (p_feedback_id, auth.uid(), v_role, btrim(p_title), btrim(p_content), v_attachments);

  insert into public.notifications(user_id, type, title, content, payload)
  select p.id, 'USER_FEEDBACK', 'Có góp ý mới', btrim(p_title),
    jsonb_build_object('page', 'feedback', 'feedback_id', p_feedback_id)
  from public.profiles p
  where p.role = 'ADMIN';

  return p_feedback_id;
end
$$;

revoke all on function public.submit_user_feedback(uuid,text,text,jsonb) from public, anon;
grant execute on function public.submit_user_feedback(uuid,text,text,jsonb) to authenticated;

create or replace function public.admin_list_user_feedback()
returns table(
  feedback_id uuid,
  sender_name text,
  sender_email text,
  sender_role text,
  title text,
  content text,
  attachments jsonb,
  created_at timestamptz
)
language plpgsql stable security definer set search_path=public,pg_temp as $$
begin
  perform public.admin_require();
  return query
  select f.id, coalesce(p.full_name, ''), p.email, f.sender_role::text,
    f.title, f.content, f.attachments, f.created_at
  from public.user_feedback f
  join public.profiles p on p.id = f.sender_id
  order by f.created_at desc
  limit 100;
end
$$;

revoke all on function public.admin_list_user_feedback() from public, anon;
grant execute on function public.admin_list_user_feedback() to authenticated;

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values (
  'user-feedback-files', 'user-feedback-files', false, 52428800,
  array[
    'image/png','image/jpeg','image/gif','image/webp','image/avif',
    'audio/mpeg','audio/wav','audio/ogg','audio/mp4','audio/aac',
    'video/mp4','video/webm','video/ogg','video/quicktime'
  ]
)
on conflict(id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists user_feedback_files_insert on storage.objects;
create policy user_feedback_files_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'user-feedback-files'
    and public.current_app_role() in ('TEACHER', 'STUDENT')
    and (storage.foldername(name))[1] = auth.uid()::text
    and (storage.foldername(name))[2] ~ '^[0-9a-f-]{36}$'
  );

drop policy if exists user_feedback_files_read on storage.objects;
create policy user_feedback_files_read on storage.objects
  for select to authenticated
  using (
    bucket_id = 'user-feedback-files'
    and (
      public.current_app_role() = 'ADMIN'
      or (
        public.current_app_role() in ('TEACHER', 'STUDENT')
        and (storage.foldername(name))[1] = auth.uid()::text
      )
    )
  );

drop policy if exists user_feedback_files_delete on storage.objects;
create policy user_feedback_files_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'user-feedback-files'
    and (
      public.current_app_role() = 'ADMIN'
      or (
        public.current_app_role() in ('TEACHER', 'STUDENT')
        and (storage.foldername(name))[1] = auth.uid()::text
        and not public.user_feedback_file_referenced(name)
      )
    )
  );

notify pgrst, 'reload schema';
commit;
