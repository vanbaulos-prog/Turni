import { randomUUID } from 'node:crypto';

// Every authorization/write assertion uses ordinary JWTs. Administrative SQL is
// limited to dedicated fixtures, a scoped rollback trigger, revocation and cleanup.
export async function testSnapshotSaveApi({ request, sql, users, verify, trackCalendar }) {
  const [owner, editor, viewer, stranger] = users;
  const target = randomUUID();
  const failureName = 'turni_save_fail_' + randomUUID().replaceAll('-', '');
  trackCalendar(target);
  const save = (user, op, rev, types, shifts) => request('/rest/v1/rpc/save_calendar_snapshot', {
    method: 'POST', token: user?.token, body: { p_operation_id: op, p_calendar_id: target,
      p_expected_revision: rev, p_shift_types: types, p_shifts: shifts }
  });
  const snapshot = user => request('/rest/v1/rpc/read_calendar_snapshot', {
    method: 'POST', token: user.token, body: { calendar: target }
  });
  const ok = (r, rev) => r.status === 200 && r.data?.ok === true && r.data.revision === rev
    && JSON.stringify(Object.keys(r.data).sort()) === '["ok","revision"]';
  const denied = r => [401, 403].includes(r.status) && r.data?.code === '42501';
  const conflict = (r, message) => r.status === 409 && r.data?.code === 'PT409' && r.data.message === message;
  const removeTrigger = () => sql(`drop trigger if exists ${failureName} on public.operation_receipts;
    drop function if exists turni_private.${failureName}(); select true as rollback_trigger_removed;`);
  async function together(promises) {
    const settled = await Promise.allSettled(promises);
    verify(settled.every(r => r.status === 'fulfilled'), 'Parallel save requests completed without transport errors');
    return settled.map(r => r.value);
  }
  try {
    await sql(`begin;
      insert into public.calendars(id,owner_id,name) values('${target}','${owner.id}','Save ${target}');
      insert into public.calendar_members(calendar_id,user_id,role) values
        ('${target}','${editor.id}','editor'),('${target}','${viewer.id}','viewer');
      insert into public.shift_types(calendar_id,id,code,description,color,"position") values
        ('${target}','M','M','Mattina','#123456',0),('${target}','N','N','Notte','#abcdef',1);
      insert into public.shifts(calendar_id,id,day,kind,type_id,start_time,end_time,end_day,"position") values
        ('${target}','a','2026-12-01','timed','M','08:00','14:00','2026-12-01',0),
        ('${target}','b','2026-12-01','timed','M','12:00','16:00','2026-12-01',1);
      commit; select true as save_fixture_ready;`);
    const initial = await snapshot(owner);
    verify(initial.status === 200 && initial.data?.revision === 0, 'Owner reads initial dedicated snapshot');
    const baseTypes = initial.data.shiftTypes, baseShifts = initial.data.shifts;
    for (const user of [viewer, stranger, undefined]) {
      verify(denied(await save(user, randomUUID(), 0, baseTypes, baseShifts)), `Save denied for ${user?.role ?? 'anonymous'}`);
    }
    const firstId = randomUUID();
    verify(ok(await save(owner, firstId, 0, baseTypes, baseShifts), 1), 'Owner commits identical content with historical overlap and one revision');
    verify(ok(await save(owner, firstId, 0, baseTypes, baseShifts), 1), 'Ordinary owner retry returns committed minimal receipt');
    verify(conflict(await save(owner, firstId, 1, baseTypes, baseShifts), 'operation-id-reused'), 'Same ID binds expected revision');
    verify(conflict(await save(owner, randomUUID(), 0, baseTypes, baseShifts), 'calendar-revision-conflict'), 'Stale independent operation conflicts');
    const nightShifts = structuredClone(baseShifts);
    nightShifts['2027-01-02'] = [{ id: 'night', typeId: 'N', kind: 'timed', startTime: '22:00', endTime: '06:00' }];
    const editorId = randomUUID();
    verify(ok(await save(editor, editorId, 1, baseTypes, nightShifts), 2), 'Ordinary editor commits inferred overnight interval');
    verify(ok(await save(owner, firstId, 0, baseTypes, baseShifts), 1), 'Old replay remains historical after later writer');
    const beforeVersion = await snapshot(owner);
    verify(beforeVersion.status === 200 && beforeVersion.data?.revision === 2, 'Replay did not overwrite current state');
    const versionTypes = structuredClone(beforeVersion.data.shiftTypes);
    versionTypes.find(t => t.id === 'M').archived = true;
    versionTypes.push({ id: 'M-v2', code: 'M', description: 'Nuova mattina', color: '#654321', archived: false });
    const versionShifts = structuredClone(beforeVersion.data.shifts);
    versionShifts['2027-01-04'] = [{ id: 'v2', typeId: 'M-v2', kind: 'all-day' }];
    verify(ok(await save(owner, randomUUID(), 2, versionTypes, versionShifts), 3), 'Archive old version and reuse code in new active version');
    const committed = await snapshot(owner);
    verify(committed.status === 200 && committed.data?.revision === 3
      && committed.data.shiftTypes.find(t => t.id === 'M')?.archived === true
      && committed.data.shifts['2026-12-01'][0].id === 'a'
      && committed.data.shifts['2026-12-01'][1].id === 'b'
      && committed.data.shifts['2027-01-02'][0].endDate === '2027-01-03',
    'Stored history, order and night rollover are intact');
    const unmapped = structuredClone(committed.data.shiftTypes);
    unmapped[0].unsupported = true;
    const unmappedResult = await save(owner, randomUUID(), 3, unmapped, committed.data.shifts);
    verify(unmappedResult.status === 400 && unmappedResult.data?.code === '22023'
      && unmappedResult.data.message === 'unmapped-type-field', 'Unmapped data is rejected instead of dropped');

    const rollbackId = randomUUID();
    const rollbackTypes = structuredClone(committed.data.shiftTypes);
    rollbackTypes.find(t => t.id === 'N').archived = true;
    rollbackTypes.push({ id: 'rollback-type', code: 'R', description: 'Rollback', color: '#123456', archived: false });
    const rollbackShifts = structuredClone(committed.data.shifts);
    rollbackShifts['2027-01-06'] = [{ id: 'rollback-entry', typeId: 'rollback-type', kind: 'all-day' }];
    await sql(`begin;
      create function turni_private.${failureName}() returns trigger language plpgsql set search_path='' as $body$
        begin raise exception using errcode='P0001',message='synthetic-save-receipt-failure'; end; $body$;
      revoke all on function turni_private.${failureName}() from public,anon,authenticated,service_role;
      create trigger ${failureName} before insert on public.operation_receipts for each row
        when(new.calendar_id='${target}'::uuid and new.operation_id='${rollbackId}'::uuid)
        execute function turni_private.${failureName}(); commit; select true as rollback_trigger_ready;`);
    const failed = await save(owner, rollbackId, 3, rollbackTypes, rollbackShifts);
    verify(failed.status === 400 && failed.data?.code === 'P0001', 'Ordinary JWT save fails at receipt insertion after row writes');
    const afterFailure = await snapshot(owner);
    verify(afterFailure.status === 200 && JSON.stringify(afterFailure.data) === JSON.stringify(committed.data),
      'Data API proves types, shifts, revision and metadata rolled back together');
    const noReceipt = await request('/rest/v1/operation_receipts?select=result&actor_id=eq.' + owner.id + '&operation_id=eq.' + rollbackId,
      { token: owner.token });
    verify(noReceipt.status === 200 && noReceipt.data?.length === 0, 'Failed atomic save has no receipt');
    await removeTrigger();
    verify(ok(await save(owner, rollbackId, 3, rollbackTypes, rollbackShifts), 4), 'Same operation can succeed after actual rollback');

    await sql(`begin; select id from public.calendars where id='${target}' for update;
      delete from public.calendar_members where calendar_id='${target}' and user_id='${editor.id}';
      commit; select true as editor_revoked;`);
    const hidden = await snapshot(editor);
    verify(hidden.status === 200 && hidden.data === null, 'Revoked editor loses current snapshot with same JWT');
    verify(ok(await save(editor, editorId, 1, baseTypes, nightShifts), 2), 'Revoked editor retry returns only historical commit');
    verify(denied(await save(editor, randomUUID(), 4, rollbackTypes, rollbackShifts)), 'Revoked editor cannot perform a new save');

    // Parallel HTTP calls do not guarantee simultaneous lock contention.
    const races = await together([
      save(owner, randomUUID(), 4, rollbackTypes, rollbackShifts),
      save(owner, randomUUID(), 4, rollbackTypes, rollbackShifts)
    ]);
    verify(races.filter(r => ok(r, 5)).length === 1
      && races.filter(r => conflict(r, 'calendar-revision-conflict')).length === 1, 'Same base revision yields one commit and one conflict');
    const duplicateId = randomUUID();
    const duplicates = await together([
      save(owner, duplicateId, 5, rollbackTypes, rollbackShifts), save(owner, duplicateId, 5, rollbackTypes, rollbackShifts)
    ]);
    verify(duplicates.every(r => ok(r, 6)), 'Concurrent identical operation yields one logical save');
    const duplicateReceipt = await request('/rest/v1/operation_receipts?select=result&actor_id=eq.' + owner.id + '&operation_id=eq.' + duplicateId,
      { token: owner.token });
    verify(duplicateReceipt.status === 200 && duplicateReceipt.data?.length === 1, 'Duplicate has exactly one receipt');
    const lostReplyId = randomUUID();
    await save(owner, lostReplyId, 6, rollbackTypes, rollbackShifts); // Deliberately ignore the HTTP result, not a transport fault.
    const afterIgnoredReply = await snapshot(owner);
    verify(afterIgnoredReply.status === 200 && afterIgnoredReply.data?.revision === 7, 'Commit observed independently after ignored reply');
    verify(ok(await save(owner, lostReplyId, 6, rollbackTypes, rollbackShifts), 7), 'Retry after ignored reply returns same committed revision');
    verify(ok(await save(owner, firstId, 0, baseTypes, baseShifts), 1), 'Old successful receipt remains recoverable without rewriting');
    const final = await snapshot(owner);
    verify(final.status === 200 && final.data?.revision === 7 && final.data.shifts['2027-01-06'][0].id === 'rollback-entry',
      'Final revision/state remain current after historical replay');
    for (const user of [owner, editor, viewer, stranger, undefined]) {
      const direct = await request('/rest/v1/shifts?calendar_id=eq.' + target, {
        method: 'PATCH', token: user?.token, body: { type_id: 'N' }
      });
      verify(denied(direct), `Direct shift writes remain denied for ${user?.role ?? 'anonymous'}`);
    }
  } finally {
    // Wait for a writer holding the calendar lock before deleting fixture rows.
    await sql(`begin; select id from public.calendars where id='${target}' for update;
      drop trigger if exists ${failureName} on public.operation_receipts;
      drop function if exists turni_private.${failureName}();
      delete from public.operation_receipts where calendar_id='${target}';
      delete from public.shifts where calendar_id='${target}';
      delete from public.shift_types where calendar_id='${target}';
      delete from public.calendar_members where calendar_id='${target}';
      delete from public.calendars where id='${target}'; commit; select true as save_fixture_removed;`);
    const absent = await sql(`select (
      (select count(*) from public.calendars where id='${target}') +
      (select count(*) from public.operation_receipts where calendar_id='${target}') +
      (select count(*) from public.shifts where calendar_id='${target}') +
      (select count(*) from public.shift_types where calendar_id='${target}') +
      (select count(*) from public.calendar_members where calendar_id='${target}') +
      (select count(*) from pg_trigger where tgname='${failureName}'))::int as remaining,
      to_regprocedure('turni_private.${failureName}()') is null as function_absent`, true);
    verify(absent[0]?.remaining === 0 && absent[0]?.function_absent === true, 'Save fixture, receipts and scoped failure trigger/function absent after cleanup');
  }
}
