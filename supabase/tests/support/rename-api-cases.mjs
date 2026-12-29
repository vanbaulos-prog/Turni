import { randomUUID } from 'node:crypto';

// Every authorization assertion uses ordinary user JWTs. SQL only prepares,
// changes and removes these dedicated synthetic fixtures; it never proves ACLs.
export async function testRenameApi({ request, sql, users, verify, trackCalendar, reservedOperationId }) {
  const [owner, editor, viewer, stranger] = users;
  const target = randomUUID(), collision = randomUUID();
  trackCalendar(target); trackCalendar(collision);
  const reservedName = 'Reserved ' + collision;
  const rename = (user, id, revision, name, calendar = target) => request('/rest/v1/rpc/rename_calendar', {
    method: 'POST', token: user?.token,
    body: { p_operation_id: id, p_calendar_id: calendar, p_expected_revision: revision, p_name: name }
  });
  const receipt = (user, id) => request('/rest/v1/rpc/read_calendar_operation_receipt', {
    method: 'POST', token: user?.token, body: { p_operation_id: id }
  });
  const minimal = (response, revision, changed) => response.status === 200
    && JSON.stringify(Object.keys(response.data ?? {}).sort()) === '["changed","ok","revision"]'
    && Number.isSafeInteger(response.data.revision) && response.data.revision >= 0
    && typeof response.data.changed === 'boolean'
    && response.data.ok === true && response.data.revision === revision && response.data.changed === changed;
  const conflict = (response, message) => response.status === 409
    && response.data?.code === 'PT409' && response.data?.message === message;
  const denied = response => [401, 403].includes(response.status) && response.data?.code === '42501';
  const receiptMinimal = response => response.status === 200 && response.data
    && JSON.stringify(Object.keys(response.data).sort()) === '["calendarId","operationId","operationKind","result"]'
    && response.data.operationKind === 'rename-calendar' && response.data.calendarId === target
    && minimal({ status: 200, data: response.data.result }, response.data.result.revision, response.data.result.changed);
  async function together(promises) {
    const settled = await Promise.allSettled(promises);
    verify(settled.every(item => item.status === 'fulfilled'), 'Rename concurrent HTTP calls completed without transport failures');
    return settled.map(item => item.value);
  }
  try {
    await sql(`begin;
      insert into public.calendars(id,owner_id,name) values
        ('${target}','${owner.id}','Rename ${target}'), ('${collision}','${owner.id}','${reservedName}');
      insert into public.calendar_members(calendar_id,user_id,role) values
        ('${target}','${editor.id}','editor'), ('${target}','${viewer.id}','viewer');
      commit; select true as rename_fixtures_ready;`);

    for (const user of [editor, viewer, stranger, undefined]) {
      verify(denied(await rename(user, randomUUID(), 0, 'Denied')), `Rename rejects ${user?.role ?? 'anonymous'}`);
    }
    verify(denied(await receipt(undefined, randomUUID())), 'Anonymous cannot execute receipt reader');
    verify(denied(await rename(owner, randomUUID(), 0, 'Denied', randomUUID())), 'Unknown calendar is unavailable without disclosure');
    const invalid = await rename(owner, randomUUID(), 0, ' ');
    verify(invalid.status === 400 && invalid.data?.code === '22023', 'Empty rename rejected');
    const invalidRevision = await rename(owner, randomUUID(), -1, 'Invalid revision');
    verify(invalidRevision.status === 400 && invalidRevision.data?.code === '22023', 'Negative revision rejected');

    const firstId = randomUUID();
    const first = await rename(owner, firstId, 0, ' Renamed ');
    verify(minimal(first, 1, true), 'Owner rename commits revision once with minimal result');
    verify(minimal(await rename(owner, firstId, 0, 'Renamed'), 1, true), 'Canonical duplicate returns original outcome');
    const noChangeId = randomUUID();
    verify(minimal(await rename(owner, noChangeId, 1, 'Renamed'), 1, false), 'No-change rename preserves revision');
    verify(receiptMinimal(await receipt(owner, noChangeId)), 'No-change result has a minimal committed receipt');

    // Discard the second successful response and recover through the receipt.
    // This models a lost reply; it is not a network fault injection.
    const secondId = randomUUID();
    await rename(owner, secondId, 1, 'Second name');
    const recovered = await receipt(owner, secondId);
    verify(receiptMinimal(recovered) && recovered.data.result.revision === 2, 'Receipt recovers discarded successful response');
    verify(minimal(await rename(owner, firstId, 0, 'Renamed'), 1, true), 'Old replay remains historical after later rename');
    const current = await request('/rest/v1/rpc/read_calendar_snapshot', { method: 'POST', token: owner.token, body: { calendar: target } });
    verify(current.status === 200 && current.data?.calendar?.name === 'Second name' && current.data.revision === 2,
      'Replay did not overwrite current name or revision');

    verify(conflict(await rename(owner, firstId, 0, 'Different'), 'operation-id-reused'), 'Operation reuse rejects different name');
    verify(conflict(await rename(owner, firstId, 1, 'Renamed'), 'operation-id-reused'), 'Operation reuse rejects different revision');
    verify(conflict(await rename(owner, firstId, 0, 'Renamed', collision), 'operation-id-reused'), 'Operation reuse rejects different calendar');
    verify(conflict(await rename(owner, reservedOperationId, 2, 'Second name'), 'operation-id-reused'), 'Operation ID cannot change kind');
    verify(conflict(await rename(owner, randomUUID(), 1, 'Second name'), 'calendar-revision-conflict'), 'Stale no-change rename conflicts');
    const collisionId = randomUUID();
    verify(conflict(await rename(owner, collisionId, 2, ' ' + reservedName.toUpperCase() + ' '), 'calendar-name-conflict'),
      'Owner name collision respects collation and trim');
    const missingReceipt = await receipt(owner, collisionId);
    verify(missingReceipt.status === 200 && missingReceipt.data === null, 'Failed collision has no receipt');

    const raced = await together([
      rename(owner, randomUUID(), 2, 'Racer A'), rename(owner, randomUUID(), 2, 'Racer B')
    ]);
    verify(raced.filter(item => minimal(item, 3, true)).length === 1
      && raced.filter(item => conflict(item, 'calendar-revision-conflict')).length === 1,
    'Two requests from one revision yield one success and one conflict');
    const duplicateId = randomUUID();
    const duplicates = await together([
      rename(owner, duplicateId, 3, 'Duplicate target'), rename(owner, duplicateId, 3, 'Duplicate target')
    ]);
    verify(duplicates.every(item => minimal(item, 4, true)), 'Duplicate HTTP requests return one logical result');
    const committedReceipts = await request('/rest/v1/operation_receipts?select=result&operation_id=eq.' + duplicateId,
      { token: owner.token });
    verify(committedReceipts.status === 200 && committedReceipts.data?.length === 1, 'Duplicate has exactly one receipt');
    verify(denied(await request('/rest/v1/calendars?id=eq.' + target, {
      method: 'PATCH', token: owner.token, body: { name: 'Direct denied' }
    })), 'Owner direct writes remain denied after RPC installation');
    verify(denied(await request('/rest/v1/operation_receipts?select=payload_hash&operation_id=eq.' + firstId,
      { token: owner.token })), 'Actor cannot read server payload fingerprint');
    const foreignReceipt = await receipt(editor, firstId);
    verify(foreignReceipt.status === 200 && foreignReceipt.data === null, 'Editor cannot read another actor receipt');

    // Fixture-only transfer models a former owner's loss of all access. No transfer API.
    await sql(`begin; select id from public.calendars where id='${target}' for update;
      update public.calendars set owner_id='${stranger.id}',name='Private fixture current',revision=5,
        access_revision=access_revision+1 where id='${target}'; commit; select true as rename_access_revoked;`);
    const hidden = await request('/rest/v1/rpc/read_calendar_snapshot', { method: 'POST', token: owner.token, body: { calendar: target } });
    verify(hidden.status === 200 && hidden.data === null, 'Same former owner JWT loses snapshot access');
    const historic = await receipt(owner, firstId);
    verify(receiptMinimal(historic) && historic.data.result.revision === 1, 'Revoked actor reads only historical minimal acknowledgment');
    verify(minimal(await rename(owner, firstId, 0, 'Renamed'), 1, true), 'Revoked replay acknowledges prior commit only');
    verify(minimal(await rename(owner, noChangeId, 1, 'Renamed'), 1, false), 'Revoked no-change replay acknowledges prior no-op only');
    verify(denied(await rename(owner, randomUUID(), 5, 'New denied')), 'Revoked actor cannot perform a new rename');
    verify(minimal(await rename(stranger, firstId, 5, 'New current owner'), 6, true), 'Operation IDs are scoped to author and current owner is authorized');
  } finally {
    await sql(`begin;
      delete from public.operation_receipts where calendar_id in ('${target}','${collision}');
      delete from public.calendar_members where calendar_id in ('${target}','${collision}');
      delete from public.calendars where id in ('${target}','${collision}');
      commit; select true as rename_fixtures_removed;`);
    const absent = await sql(`select (
      (select count(*) from public.calendars where id in ('${target}','${collision}')) +
      (select count(*) from public.operation_receipts where calendar_id in ('${target}','${collision}')) +
      (select count(*) from public.calendar_members where calendar_id in ('${target}','${collision}'))
    )::int as remaining;`);
    verify(absent[0]?.remaining === 0, 'Dedicated rename fixtures and receipts absent after cleanup');
  }
}
