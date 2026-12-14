create or replace function public.account_exists_for_password_recovery(p_email text)
returns boolean
language plpgsql
security definer
set search_path=public,extensions,pg_temp
as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
begin
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Email không hợp lệ';
  end if;

  return exists (
    select 1
    from auth.users u
    where lower(btrim(coalesce(u.email, ''))) = v_email
      and u.deleted_at is null
  );
end;
$$;

revoke all on function public.account_exists_for_password_recovery(text) from public;
grant execute on function public.account_exists_for_password_recovery(text) to anon,authenticated;

notify pgrst, 'reload schema';
