begin;

do $$
declare
  fk record;
  delete_action text;
  update_action text;
  match_type text;
  deferrability text;
  not_valid text;
begin
  for fk in
    select
      ns.nspname as table_schema,
      tbl.relname as table_name,
      con.conname as constraint_name,
      string_agg(format('%I', col.attname), ', ' order by fk_col.ordinality) as columns,
      bool_and(col.attnotnull) as required,
      con.confdeltype as delete_code,
      con.confupdtype as update_code,
      con.confmatchtype as match_code,
      con.condeferrable as is_deferrable,
      con.condeferred as initially_deferred,
      con.convalidated as is_validated
    from pg_constraint con
    join pg_class tbl on tbl.oid=con.conrelid
    join pg_namespace ns on ns.oid=tbl.relnamespace
    cross join lateral unnest(con.conkey) with ordinality as fk_col(attnum,ordinality)
    join pg_attribute col on col.attrelid=tbl.oid and col.attnum=fk_col.attnum
    where con.contype='f'
      and con.confrelid='public.profiles'::regclass
    group by ns.nspname,tbl.relname,con.conname,con.confdeltype,con.confupdtype,
      con.confmatchtype,con.condeferrable,con.condeferred,con.convalidated
  loop
    delete_action := case when fk.required then 'CASCADE' else 'SET NULL' end;
    if (fk.required and fk.delete_code='c')
      or (not fk.required and fk.delete_code='n') then
      continue;
    end if;

    update_action := case fk.update_code
      when 'r' then 'RESTRICT'
      when 'c' then 'CASCADE'
      when 'n' then 'SET NULL'
      when 'd' then 'SET DEFAULT'
      else 'NO ACTION'
    end;
    match_type := case fk.match_code
      when 'f' then 'FULL'
      else 'SIMPLE'
    end;
    deferrability := case
      when not fk.is_deferrable then ' NOT DEFERRABLE'
      when fk.initially_deferred then ' DEFERRABLE INITIALLY DEFERRED'
      else ' DEFERRABLE INITIALLY IMMEDIATE'
    end;
    not_valid := case when fk.is_validated then '' else ' NOT VALID' end;

    execute format('alter table %I.%I drop constraint %I',
      fk.table_schema,fk.table_name,fk.constraint_name);
    execute format(
      'alter table %I.%I add constraint %I foreign key (%s) references public.profiles(id) match %s on delete %s on update %s%s%s',
      fk.table_schema,fk.table_name,fk.constraint_name,fk.columns,match_type,
      delete_action,update_action,deferrability,not_valid
    );
  end loop;
end
$$;

notify pgrst, 'reload schema';
commit;
