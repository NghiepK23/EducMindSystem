begin;

create or replace function public.class_content_share_question_media(p_share uuid,p_question uuid,p_media jsonb)
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare
  v_target_question uuid;
  v_class uuid;
  v_result jsonb;
begin
  v_target_question:=public.class_content_share_target(p_share,'QUESTION',p_question);
  select target_class_id into v_class from public.class_content_shares where id=p_share;
  select coalesce(jsonb_agg(
    case
      when asset.value->>'storage_path' is null then asset.value
      else jsonb_set(
        asset.value,
        '{storage_path}',
        to_jsonb(
          coalesce(v_class::text,'')||'/share-'||p_share::text||'/question-'||
          coalesce(v_target_question::text,'')||'/'||
          asset.ordinality::text||'-'||
          regexp_replace(
            split_part(
              asset.value->>'storage_path','/',
              nullif(array_length(string_to_array(asset.value->>'storage_path','/'),1),0)
            ),
            '[^A-Za-z0-9._-]','-','g'
          )
        ),
        true
      )
    end order by asset.ordinality
  ),'[]'::jsonb) into v_result
  from jsonb_array_elements(coalesce(p_media,'[]'::jsonb)) with ordinality as asset(value,ordinality);
  return v_result;
end $$;

revoke all on function public.class_content_share_question_media(uuid,uuid,jsonb) from public,anon,authenticated;
notify pgrst, 'reload schema';

commit;
