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
begin;
\ir support/fixtures.sql
\ir 006_calendar_rename.sql
rollback;
begin;
\ir support/fixtures.sql
\ir 007_snapshot_type_validation.sql
rollback;
begin;
\ir support/fixtures.sql
\ir 008_shift_interval_validation.sql
rollback;
begin;
\ir support/fixtures.sql
\ir 009_shift_identity_order_validation.sql
rollback;
begin;
\ir support/fixtures.sql
\ir 010_shift_overlap_validation.sql
rollback;
begin;
\ir support/fixtures.sql
\ir 011_type_transition_validation.sql
rollback;
begin;
\ir support/fixtures.sql
\ir 012_shift_transition_validation.sql
rollback;
begin;
\ir support/fixtures.sql
\ir 013_snapshot_save_attempt.sql
rollback;
begin;
\ir support/fixtures.sql
\ir 014_calendar_snapshot_save.sql
rollback;
begin;
\ir support/fixtures.sql
\ir 015_calendar_create.sql
rollback;
