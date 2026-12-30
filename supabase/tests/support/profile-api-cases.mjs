// Only ordinary JWTs prove permissions. The parent runner owns synthetic cleanup.
export async function testUserProfileApi({ request, users, verify }) {
  const [owner, editor, , stranger] = users;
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
}
