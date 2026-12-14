begin;

drop function if exists public.save_ai_output(uuid,jsonb,text);

notify pgrst,'reload schema';
commit;
