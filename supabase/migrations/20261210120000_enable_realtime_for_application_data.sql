-- Publish changes to application data so active screens can refresh without a manual reload.
do $$
declare
  v_table text;
begin
  if not exists(select 1 from pg_publication where pubname='supabase_realtime') then
    return;
  end if;

  foreach v_table in array array[
    'profiles','courses','class_invites','class_content_shares','class_content_share_item_settings',
    'course_topics','lessons','learning_objectives','resources',
    'assignments','assignment_objectives','assignment_submissions','assignment_questions','assignment_submission_answers',
    'questions','question_objectives','mastery','learning_evidence','knowledge_gaps',
    'recommendations','practice_sessions','admin_audit_logs'
  ] loop
    if to_regclass(format('public.%I', v_table)) is not null
       and not exists(
         select 1
         from pg_publication_tables pt
         where pt.pubname='supabase_realtime'
           and pt.schemaname='public'
           and pt.tablename=v_table
       ) then
      execute format('alter publication supabase_realtime add table public.%I',v_table);
    end if;
  end loop;
end $$;
