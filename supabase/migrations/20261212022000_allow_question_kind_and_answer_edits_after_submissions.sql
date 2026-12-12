begin;

create or replace function public.guard_question_content_edit() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  return new;
end $$;

commit;
