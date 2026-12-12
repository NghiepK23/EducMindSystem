begin;

drop function if exists public.admin_get_settings();
drop function if exists public.admin_set_setting(text,jsonb);
drop table if exists public.system_settings;

notify pgrst, 'reload schema';
commit;
