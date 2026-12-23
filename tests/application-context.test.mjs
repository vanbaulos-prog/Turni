import test from 'node:test';
import assert from 'node:assert/strict';
import { createApplicationContext } from '../src/services/application-context.js';

function fixture() {
  let session = null;
  const provider = {
    getContext: () => session,
    isCurrent: result => !!session && result.ok && result.context.userId === session.userId && result.context.generation === session.generation
  };
  return { context: createApplicationContext({ cloudProvider: provider }), setSession: value => { session = value; } };
}

test('local context permits writes and calendar selection invalidates old captures', () => {
  const { context } = fixture();
  const initial = context.getContext();
  assert.equal(context.canWrite(initial), true);
  const selected = context.selectCalendar(initial, 'local-default');
  assert.equal(selected.calendarId, 'local-default');
  assert.equal(context.isCurrent(initial), false);
  assert.equal(context.canWrite(selected), true);
});

test('cloud without a verified session has no usable context', () => {
  const { context } = fixture();
  assert.equal(context.useCloud(), null);
  assert.equal(context.canWrite(null), false);
});

test('all cloud roles are read-only', () => {
  const { context, setSession } = fixture();
  setSession({ userId: 'A', generation: 1 });
  let current = context.useCloud();
  for (const role of ['owner', 'editor', 'viewer']) {
    current = context.selectCalendar(current, 'calendar', role);
    assert.equal(current.role, role);
    assert.equal(context.canWrite(current), false);
  }
  assert.equal(context.selectCalendar(current, 'other', 'unknown'), null);
});

test('account changes and refresh invalidate captures before publication', () => {
  const { context, setSession } = fixture();
  setSession({ userId: 'A', generation: 1 });
  const a = context.useCloud();
  setSession({ userId: 'B', generation: 2 });
  assert.equal(context.isCurrent(a), false);
  const b = context.useCloud();
  setSession({ userId: 'B', generation: 3 });
  assert.equal(context.isCurrent(b), false);
  assert.equal(context.getContext(), null);
});

test('returning to local never restores a previous capture', () => {
  const { context, setSession } = fixture();
  const local = context.getContext();
  setSession({ userId: 'A', generation: 1 });
  const cloud = context.useCloud();
  const next = context.useLocal();
  assert.equal(context.isCurrent(local), false);
  assert.equal(context.isCurrent(cloud), false);
  assert.equal(context.canWrite(next), true);
});

test('explicit invalidation removes cloud context and rejects stale selection', () => {
  const { context, setSession } = fixture();
  setSession({ userId: 'A', generation: 1 });
  const captured = context.useCloud();
  context.invalidate();
  assert.equal(context.getContext(), null);
  assert.equal(context.selectCalendar(captured, 'calendar', 'owner'), null);
});
