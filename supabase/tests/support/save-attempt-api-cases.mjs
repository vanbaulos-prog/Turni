import { randomUUID } from 'node:crypto';

// Isolation and minimal historical receipt only. No public snapshot save exists;
// this does NOT test a successful Data API save, retry, or real lost response.
export async function testSaveAttemptApi({ request, sql, users, calendars, verify }) {
  const owner = users[0];
  const operationId = randomUUID();
  const target = calendars[3]; // Existing synthetic tombstone; no current snapshot.
  const scope = `actor_id=eq.${owner.id}&operation_id=eq.${operationId}`;
  try {
    for (const user of [...users, undefined]) {
      const options = { method: 'POST', token: user?.token,
        body: { p_operation_id: operationId, p_calendar_id: target,
          p_expected_revision: 0, p_shift_types: [], p_shifts: {} } };
      const absent = await request('/rest/v1/rpc/prepare_calendar_snapshot_save', options);
      verify(absent.status === 404 && absent.data?.code === 'PGRST202',
        `No public save preparation for ${user?.role ?? 'anonymous'}`);
      const privateSchema = await request('/rest/v1/rpc/prepare_calendar_snapshot_save', {
        ...options, headers: { 'Content-Profile': 'turni_private' }
      });
      verify(privateSchema.status === 406 && privateSchema.data?.code === 'PGRST106',
        `Private save schema excluded for ${user?.role ?? 'anonymous'}`);
      const direct = await request('/rest/v1/calendars?id=eq.' + target, {
        method: 'PATCH', token: user?.token, body: { revision: 1 }
      });
      verify([401, 403].includes(direct.status) && direct.data?.code === '42501',
        `Direct revision write denied for ${user?.role ?? 'anonymous'}`);
    }
    // Administrative fixture, not evidence of an actual snapshot commit. Fixed
    // synthetic fingerprint stays in SQL and is never read through Data API.
    await sql(`insert into public.operation_receipts(actor_id,operation_id,operation_kind,calendar_id,payload_hash,result)
      values('${owner.id}','${operationId}','save-calendar','${target}',decode(repeat('66',32),'hex'),
        '{"ok":true,"revision":1}'::jsonb); select true as save_receipt_fixture_ready;`);
    const snapshot = await request('/rest/v1/rpc/read_calendar_snapshot', {
      method: 'POST', token: owner.token, body: { calendar: target }
    });
    verify(snapshot.status === 200 && snapshot.data === null, 'Receipt target has no current readable snapshot');
    const own = await request('/rest/v1/operation_receipts?select=operation_kind,result&' + scope, { token: owner.token });
    verify(own.status === 200 && own.data?.length === 1 && own.data[0].operation_kind === 'save-calendar'
      && own.data[0].result?.ok === true && own.data[0].result.revision === 1
      && JSON.stringify(Object.keys(own.data[0].result).sort()) === '["ok","revision"]',
    'Ordinary owner JWT reads only minimal synthetic historical save result');
    for (const user of users.slice(1)) {
      const foreign = await request('/rest/v1/operation_receipts?select=result&' + scope, { token: user.token });
      verify(foreign.status === 200 && foreign.data?.length === 0, `${user.role} cannot read another actor save receipt`);
    }
    const anonymous = await request('/rest/v1/operation_receipts?select=result&' + scope);
    verify([401, 403].includes(anonymous.status) && anonymous.data?.code === '42501', 'Anonymous receipt read denied');
    const hash = await request('/rest/v1/operation_receipts?select=payload_hash&' + scope, { token: owner.token });
    verify([401, 403].includes(hash.status) && hash.data?.code === '42501', 'Server payload fingerprint remains unreadable');
  } finally {
    await sql(`delete from public.operation_receipts where actor_id='${owner.id}' and operation_id='${operationId}';
      select true as save_receipt_fixture_removed;`);
    const remaining = await sql(`select count(*)::int as remaining from public.operation_receipts
      where actor_id='${owner.id}' and operation_id='${operationId}'`, true);
    verify(remaining[0]?.remaining === 0, 'Synthetic save receipt absent after cleanup');
  }
}
