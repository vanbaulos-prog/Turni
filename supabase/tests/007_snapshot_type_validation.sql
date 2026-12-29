-- Private type/reference block only; all fixtures and helper functions roll back.
create function pg_temp.accept_type_data(types jsonb, shifts jsonb, label text)
returns text language plpgsql security invoker as $$
begin
  perform turni_private.validate_snapshot_type_data(types, shifts);
  return 'ok - ' || label;
end;
$$;
create function pg_temp.reject_type_data(types jsonb, shifts jsonb, reason text, label text)
returns text language plpgsql security invoker as $$
begin
  begin
    perform turni_private.validate_snapshot_type_data(types, shifts);
  exception when sqlstate '22023' then
    if sqlerrm <> reason then raise exception 'FAILED: % (unexpected validation code)', label; end if;
    return 'ok - ' || label;
  end;
  raise exception 'FAILED: % (accepted invalid input)', label;
end;
$$;

create temporary table type_validation_input(types jsonb, shifts jsonb) on commit drop;
insert into type_validation_input values (
  '[{"id":"M","code":"M","description":"Mattina","color":"#aBc123"},
    {"id":"N-old","code":"M","description":"Storica","color":"#000000","archived":true}]',
  '{"2026-12-01":[{"id":"s1","kind":"all-day","typeId":"M"},
    {"id":"s2","kind":"timed","typeId":"N-old","startTime":"22:00","endTime":"06:00","endDate":"2026-12-02"}]}');

select pg_temp.ok((select not prosecdef and provolatile='i' and not proisstrict
  and proowner='postgres'::regrole and proconfig @> array['search_path=""']
  from pg_proc where oid='turni_private.validate_snapshot_type_data(jsonb,jsonb)'::regprocedure),
  'pure invoker private function with fixed path rejects SQL NULL') as check;
select pg_temp.ok(not has_function_privilege('anon','turni_private.validate_snapshot_type_data(jsonb,jsonb)','EXECUTE')
  and not has_function_privilege('authenticated','turni_private.validate_snapshot_type_data(jsonb,jsonb)','EXECUTE')
  and not has_function_privilege('service_role','turni_private.validate_snapshot_type_data(jsonb,jsonb)','EXECUTE'),
  'no effective API role EXECUTE on validator') as check;
select pg_temp.ok(not exists (select 1 from pg_proc p cross join lateral aclexplode(p.proacl) a
  where p.oid='turni_private.validate_snapshot_type_data(jsonb,jsonb)'::regprocedure
    and a.grantee=0 and a.privilege_type='EXECUTE'), 'PUBLIC has no validator EXECUTE') as check;
select pg_temp.ok(to_regprocedure('public.validate_snapshot_type_data(jsonb,jsonb)') is null,
  'no public validator wrapper') as check;
select pg_temp.accept_type_data('[]','{}','empty catalog with empty map') as check;
select pg_temp.accept_type_data('[]','{"2026-12-01":[]}','empty day with empty catalog') as check;
select pg_temp.accept_type_data('[{"id":"a","code":"A","description":"A","color":"#FFFFFF","archived":true}]',
  '{"2026-12-01":[{"typeId":"a"}]}','one-character fields and all-archived catalog are valid') as check;
select pg_temp.accept_type_data(types,shifts,'valid active, legacy absent archived and historical archived reference') as check
  from type_validation_input;
select pg_temp.accept_type_data(jsonb_set(types,'{0,archived}','false'),shifts,'explicit false is active') as check
  from type_validation_input;
select pg_temp.accept_type_data(types || jsonb_set(types->1,'{id}','"another-history"'),shifts,
  'archived codes may duplicate active and archived codes') as check from type_validation_input;
select pg_temp.accept_type_data(types,jsonb_set(shifts,'{2026-12-01}',(shifts->'2026-12-01') || (shifts->'2026-12-01')),
  'repeated reference is valid; shift ID uniqueness belongs to next block') as check from type_validation_input;
select pg_temp.accept_type_data(jsonb_set(types,'{0,id}','" M "'),
  '{"2026-12-01":[{"typeId":" M "}]}','ID whitespace retained and matched exactly') as check from type_validation_input;
select pg_temp.accept_type_data(jsonb_set(jsonb_set(types,'{0,code}','" M "'),'{0,description}','" Mattina "'),
  shifts,'nonblank code and description whitespace accepted without trimming') as check from type_validation_input;
select pg_temp.accept_type_data(types || jsonb_set(jsonb_set(types->0,'{id}','"m"'),'{code}','"Different"'),shifts,
  'ID matching is case sensitive') as check from type_validation_input;
select pg_temp.accept_type_data(jsonb_set(types,'{0,description}',to_jsonb(repeat('x',10000))),shifts,
  'no invented description length cap') as check from type_validation_input;
select pg_temp.accept_type_data(jsonb_set(types,'{0,code}','"É"') ||
  jsonb_set(jsonb_set(types->0,'{id}','"accent"'),'{code}','"E"'),shifts,
  'active code accents remain distinct') as check from type_validation_input;
select pg_temp.accept_type_data('[{"id":"a","code":"é","description":"A","color":"#ffffff"},
  {"id":"b","code":"e\u0301","description":"B","color":"#ffffff"}]','{}',
  'no NFC normalization added to type codes') as check;
-- Existing local record predicates permit additional fields. This block does not
-- drop or persist them, and does not decide the future RPC extension contract.
do $$
declare
  types jsonb := '[{"id":" a ","code":" X ","description":" Desc ","color":"#aBc123","extra":{"v":1}},
    {"id":"b","code":"B","description":"B","color":"#FFFFFF","archived":false}]';
  shifts jsonb := '{"2026-12-01":[{"typeId":" a ","extra":true}]}';
  before_types text := types::text;
  before_shifts text := shifts::text;
begin
  perform turni_private.validate_snapshot_type_data(types,shifts);
  if types::text <> before_types or shifts::text <> before_shifts or types->0 ? 'archived' then
    raise exception 'FAILED: payload was changed';
  end if;
end;
$$;
select pg_temp.ok(true,'payload, extra fields, missing archived and array order remain untouched') as check;

select pg_temp.reject_type_data(value,'{}','invalid-types-collection',label) as check from (values
  (null::jsonb,'SQL null types'), ('null'::jsonb,'JSON null types'), ('{}'::jsonb,'object types'),
  ('true'::jsonb,'boolean types'), ('"[]"'::jsonb,'string types')) c(value,label);
select pg_temp.reject_type_data('[]',value,'invalid-shifts-map',label) as check from (values
  (null::jsonb,'SQL null shifts'), ('null'::jsonb,'JSON null shifts'), ('[]'::jsonb,'array shifts'),
  ('1'::jsonb,'number shifts')) c(value,label);
select pg_temp.reject_type_data(jsonb_build_array(value),'{}','invalid-type-record',label) as check from (values
  ('null'::jsonb,'null type'), ('[]'::jsonb,'array type'), ('1'::jsonb,'number type'),
  ('"M"'::jsonb,'string type')) c(value,label);
select pg_temp.reject_type_data(jsonb_set(types, array['0',field],value),shifts,'invalid-type-' || field,
  'invalid ' || field || ': ' || label) as check
  from type_validation_input cross join (values ('id'),('code'),('description')) fields(field)
  cross join (values ('null'::jsonb,'null'),('3'::jsonb,'number'),('true'::jsonb,'boolean'),
    ('[]'::jsonb,'array'),('{}'::jsonb,'object'),('""'::jsonb,'empty'),('" \t\n"'::jsonb,'blank')) bad(value,label);
select pg_temp.reject_type_data(jsonb_set(types,'{0}',(types->0)-field),shifts,'invalid-type-' || field,
  'missing ' || field) as check from type_validation_input
  cross join (values ('id'),('code'),('description'),('color')) fields(field);
select pg_temp.reject_type_data(jsonb_set(types,'{0,id}',to_jsonb(U&'\00A0\FEFF'::text)),shifts,'invalid-type-id',
  'JS Unicode whitespace-only ID rejected') as check from type_validation_input;
select pg_temp.reject_type_data(jsonb_set(types,'{0,color}',value),shifts,'invalid-type-color',label) as check
  from type_validation_input cross join (values ('null'::jsonb,'null color'), ('1'::jsonb,'numeric color'),
  ('"#abc"'::jsonb,'short color'), ('"#1234567"'::jsonb,'long color'), ('"#GGGGGG"'::jsonb,'nonhex color'),
  ('" #123456"'::jsonb,'padded color')) bad(value,label);
select pg_temp.reject_type_data(jsonb_set(types,'{0,archived}',value),shifts,'invalid-type-archived',label) as check
  from type_validation_input cross join (values ('null'::jsonb,'null archived'),('"false"'::jsonb,'string archived'),
  ('0'::jsonb,'numeric archived'),('[]'::jsonb,'array archived')) bad(value,label);
select pg_temp.reject_type_data(types || (types->0),shifts,'duplicate-type-id','duplicate type ID rejected') as check
  from type_validation_input;
select pg_temp.reject_type_data(jsonb_set(types,'{1,id}','"M"'),shifts,'duplicate-type-id',
  'archived duplicate ID rejected before references become ambiguous') as check from type_validation_input;
select pg_temp.reject_type_data(jsonb_set(jsonb_set(types,'{1,archived}','false'),'{1,code}',to_jsonb(U&'\00A0m\FEFF'::text)),
  shifts,'duplicate-active-type-code','case and Unicode trim active duplicate rejected') as check from type_validation_input;
select pg_temp.reject_type_data((types->0) || '{}'::jsonb,'{}','invalid-types-collection','object never coerced to array') as check
  from type_validation_input;
select pg_temp.reject_type_data(types,jsonb_build_object('2026-12-01',value),'invalid-shift-day-entries',label) as check
  from type_validation_input cross join (values ('null'::jsonb,'null day entries'),('{}'::jsonb,'object day entries'),
  ('"M"'::jsonb,'legacy string day not normalized')) bad(value,label);
select pg_temp.reject_type_data(types,jsonb_build_object('2026-12-01',jsonb_build_array(value)),
  'invalid-shift-reference-record',label) as check from type_validation_input cross join (values
  ('null'::jsonb,'null entry'),('[]'::jsonb,'array entry'),('"M"'::jsonb,'legacy string entry')) bad(value,label);
select pg_temp.reject_type_data(types,jsonb_build_object('2026-12-01',jsonb_build_array(jsonb_build_object('typeId',value))),
  'invalid-type-reference',label) as check from type_validation_input cross join (values
  ('null'::jsonb,'null reference'),('1'::jsonb,'number reference'),('[]'::jsonb,'array reference'),
  ('""'::jsonb,'empty reference'),('" "'::jsonb,'blank reference')) bad(value,label);
select pg_temp.reject_type_data(types,'{"2026-12-01":[{}]}','invalid-type-reference','missing typeId rejected') as check
  from type_validation_input;
select pg_temp.reject_type_data(types,'{"2026-12-01":[{"typeId":"missing"}]}','orphan-type-reference','missing reference rejected') as check
  from type_validation_input;
select pg_temp.reject_type_data(types,'{"2026-12-01":[{"typeId":" M "}]}','orphan-type-reference','references are not trimmed') as check
  from type_validation_input;
select pg_temp.reject_type_data(types,'{"2026-12-01":[{"typeId":"m"}]}','orphan-type-reference','references are case sensitive') as check
  from type_validation_input;
select pg_temp.reject_type_data('[]','{"2026-12-01":[{"typeId":"M"}]}','orphan-type-reference',
  'reference cannot resolve through existing database types') as check;

-- Validation errors must roll back earlier writes in a caller's subtransaction.
select pg_temp.expect_sqlstate($q$do $body$
begin
  update public.calendars set revision=revision+1 where id='10000000-0000-4000-8000-000000000001';
  perform turni_private.validate_snapshot_type_data('[]','{"2026-12-01":[{"typeId":"missing"}]}');
end;
$body$;$q$,'22023','invalid reference aborts caller subtransaction') as check;
select pg_temp.ok((select revision=7 and name='Condiviso' from public.calendars
  where id='10000000-0000-4000-8000-000000000001'), 'failed validation rolls back preceding calendar write') as check;
select pg_temp.ok((select count(*)=6 from public.shift_types) and (select count(*)=6 from public.shifts)
  and (select count(*)=4 from public.operation_receipts),'validation leaves fixture tables and receipts unchanged') as check;
set local role authenticated;
select pg_temp.expect_sqlstate($q$select turni_private.validate_snapshot_type_data('[]','{}')$q$,'42501',
  'authenticated cannot execute private validator even with schema USAGE') as check;
reset role;
set local role anon;
select pg_temp.expect_sqlstate($q$select turni_private.validate_snapshot_type_data('[]','{}')$q$,'42501',
  'anon cannot execute private validator') as check;
reset role;
set local role service_role;
select pg_temp.expect_sqlstate($q$select turni_private.validate_snapshot_type_data('[]','{}')$q$,'42501',
  'service role cannot execute private validator') as check;
reset role;
