import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { verifyProfileMigration } from './support/profile-migration-cases.mjs';

// Test tooling lives outside the application. No network or persistent database is used here.
const toolsDirectory = process.argv[2];
const selectedTest = process.argv[3];
if (selectedTest && !/^\d[\w-]*\.sql$/.test(selectedTest)) throw new Error('Invalid SQL test selection.');
if (!toolsDirectory) throw new Error('Provide the external directory containing PGlite and pglite-icu-full.');
const requireTools = createRequire(resolve(toolsDirectory, 'package.json'));
const { PGlite } = requireTools('@electric-sql/pglite');
const { icuDataDir } = requireTools('@electric-sql/pglite-icu-full');
const sqlRoot = new URL('../', import.meta.url);
const readSql = relative => readFile(new URL(relative, sqlRoot), 'utf8');
const db = await PGlite.create({ icuDataDir: await icuDataDir() });
let stage = 'bootstrap';
let migrationChecks = 0;
try {
  console.log((await db.query('select version() as version')).rows[0].version);
  await db.exec(await readSql('tests/support/bootstrap-local.sql'));
  const migrations = (await readdir(new URL('migrations/', sqlRoot))).filter(name => name.endsWith('.sql')).sort();
  for (const migration of migrations) {
    stage = migration;
    const source = await readSql('migrations/' + migration);
    if (migration === '20261222000400_profile_columns.sql') {
      migrationChecks = await verifyProfileMigration(db, source);
    } else {
      await db.exec(source);
    }
    console.log('Applied ' + migration);
  }
  await db.exec(await readSql('tests/support/assertions.sql'));
  const tests = (await readdir(new URL('tests/', sqlRoot)))
    .filter(name => /^\d.*\.sql$/.test(name) && (!selectedTest || name === selectedTest)).sort();
  if (tests.length === 0) throw new Error('SQL test not found.');
  let checks = migrationChecks;
  console.log(`Profile migration guard checks: ${migrationChecks} passed`);
  for (const file of tests) {
    stage = file;
    await db.exec('begin');
    try {
      await db.exec(await readSql('tests/support/fixtures.sql'));
      const results = await db.exec(await readSql('tests/' + file));
      const assertions = results.flatMap(result => result.rows).filter(row => typeof row.check === 'string');
      assert.ok(assertions.length > 0, 'No assertions in ' + file);
      assert.ok(assertions.every(row => row.check.startsWith('ok - ')), file);
      checks += assertions.length;
      console.log(`${file}: ${assertions.length} checks passed`);
    } finally {
      await db.exec('rollback');
    }
  }
  stage = 'collation compatibility fixtures';
  const collator = new Intl.Collator('en', { usage: 'search', sensitivity: 'accent', ignorePunctuation: false });
  const pairs = JSON.parse(await readFile(new URL('tests/support/name-pairs.json', sqlRoot), 'utf8'));
  for (const [left, right] of pairs) {
    const expected = collator.compare(left.trim().normalize('NFC'), right.trim().normalize('NFC')) === 0;
    const actual = await db.query(`select normalize(turni_private.trim_js($1), NFC)
      collate turni_private.calendar_names = normalize(turni_private.trim_js($2), NFC) as equal`, [left, right]);
    assert.equal(actual.rows[0].equal, expected, JSON.stringify([left, right]));
    checks++;
  }
  console.log(`Name comparisons against JavaScript: ${pairs.length} passed`);
  for (const [left, right] of pairs) {
    const expected = left.trim().toLowerCase() === right.trim().toLowerCase();
    const actual = await db.query(`select lower(turni_private.trim_js($1) collate turni_private.unicode_case)
      = lower(turni_private.trim_js($2) collate turni_private.unicode_case) as equal`, [left, right]);
    assert.equal(actual.rows[0].equal, expected, JSON.stringify([left, right]));
    checks++;
  }
  console.log(`Type-code comparisons against JavaScript: ${pairs.length} passed`);
  for (const [left, right] of pairs) {
    const expectedDuplicate = left.trim().toLowerCase() === right.trim().toLowerCase();
    const types = [left, right].map((code, index) => ({
      id: `parity-${index}`, code, description: 'Synthetic parity fixture', color: '#123456'
    }));
    let duplicate = false;
    try {
      await db.query('select turni_private.validate_snapshot_type_data($1::jsonb, $2::jsonb)',
        [JSON.stringify(types), '{}']);
    } catch (error) {
      if (error.code !== '22023' || error.message !== 'duplicate-active-type-code') throw error;
      duplicate = true;
    }
    assert.equal(duplicate, expectedDuplicate, 'Private validator type-code parity: ' + JSON.stringify([left, right]));
    checks++;
  }
  console.log(`Private type-validator comparisons against JavaScript: ${pairs.length} passed`);
  assert.equal((await db.query('select count(*)::int as count from public.calendars')).rows[0].count, 0);
  console.log(`Total SQL and name-comparison checks: ${checks}; fixtures rolled back`);
} catch (error) {
  console.error(`${stage}: ${error.code ?? error.name}: ${error.message}`);
  process.exitCode = 1;
} finally {
  await db.close();
}
