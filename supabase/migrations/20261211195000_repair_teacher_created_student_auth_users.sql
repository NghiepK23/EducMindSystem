-- Earlier versions inserted teacher-created accounts directly into auth.users,
-- bypassing GoTrue's creation of the matching email identity.
insert into auth.identities (
  provider_id,
  user_id,
  identity_data,
  provider,
  created_at,
  updated_at
)
select
  u.id::text,
  u.id,
  jsonb_build_object(
    'sub', u.id::text,
    'email', u.email,
    'email_verified', u.email_confirmed_at is not null,
    'phone_verified', false
  ),
  'email',
  coalesce(u.created_at, now()),
  coalesce(u.updated_at, now())
from auth.users u
where u.email is not null
  and u.deleted_at is null
  and not u.is_sso_user
  and (
    u.raw_app_meta_data->>'provider' = 'email'
    or coalesce(u.raw_app_meta_data->'providers', '[]'::jsonb) ? 'email'
  )
  and not exists (
    select 1
    from auth.identities i
    where i.user_id = u.id
      and i.provider = 'email'
  )
on conflict do nothing;

drop function if exists public.create_student_account(text, text, text, uuid);

notify pgrst, 'reload schema';
