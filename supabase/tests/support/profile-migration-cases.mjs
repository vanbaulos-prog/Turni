import assert from 'node:assert/strict';

// Scratch-engine regressions. Never create these parent roles in the hosted project.
export async function verifyProfileMigration(db, source) {
  let checks = 0;
  const policy = async () => (await db.query(`select policyname, roles, cmd, qual from pg_policies
    where schemaname='public' and tablename='profiles' order by policyname`)).rows;
  const before = await policy();
  async function rejected() {
    let error;
    try { await db.exec(source); } catch (failure) { error = failure; }
    await db.exec('rollback');
    assert.equal(error?.code, 'P0001');
    assert.match(error.message, /Unexpected effective SELECT/);
    checks++;
    assert.equal((await db.query(`select has_table_privilege('authenticated','public.profiles','SELECT') as allowed`)).rows[0].allowed, true);
    checks++;
    assert.deepEqual(await policy(), before);
    checks++;
  }
  await db.exec(`create role turni_profile_test_parent nologin;
    grant turni_profile_test_parent to authenticated;
    grant select on public.profiles to turni_profile_test_parent;`);
  await rejected();
  await db.exec(`revoke select on public.profiles from turni_profile_test_parent;
    grant select (created_at) on public.profiles to turni_profile_test_parent;`);
  await rejected();
  await db.exec(`revoke select (created_at) on public.profiles from turni_profile_test_parent;
    revoke turni_profile_test_parent from authenticated;
    drop role turni_profile_test_parent;
    grant select on public.profiles to public;
    grant select (created_at, updated_at) on public.profiles to public, anon, authenticated, service_role;`);
  await db.exec(source);
  const access = (await db.query(`select
    has_table_privilege('authenticated','public.profiles','SELECT') as whole_row,
    has_column_privilege('authenticated','public.profiles','user_id','SELECT') as id,
    has_column_privilege('authenticated','public.profiles','display_name','SELECT') as name,
    has_column_privilege('authenticated','public.profiles','created_at','SELECT') as created,
    has_any_column_privilege('anon','public.profiles','SELECT') as anonymous,
    has_any_column_privilege('service_role','public.profiles','SELECT') as service`)).rows[0];
  assert.deepEqual(access, { whole_row: false, id: true, name: true, created: false, anonymous: false, service: false });
  checks++;
  assert.deepEqual(await policy(), before);
  checks++;
  return checks;
}
