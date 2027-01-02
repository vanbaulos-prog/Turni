import { randomUUID } from 'node:crypto';

// Ordinary JWTs exercise every RPC/ACL assertion. SQL is fixture/rollback/cleanup only.
export async function testCreateCalendarApi({ request, sql, users, verify, trackCalendar, reservedOperationId, assertCatalog }) {
  const [owner, editor, viewer, stranger] = users;
  const run = randomUUID(), operations = new Set(), created = new Set();
  const trigger = 'turni_create_fail_' + run.replaceAll('-', '');
  const newOperation = () => { const id = randomUUID(); operations.add(id); return id; };
  const seed = [{ id: 'initial', code: 'I', description: 'Synthetic initial type', color: '#123456' }];
  const name = 'Create ' + run;
  const uuid = value => typeof value === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value);
  const remember = response => {
    if (response.status === 200 && uuid(response.data?.calendarId)) {
      created.add(response.data.calendarId);
      trackCalendar(response.data.calendarId);
    }
    return response;
  };
  const create = async (user, operation, label = name, types = seed) => remember(await request('/rest/v1/rpc/create_calendar', {
    method: 'POST', token: user?.token, body: { p_operation_id: operation, p_name: label, p_shift_types: types }
  }));
  const good = response => response.status === 200 && response.data?.ok === true && response.data.revision === 0
    && uuid(response.data.calendarId) && Object.keys(response.data).sort().join(',') === 'calendarId,ok,revision';
  const conflict = (response, message) => response.status === 409 && response.data?.code === 'PT409' && response.data.message === message;
  const snapshot = (user, id) => request('/rest/v1/rpc/read_calendar_snapshot', { method: 'POST', token: user?.token, body: { calendar: id } });
  const actorList = users.map(user => `'${user.id}'`).join(',');
  const dropTrigger = () => sql(`drop trigger if exists ${trigger} on public.operation_receipts;
    drop function if exists turni_private.${trigger}(); select true as create_trigger_removed;`);
  try {
    const operation = newOperation();
    const first = await create(owner, operation, '  ' + name + '  ');
    verify(good(first), 'Creator receives a minimal revision-zero result');
    const id = first.data.calendarId;
    const read = await snapshot(owner, id);
    verify(read.status === 200 && read.data?.calendar?.id === id && read.data.revision === 0
      && read.data.calendar.name === name && Object.keys(read.data.shifts).length === 0
      && read.data.shiftTypes.length === 1 && read.data.shiftTypes[0].id === 'initial',
      'Creator reads coherent empty-shift snapshot with initial type');
    const catalog = await request('/rest/v1/rpc/read_calendar_catalog', { method: 'POST', token: owner.token, body: {} });
    verify(catalog.status === 200 && catalog.data.some(row => row.id === id && row.ownerId === owner.id
      && row.role === 'owner' && row.revision === 0 && row.name === name), 'Explicit catalog read discovers committed creator-owned calendar');
    await assertCatalog(catalog.data, owner.id, 'Creation catalog excludes all unauthorized tracked calendars');
    for (const user of [editor, viewer, stranger]) {
      const inaccessible = await snapshot(user, id);
      verify(inaccessible.status === 200 && inaccessible.data === null, `${user.role} cannot read a newly private calendar`);
    }
    const lostResponseReplay = await create(owner, operation, name);
    verify(good(lostResponseReplay) && JSON.stringify(lostResponseReplay.data) === JSON.stringify(first.data),
      'Client ignoring the first response can replay identical operation and normalized payload');
    const afterReplay = await snapshot(owner, id);
    verify(afterReplay.status === 200 && afterReplay.data?.calendar.originId === read.data.calendar.originId
      && afterReplay.data.calendar.createdAt === read.data.calendar.createdAt && afterReplay.data.revision === 0,
      'Replay preserves server ICS origin, timestamps and initial revision');
    verify(conflict(await create(owner, operation, 'Changed ' + run), 'operation-id-reused'), 'Changed name cannot reuse committed operation ID');
    verify(conflict(await create(owner, operation, name, []), 'operation-id-reused'), 'Changed initial catalog cannot reuse committed operation ID');
    verify(conflict(await create(owner, reservedOperationId, 'Reserved ' + run), 'operation-id-reused'), 'Cross-kind operation ID collision is rejected');
    verify(conflict(await create(owner, newOperation(), name.toUpperCase()), 'calendar-name-conflict'), 'Owner-scoped case-insensitive duplicate is rejected');
    for (const user of [editor, viewer, stranger]) {
      const own = await create(user, operation, name, []);
      verify(good(own) && own.data.calendarId !== id, `${user.role} on another calendar can create their own homonym with the same operation ID`);
      const ownCatalog = await request('/rest/v1/rpc/read_calendar_catalog', { method: 'POST', token: user.token, body: {} });
      verify(ownCatalog.status === 200 && ownCatalog.data.some(row => row.id === own.data.calendarId
        && row.ownerId === user.id && row.role === 'owner'), `${user.role} creation derives ownership from the ordinary JWT`);
      await assertCatalog(ownCatalog.data, user.id, `${user.role} full creation catalog has exact fixture access`);
    }
    const anonymous = await create(null, newOperation(), 'Anon ' + run);
    verify([401,403].includes(anonymous.status) && anonymous.data?.code === '42501', 'Anonymous creation EXECUTE denied');
    const impersonation = await request('/rest/v1/rpc/create_calendar', { method: 'POST', token: editor.token,
      body: { p_operation_id: newOperation(), p_name: 'Forged ' + run, p_shift_types: [], p_owner_id: owner.id } });
    verify(impersonation.status === 404 && impersonation.data?.code === 'PGRST202', 'RPC exposes no client-selectable owner parameter');
    for (const invalid of ['', ' ', 'x'.repeat(61)]) {
      const bad = await create(owner, newOperation(), invalid);
      verify(bad.status === 400 && bad.data?.code === '22023', 'Malformed name is rejected without create receipt');
    }
    for (const types of [null, {}, [{ ...seed[0], unexpected: true }], [seed[0], seed[0]]]) {
      const bad = await create(owner, newOperation(), 'Invalid ' + run, types);
      verify(bad.status === 400 && bad.data?.code === '22023', 'Malformed/ambiguous initial types are rejected');
    }
    for (const table of ['calendars','shift_types','operation_receipts']) {
      const direct = await request('/rest/v1/' + table, { method: 'POST', token: owner.token, body: {} });
      verify([401,403].includes(direct.status) && direct.data?.code === '42501', 'Direct ' + table + ' insert remains denied to creator');
    }
    // Independent HTTP requests exercise real lock contention after deployment.
    const shared = newOperation();
    const twins = await Promise.all([create(owner, shared, 'Parallel ' + run), create(owner, shared, 'Parallel ' + run)]);
    verify(twins.every(good) && twins[0].data.calendarId === twins[1].data.calendarId, 'Concurrent same-attempt requests commit one identity');
    const one = await sql(`select (select count(*) from public.operation_receipts
      where actor_id='${owner.id}' and operation_id='${shared}')=1
      and (select count(*) from public.calendars where owner_id='${owner.id}' and name='Parallel ${run}')=1 as single_commit`, true);
    verify(one[0]?.single_commit === true, 'Parallel replay stores exactly one calendar and one receipt');
    const different = await Promise.all([create(owner, newOperation(), 'Race ' + run), create(owner, newOperation(), 'Race ' + run)]);
    verify(different.filter(good).length === 1 && different.filter(r => conflict(r,'calendar-name-conflict')).length === 1,
      'Concurrent different operations cannot create an owner name twice');
    const rollback = newOperation(), rollbackName = 'Rollback ' + run;
    await sql(`create function turni_private.${trigger}() returns trigger language plpgsql set search_path='' as $body$
      begin raise exception using errcode='P0001',message='synthetic-create-receipt-failure'; end; $body$;
      create trigger ${trigger} before insert on public.operation_receipts for each row
        when(new.operation_id='${rollback}'::uuid) execute function turni_private.${trigger}(); select true as create_failure_installed;`);
    const failed = await create(owner, rollback, rollbackName);
    verify(failed.status === 400 && failed.data?.code === 'P0001', 'Injected receipt failure rejects entire creation');
    const rolledBack = await sql(`select not exists(select 1 from public.calendars where owner_id='${owner.id}' and name='${rollbackName}')
      and not exists(select 1 from public.operation_receipts where actor_id='${owner.id}' and operation_id='${rollback}') as absent`, true);
    verify(rolledBack[0]?.absent === true, 'Failed creation leaves neither calendar nor receipt');
    await dropTrigger();
    verify(good(await create(owner, rollback, rollbackName)), 'Same attempt succeeds after proven rollback without a new operation ID');
    const rename = await request('/rest/v1/rpc/rename_calendar', { method: 'POST', token: owner.token,
      body: { p_operation_id: newOperation(), p_calendar_id: id, p_expected_revision: 0, p_name: 'Renamed ' + run } });
    verify(rename.status === 200 && rename.data?.revision === 1, 'Created calendar interoperates with atomic rename revision');
    verify(JSON.stringify((await create(owner, operation)).data) === JSON.stringify(first.data), 'Historical creation replay does not restore an old revision or name');
    await sql(`update public.calendars set deleted_at=greatest(now(),created_at) where id='${id}'; select true as synthetic_tombstone;`);
    verify(JSON.stringify((await create(owner, operation)).data) === JSON.stringify(first.data), 'Tombstone replay returns only historical creation receipt');
    const hidden = await snapshot(owner, id); verify(hidden.status === 200 && hidden.data === null, 'Tombstone has no current snapshot through the user JWT');
  } finally {
    const opList = [...operations].map(id => `'${id}'`).join(',');
    // Discover even commits whose HTTP response was lost; scope strictly to run/actors.
    const rows = await sql(`select distinct r.calendar_id from public.operation_receipts r
      join public.calendars c on c.id=r.calendar_id
      where r.actor_id in (${actorList}) and r.operation_id in (${opList}) and c.owner_id in (${actorList})`, true);
    // Never use an HTTP-returned ID alone to authorize administrative deletion.
    created.clear();
    for (const row of rows) if (uuid(row.calendar_id)) { created.add(row.calendar_id); trackCalendar(row.calendar_id); }
    await dropTrigger();
    if (created.size) {
      const ids = [...created].map(id => `'${id}'`).join(',');
      await sql(`begin; delete from public.operation_receipts where actor_id in (${actorList}) and operation_id in (${opList});
        delete from public.shifts where calendar_id in (${ids}); delete from public.shift_types where calendar_id in (${ids});
        delete from public.calendar_members where calendar_id in (${ids}); delete from public.calendars where id in (${ids});
        commit; select true as creation_fixtures_removed;`);
      const remaining = await sql(`select (select count(*) from public.calendars where id in (${ids}))
        +(select count(*) from public.shift_types where calendar_id in (${ids}))
        +(select count(*) from public.shifts where calendar_id in (${ids}))
        +(select count(*) from public.calendar_members where calendar_id in (${ids}))
        +(select count(*) from public.operation_receipts where actor_id in (${actorList}) and operation_id in (${opList})) as remaining`, true);
      verify(Number(remaining[0]?.remaining) === 0, 'All creation fixture calendars, types, shifts, memberships and receipts removed');
    }
  }
}
