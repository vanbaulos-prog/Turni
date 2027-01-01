// Only ordinary JWTs prove permissions. The parent runner owns synthetic cleanup.
export async function testUserProfileApi({ request, sql, users, calendars, verify }) {
  const [owner, editor, viewer, stranger] = users;
  const read = user => request('/rest/v1/rpc/read_my_profile', { method: 'POST', token: user?.token, body: {} });
  const before = await read(owner);
  verify(before.status === 200 && before.data.user_id === owner.id, 'Verified account reads only its own profile');
  const saved = await request('/rest/v1/rpc/complete_my_profile', { method: 'POST', token: owner.token,
    body: { p_first_name: 'Synthetic', p_last_name: 'Private', p_display_name: 'Synthetic public label' } });
  verify(saved.status === 200 && saved.data.complete === true, 'Verified owner completes private and public profile atomically');
  const own = await read(owner);
  verify(own.data.first_name === 'Synthetic' && own.data.last_name === 'Private', 'Private fields readable by self RPC');
  const shared = await request(`/rest/v1/profiles?select=user_id,display_name&user_id=eq.${owner.id}`, { token: editor.token });
  verify(shared.status === 200 && shared.data.length === 1 && Object.keys(shared.data[0]).sort().join(',') === 'display_name,user_id', 'Collaborator receives only ID and public label');
  const unknown = await request(`/rest/v1/profiles?select=user_id,display_name&user_id=eq.${owner.id}`, { token: stranger.token });
  verify(unknown.status === 200 && unknown.data.length === 0, 'Stranger cannot read shared row');
  const privateTable = await request('/rest/v1/profile_details?select=*', { token: editor.token, headers: { 'Accept-Profile': 'turni_private' } });
  verify([400,401,403,404,406].includes(privateTable.status), 'Private storage not exposed to collaborators');
  const timestamps = await request('/rest/v1/profiles?select=created_at', { token: editor.token });
  verify([401,403].includes(timestamps.status), 'Shared timestamp privilege remains revoked');
  const anonymous = await read(); verify([401,403].includes(anonymous.status), 'Anonymous profile RPC denied');
  const other = await read(editor); verify(other.status === 200 && other.data.user_id === editor.id && other.data.first_name !== 'Synthetic', 'Same RPC cannot target another user');
  const invalid = await request('/rest/v1/rpc/complete_my_profile', { method: 'POST', token: owner.token,
    body: { p_first_name: '', p_last_name: 'Discard', p_display_name: 'Discard' } });
  verify(invalid.status >= 400 && (await read(owner)).data.display_name === 'Synthetic public label', 'Rejected update rolls back public and private profile');

  const privileges = await sql(`select
    (select relrowsecurity from pg_class where oid='public.profiles'::regclass) as shared_rls,
    (select relrowsecurity from pg_class where oid='turni_private.profile_details'::regclass) as private_rls,
    has_table_privilege('authenticated','public.profiles','SELECT') as full_select,
    has_column_privilege('authenticated','public.profiles','user_id','SELECT') as id_select,
    has_column_privilege('authenticated','public.profiles','display_name','SELECT') as label_select,
    has_column_privilege('authenticated','public.profiles','created_at','SELECT') as timestamp_select,
    has_table_privilege('authenticated','turni_private.profile_details','SELECT,INSERT,UPDATE,DELETE') as private_access,
    has_function_privilege('anon','public.complete_my_profile(text,text,text)','EXECUTE') as anon_write`, true);
  const acl = privileges[0];
  verify(acl.shared_rls && acl.private_rls && acl.id_select && acl.label_select
    && !acl.full_select && !acl.timestamp_select && !acl.private_access && !acl.anon_write,
    'Effective inherited/PUBLIC privileges preserve minimal columns and private RLS');
  for (const actor of [owner, editor, viewer]) {
    const self = await read(actor);
    verify(self.status === 200 && self.data.user_id === actor.id, `${actor.role} reads only its own profile through ordinary JWT`);
    const wildcard = await request('/rest/v1/profiles?select=*', { token: actor.token });
    verify([401,403].includes(wildcard.status), `${actor.role} cannot use wildcard to obtain profile timestamps`);
  }
  const direct = await request(`/rest/v1/profiles?user_id=eq.${owner.id}`, {
    method: 'PATCH', token: owner.token, body: { display_name: 'Forbidden direct update' }
  });
  verify([401,403].includes(direct.status) && (await read(owner)).data.display_name === 'Synthetic public label',
    'Even the owner cannot bypass the profile RPC with a direct write');
  const target = await request('/rest/v1/rpc/read_my_profile', { method: 'POST', token: editor.token, body: { user_id: owner.id } });
  verify([400,404].includes(target.status), 'Profile RPC accepts no target identity supplied by a collaborator');

  // Fixture-only Auth mutation tests the SQL check, not an administrative permission claim.
  try {
    await sql(`update auth.users set email_confirmed_at=null where id='${owner.id}'; select true as unconfirmed_fixture;`);
    verify((await read(owner)).status === 403, 'An ordinary still-valid JWT cannot read private profile after email verification is removed');
    const unverifiedWrite = await request('/rest/v1/rpc/complete_my_profile', { method: 'POST', token: owner.token,
      body: { p_first_name: 'Rejected', p_last_name: 'Rejected', p_display_name: 'Rejected' } });
    verify(unverifiedWrite.status === 403, 'An ordinary JWT cannot promote an unverified Auth account');
  } finally {
    await sql(`update auth.users set email_confirmed_at=now() where id='${owner.id}'; select true as restored_verified_fixture;`);
  }
  verify((await read(owner)).data.first_name === 'Synthetic', 'Rejected unverified write preserved private data');

  try {
    await sql(`insert into public.calendar_members(calendar_id,user_id,role) values('${calendars[1]}','${editor.id}','editor');
      delete from public.calendar_members where calendar_id='${calendars[0]}' and user_id='${editor.id}'; select true as first_relation_removed;`);
    const secondRelation = await request(`/rest/v1/profiles?select=user_id,display_name&user_id=eq.${owner.id}`, { token: editor.token });
    verify(secondRelation.status === 200 && secondRelation.data.length === 1, 'Second relationship preserves only the minimal shared profile');
    await sql(`delete from public.calendar_members where calendar_id='${calendars[1]}' and user_id='${editor.id}'; select true as final_relation_removed;`);
    const revoked = await request(`/rest/v1/profiles?select=user_id,display_name&user_id=eq.${owner.id}`, { token: editor.token });
    verify(revoked.status === 200 && revoked.data.length === 0, 'Last relationship revocation removes shared profile visibility using the same JWT');
    verify((await read(editor)).data.user_id === editor.id, 'Own profile remains readable after collaboration revocation');
  } finally {
    await sql(`delete from public.calendar_members where calendar_id='${calendars[1]}' and user_id='${editor.id}';
      insert into public.calendar_members(calendar_id,user_id,role) values('${calendars[0]}','${editor.id}','editor')
      on conflict(calendar_id,user_id) do update set role=excluded.role; select true as membership_restored;`);
  }
}
