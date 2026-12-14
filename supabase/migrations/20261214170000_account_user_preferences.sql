begin;

insert into storage.buckets(id,name,public,file_size_limit)
values('account-preference-files','account-preference-files',false,15000000)
on conflict(id) do update
  set public=false,file_size_limit=excluded.file_size_limit;

drop policy if exists "account preference files access own" on storage.objects;
create policy "account preference files access own"
on storage.objects for all to authenticated
using (
  bucket_id='account-preference-files'
  and (storage.foldername(name))[1]=auth.uid()::text
  and name=(auth.uid()::text || '/assignment-custom-sound')
)
with check (
  bucket_id='account-preference-files'
  and (storage.foldername(name))[1]=auth.uid()::text
  and name=(auth.uid()::text || '/assignment-custom-sound')
);

create table public.account_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  preferences jsonb not null default '{}'::jsonb check (jsonb_typeof(preferences) = 'object'),
  updated_at timestamptz not null default now()
);

alter table public.account_preferences enable row level security;
revoke all on public.account_preferences from public, anon, authenticated;

create or replace function public.account_preferences_get()
returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_preferences jsonb;
begin
  if auth.uid() is null or coalesce(public.current_app_role()::text,'') not in ('TEACHER','STUDENT','ADMIN') then
    raise exception 'Account preferences unavailable';
  end if;

  select p.preferences into v_preferences
  from public.account_preferences p
  where p.user_id=auth.uid();

  return coalesce(v_preferences,'{}'::jsonb);
end
$$;

create or replace function public.account_preferences_set(p_preferences jsonb)
returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_role text := coalesce(public.current_app_role()::text,'');
  v_preferences jsonb;
  v_key text;
  v_value jsonb;
begin
  if auth.uid() is null or v_role not in ('TEACHER','STUDENT','ADMIN')
     or p_preferences is null or jsonb_typeof(p_preferences) <> 'object'
     or p_preferences = '{}'::jsonb then
    raise exception 'Invalid account preference request' using errcode='22023';
  end if;

  if p_preferences - array[
    'theme','avatar','background','honorific','honorific_choice','first_setup_complete',
    'report_org','schedule_state','assignment_track','assignment_custom_sound_path',
    'assignment_custom_sound_name','selected_class'
  ] <> '{}'::jsonb then
    raise exception 'Unknown account preference' using errcode='22023';
  end if;

  for v_key,v_value in select key,value from jsonb_each(p_preferences) loop
    if v_key in ('theme','avatar','background','honorific','honorific_choice','assignment_track','assignment_custom_sound_path','assignment_custom_sound_name','selected_class')
       and jsonb_typeof(v_value) <> 'string' then
      raise exception 'Invalid account preference value' using errcode='22023';
    end if;

    if v_key = 'theme' and v_value #>> '{}' not in ('light','dark') then
      raise exception 'Invalid theme preference' using errcode='22023';
    elsif v_key = 'avatar' and (
      length(v_value #>> '{}') > 1500000
      or ((v_value #>> '{}') <> '' and (v_value #>> '{}') !~ '^(https?://|assets/|data:image/(jpeg|png|webp|gif);base64,)')
    ) then
      raise exception 'Invalid avatar preference' using errcode='22023';
    elsif v_key = 'background' and (
      length(v_value #>> '{}') > 6000000
      or ((v_value #>> '{}') <> '' and (v_value #>> '{}') !~ '^(https?://|data:image/(jpeg|png|webp|gif);base64,)')
    ) then
      raise exception 'Invalid background preference' using errcode='22023';
    elsif v_key = 'honorific' and length(btrim(v_value #>> '{}')) > 40 then
      raise exception 'Invalid honorific preference' using errcode='22023';
    elsif v_key = 'honorific_choice' and (
      (v_role = 'STUDENT' and v_value #>> '{}' not in ('Em','custom'))
      or (v_role in ('TEACHER','ADMIN') and v_value #>> '{}' not in ('Thầy','Cô','custom'))
    ) then
      raise exception 'Invalid honorific choice' using errcode='22023';
    elsif v_key = 'assignment_track' and v_value #>> '{}' not in ('none','music01','music02','custom') then
      raise exception 'Invalid assignment sound preference' using errcode='22023';
    elsif v_key = 'assignment_custom_sound_path' and v_value #>> '{}' not in ('',auth.uid()::text || '/assignment-custom-sound') then
      raise exception 'Invalid custom sound path' using errcode='22023';
    elsif v_key = 'assignment_custom_sound_name' and length(v_value #>> '{}') > 255 then
      raise exception 'Invalid custom sound name' using errcode='22023';
    elsif v_key = 'selected_class' and (v_value #>> '{}' <> '' and (v_value #>> '{}') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') then
      raise exception 'Invalid selected class preference' using errcode='22023';
    elsif v_key = 'first_setup_complete' and jsonb_typeof(v_value) <> 'boolean' then
      raise exception 'Invalid setup status' using errcode='22023';
    elsif v_key = 'report_org' and (
      jsonb_typeof(v_value) <> 'object' or octet_length(v_value::text) > 12000
      or v_value - array['parent','school','city','docNo','term','author','position','recipient'] <> '{}'::jsonb
    ) then
      raise exception 'Invalid report preferences' using errcode='22023';
    elsif v_key = 'schedule_state' and (
      jsonb_typeof(v_value) <> 'object' or octet_length(v_value::text) > 100000
    ) then
      raise exception 'Invalid schedule preferences' using errcode='22023';
    end if;

    if v_key = 'report_org' then
      if exists (
        select 1 from jsonb_each(v_value) item
        where jsonb_typeof(item.value) <> 'string' or length(item.value #>> '{}') > 500
      ) then
        raise exception 'Invalid report preference value' using errcode='22023';
      end if;
    elsif v_key = 'schedule_state' then
      if exists (
        select 1
        from jsonb_each(v_value) class_state
        where class_state.key !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          or jsonb_typeof(class_state.value) <> 'object'
          or class_state.value - array['done','deleted'] <> '{}'::jsonb
          or jsonb_typeof(class_state.value->'done') not in ('array','null')
          or jsonb_typeof(class_state.value->'deleted') not in ('array','null')
      ) then
        raise exception 'Invalid schedule preference value' using errcode='22023';
      end if;
    end if;
  end loop;

  insert into public.account_preferences as current_preferences(user_id,preferences)
  values(auth.uid(),p_preferences)
  on conflict(user_id) do update
    set preferences=current_preferences.preferences || excluded.preferences,
        updated_at=now()
  returning preferences into v_preferences;

  return v_preferences;
end
$$;

revoke all on function public.account_preferences_get() from public,anon,authenticated;
revoke all on function public.account_preferences_set(jsonb) from public,anon,authenticated;
grant execute on function public.account_preferences_get() to authenticated;
grant execute on function public.account_preferences_set(jsonb) to authenticated;

commit;
