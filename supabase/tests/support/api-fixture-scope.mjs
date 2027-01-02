const uuid = value => typeof value === 'string'
  && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value);

export function fixtureIds(values) {
  if (!Array.isArray(values) || !values.every(uuid)) throw new Error('Invalid tracked fixture identity');
  return [...new Set(values)];
}

// Independent fixture ACL calculation. Never call the SQL RLS helper to derive
// expectations, and never filter the ordinary JWT response to hide extra rows.
export function expectedFixtureCatalog(calendars, members, userId) {
  return calendars.filter(calendar => !calendar.deletedAt).flatMap(calendar => {
    const role = calendar.ownerId === userId ? 'owner'
      : members.find(member => member.calendarId === calendar.id && member.userId === userId)?.role;
    return role ? [{ id: calendar.id, name: calendar.name, ownerId: calendar.ownerId, revision: calendar.revision, role }] : [];
  });
}

export function matchesFixtureCatalog(actual, expected) {
  if (!Array.isArray(actual) || actual.length !== expected.length
    || new Set(actual.map(row => row?.id)).size !== actual.length) return false;
  const byId = new Map(expected.map(row => [row.id, row]));
  return actual.every(row => {
    const target = byId.get(row?.id);
    return target && ['id', 'name', 'ownerId', 'role', 'revision'].every(key => row[key] === target[key])
      && typeof row.ownerDisplayName === 'string';
  });
}

/** Base matrix is intentionally limited to the four seeded calendars/accounts.
 * Exact identities catch substitution/leaks even when a row count stays equal.
 */
export function matchesBasePermissionRows(table, rows, userIds, calendarIds, actorIndex) {
  if (!Array.isArray(rows) || rows.some(row => !row || typeof row !== 'object' || Array.isArray(row))) return false;
  const [shared, privateId, foreign] = calendarIds;
  const visible = actorIndex === 0 ? [shared, privateId] : actorIndex === 3 ? [foreign] : [shared];
  let actual, expected;
  if (table === 'profiles') {
    actual = rows.map(row => row.user_id); expected = actorIndex === 3 ? [userIds[3]] : userIds.slice(0, 3);
  } else if (table === 'calendars') {
    actual = rows.map(row => row.id); expected = visible;
  } else if (table === 'calendar_members') {
    actual = rows.map(row => `${row.calendar_id}:${row.user_id}:${row.role}`);
    expected = actorIndex === 3 ? [] : [`${shared}:${userIds[1]}:editor`, `${shared}:${userIds[2]}:viewer`];
  } else if (table === 'shift_types' || table === 'shifts') {
    actual = rows.map(row => `${row.calendar_id}:${row.id}`);
    const records = table === 'shift_types'
      ? { [shared]: ['N-old', 'N', 'M'], [privateId]: ['N'], [foreign]: ['N'] }
      : { [shared]: ['morning', 'night', 'day'], [privateId]: ['private'], [foreign]: ['foreign'] };
    expected = visible.flatMap(id => records[id].map(record => `${id}:${record}`));
  } else if (table === 'calendar_invitations') {
    actual = rows.map(row => `${row.calendar_id}:${row.email}`);
    expected = actorIndex === 0 ? [`${shared}:pending@test.invalid`, `${privateId}:private@test.invalid`]
      : actorIndex === 3 ? [`${foreign}:foreign@test.invalid`] : [];
  } else return false;
  return actual.length === expected.length && new Set(actual).size === actual.length
    && actual.every(id => expected.includes(id));
}

export function prepareFixtureCleanup({ runId, users, authUsers, trackedCalendars, calendars }) {
  const actorIds = fixtureIds(users.map(user => user.id)), calendarIds = fixtureIds(trackedCalendars);
  if (!uuid(runId) || actorIds.length !== users.length || authUsers.length !== users.length) throw new Error('Invalid run cleanup registry');
  for (const user of users) {
    const record = authUsers.find(record => record?.id === user.id);
    if (!record || record.email !== user.email || record.email !== `turni-step2-${runId}-${user.role}@example.com`
      || record.app_metadata?.turni_step2_run !== runId) throw new Error('Cleanup refused: account does not belong to this run');
  }
  // The metadata query must include BOTH tracked IDs and all calendars owned by
  // these synthetic actors. Refuse untracked owned data before account deletion,
  // and refuse a foreign ID returned by a defective RPC.
  if (calendars.some(row => !calendarIds.includes(row.id) || !actorIds.includes(row.ownerId))) {
    throw new Error('Cleanup refused: calendar outside the tracked synthetic scope');
  }
  return { actorIds, calendarIds };
}

export function fixtureCleanupSql(plan) {
  const actors = fixtureIds(plan.actorIds), calendars = fixtureIds(plan.calendarIds);
  if (!actors.length || !calendars.length) throw new Error('Empty fixture cleanup scope');
  const actorList = actors.map(id => `'${id}'`).join(','), calendarList = calendars.map(id => `'${id}'`).join(',');
  return `begin;
    select id from public.calendars where id in (${calendarList}) or owner_id in (${actorList}) for update;
    do $cleanup_guard$ begin
      if exists(select 1 from public.calendars where
        (id in (${calendarList}) and owner_id not in (${actorList})) or
        (owner_id in (${actorList}) and id not in (${calendarList}))) then
        raise exception 'Cleanup refused: calendar scope changed';
      end if;
    end; $cleanup_guard$;
    delete from public.operation_receipts where actor_id in (${actorList});
    delete from public.shifts where calendar_id in (${calendarList});
    delete from public.shift_types where calendar_id in (${calendarList});
    delete from public.calendar_members where calendar_id in (${calendarList});
    delete from public.calendar_invitations where calendar_id in (${calendarList});
    delete from public.calendars where id in (${calendarList});
    commit; select true as cleaned;`;
}
