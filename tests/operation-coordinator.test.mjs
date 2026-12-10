import test from 'node:test';
import assert from 'node:assert/strict';
import { createOperationCoordinator } from '../src/services/operation-coordinator.js';

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

test('rifiuta una seconda operazione senza eseguirne il callback mentre la prima è attiva', async () => {
  const gate = deferred();
  const coordinator = createOperationCoordinator();
  let secondRan = false;
  const first = coordinator.run(() => gate.promise);

  const second = await coordinator.run(() => {
    secondRan = true;
    return 'non deve partire';
  });

  assert.equal(second.started, false);
  assert.equal(secondRan, false);
  assert.equal(coordinator.busy, true);
  gate.resolve('completata');
  assert.deepEqual(await first, { started: true, result: 'completata' });
  assert.equal(coordinator.busy, false);
});

test('un errore completa il rollback prima di rilasciare il lock e consente una nuova operazione', async () => {
  const gate = deferred();
  const coordinator = createOperationCoordinator();
  const originalShifts = { '2026-06-01': [{ id: 'existing', typeId: 'M2' }] };
  const state = { shifts: originalShifts, shiftTypes: [{ id: 'M2' }] };
  const saveError = new Error('scrittura fallita');

  const first = coordinator.run(async () => {
    state.shifts = { '2026-06-02': [{ id: 'pending', typeId: 'N' }] };
    try {
      await gate.promise;
    } catch (error) {
      state.shifts = originalShifts;
      throw error;
    }
  });

  const second = await coordinator.run(() => {
    state.shiftTypes = [{ id: 'N' }];
  });
  assert.equal(second.started, false);
  assert.deepEqual(state.shiftTypes, [{ id: 'M2' }]);

  gate.reject(saveError);
  await assert.rejects(first, saveError);
  assert.equal(state.shifts, originalShifts);
  assert.equal(coordinator.busy, false);

  const retry = await coordinator.run(() => {
    state.shiftTypes = [{ id: 'N' }];
    return 'retry salvato';
  });
  assert.deepEqual(retry, { started: true, result: 'retry salvato' });
  assert.deepEqual(state.shiftTypes, [{ id: 'N' }]);
});

test('rilascia il lock dopo il successo e preserva il risultato dell’operazione', async () => {
  const busyChanges = [];
  const coordinator = createOperationCoordinator(value => busyChanges.push(value));
  const first = await coordinator.run(async () => ({ ok: true, backend: 'indexedDB' }));
  const second = await coordinator.run(async () => ({ ok: true, backend: 'localStorage' }));

  assert.deepEqual(first, { started: true, result: { ok: true, backend: 'indexedDB' } });
  assert.deepEqual(second, { started: true, result: { ok: true, backend: 'localStorage' } });
  assert.deepEqual(busyChanges, [true, false, true, false]);
  assert.equal(coordinator.busy, false);
});
