\set ON_ERROR_STOP on
-- Run only against an isolated development database. Fixtures are always rolled back.
\ir support/assertions.sql
begin;
\ir support/fixtures.sql
\ir 001_rls.sql
rollback;
begin;
\ir support/fixtures.sql
\ir 002_constraints.sql
rollback;
begin;
\ir support/fixtures.sql
\ir 003_snapshot.sql
rollback;
begin;
\ir support/fixtures.sql
\ir 004_profile_columns.sql
rollback;
begin;
\ir support/fixtures.sql
\ir 005_calendar_catalog.sql
rollback;
