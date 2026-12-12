begin;

alter table if exists public.assignments
  drop column if exists game_mode;

alter table if exists public.assessments
  drop column if exists game_mode;

drop table if exists public.game_sessions;

commit;
