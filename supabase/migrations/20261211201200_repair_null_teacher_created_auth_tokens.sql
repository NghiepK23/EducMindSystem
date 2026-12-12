-- Legacy teacher-created users bypassed GoTrue and left token fields NULL.
-- GoTrue expects empty strings for these email-auth token columns.
update auth.users u
set confirmation_token = coalesce(u.confirmation_token, ''),
    recovery_token = coalesce(u.recovery_token, ''),
    email_change_token_new = coalesce(u.email_change_token_new, ''),
    email_change = coalesce(u.email_change, '')
where u.email is not null
  and u.email_confirmed_at is not null
  and u.deleted_at is null
  and not u.is_sso_user
  and (
    u.raw_app_meta_data->>'provider' = 'email'
    or coalesce(u.raw_app_meta_data->'providers', '[]'::jsonb) ? 'email'
  )
  and (
    u.confirmation_token is null
    or u.recovery_token is null
    or u.email_change_token_new is null
    or u.email_change is null
  );
