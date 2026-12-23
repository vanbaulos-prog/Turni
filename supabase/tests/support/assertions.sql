-- Session-local, SECURITY INVOKER assertions. They test the effective current role.
create function pg_temp.ok(condition boolean, label text)
returns text language plpgsql security invoker as $$
begin
  if condition is distinct from true then
    raise exception 'FAILED: %', label;
  end if;
  return 'ok - ' || label;
end;
$$;

create function pg_temp.expect_sqlstate(statement text, expected text, label text)
returns text language plpgsql security invoker as $$
begin
  begin
    execute statement;
  exception when others then
    if not (sqlstate = any (string_to_array(expected, ','))) then
      raise exception 'FAILED: %, expected %, got % (%)', label, expected, sqlstate, sqlerrm;
    end if;
    return 'ok - ' || label;
  end;
  raise exception 'FAILED: %, expected SQLSTATE %', label, expected;
end;
$$;

create function pg_temp.direct_writes_denied(actor text)
returns setof text language plpgsql security invoker as $$
declare
  item record;
begin
  for item in select * from (values
    ('profiles', 'user_id'), ('calendars', 'id'), ('calendar_members', 'user_id'),
    ('shift_types', 'id'), ('shifts', 'id'), ('calendar_invitations', 'id'), ('operation_receipts', 'operation_id')
  ) as tables(name, column_name) loop
    return next pg_temp.expect_sqlstate(format('insert into public.%I default values', item.name),
      '42501', actor || ' insert ' || item.name);
    return next pg_temp.expect_sqlstate(format('update public.%I set %I = %I where false',
      item.name, item.column_name, item.column_name), '42501', actor || ' update ' || item.name);
    return next pg_temp.expect_sqlstate(format('delete from public.%I where false', item.name),
      '42501', actor || ' delete ' || item.name);
    return next pg_temp.expect_sqlstate(format('truncate table public.%I cascade', item.name),
      '42501', actor || ' truncate ' || item.name);
  end loop;
end;
$$;
