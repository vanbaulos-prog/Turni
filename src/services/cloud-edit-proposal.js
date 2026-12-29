import { getShiftInterval, findShiftConflicts } from './shift-utils.js';
import { getUsableActiveTypes, isUsableTypeRecord } from './type-utils.js';

const failure = code => ({ ok: false, code, outcome: 'not-sent' });
const contents = state => ({ shifts: state.shifts, shiftTypes: state.shiftTypes });

/** Proposal custodian composed by Modifica; cloud UI commands remain disabled.
 * Own one detached edit proposal and router handle. No DOM, storage or auto retry.
 * A future editor must retain this instance until confirmation or explicit exit.
 */
export function createCloudEditProposal({ state, boundary }) {
  const { applicationContext, cloudSave } = boundary;
  let pending = null;
  let epoch = 0;
  const reviews = new WeakMap();
  let reviewTask = null;
  let currentReview = null;
  const contextCurrent = entry => applicationContext.isCurrent(entry.context)
    && state.activeCalendarId === entry.calendarId;
  const baseCurrent = entry => contextCurrent(entry) && state.calendarRevision === entry.expectedRevision
    && JSON.stringify(contents(state)) === entry.base;
  const stale = () => ({ ok: false, code: 'stale-request', outcome: 'uncertain', replayRequired: true });

  function buildProposal(source, date, shiftId, entry) {
    let snapshot, proposed;
    try { snapshot = structuredClone(source); proposed = structuredClone(entry); }
    catch { return failure('invalid-snapshot'); }
    if (!snapshot.shifts || typeof snapshot.shifts !== 'object' || Array.isArray(snapshot.shifts)
      || !Array.isArray(snapshot.shiftTypes) || !proposed || typeof proposed !== 'object' || Array.isArray(proposed)) {
      return failure('invalid-snapshot');
    }
    const matches = Object.entries(snapshot.shifts).flatMap(([day, entries]) => Array.isArray(entries)
      ? entries.map((value, index) => ({ day, value, index })).filter(item => item.value?.id === shiftId) : []);
    if (typeof shiftId !== 'string' || !shiftId.trim() || matches.length !== 1 || matches[0].day !== date
      || proposed?.id !== shiftId || proposed.kind !== matches[0].value.kind) return failure('invalid-edit-target');
    const original = matches[0].value;
    const type = snapshot.shiftTypes.find(item => item?.id === proposed.typeId);
    const unchangedArchived = proposed.typeId === original.typeId && isUsableTypeRecord(type) && type.archived === true
      && snapshot.shiftTypes.filter(item => item?.id === proposed.typeId).length === 1;
    if (!unchangedArchived && !getUsableActiveTypes(snapshot.shiftTypes).some(item => item.id === proposed.typeId)) {
      return failure('type-unavailable');
    }
    // Same contract as Modifica: edit one existing ID in place, never move/recreate.
    if (!getShiftInterval(date, proposed).valid) return failure('invalid-interval');
    if (!findShiftConflicts(snapshot.shifts, date, proposed, { excludeId: shiftId }).valid) return failure('shift-conflict');
    const base = JSON.stringify(snapshot);
    snapshot.shifts[date][matches[0].index] = proposed;
    return { ok: true, snapshot, base, original, proposed };
  }

  function prepare({ date, shiftId, entry } = {}) {
    if (pending) return failure('edit-proposal-pending');
    const context = applicationContext.getContext();
    if (context?.backend !== 'supabase' || !['owner', 'editor'].includes(context.role)
      || context.calendarId !== state.activeCalendarId) return failure('cloud-edit-not-allowed');
    if (!Number.isSafeInteger(state.calendarRevision) || state.calendarRevision < 0) return failure('invalid-revision');
    const built = buildProposal(contents(state), date, shiftId, entry);
    if (!built.ok) return built;
    const { snapshot, base, original, proposed } = built;
    const result = cloudSave.prepareSaveAttempt(context.calendarId, snapshot, state.calendarRevision);
    if (!result.ok) return result;
    pending = { context, calendarId: context.calendarId, expectedRevision: state.calendarRevision,
      handle: result.attempt, snapshot, base, original, proposed, date, shiftId,
      status: 'prepared', sent: false, inFlight: null, confirmation: null };
    return { ok: true, outcome: 'prepared', operationId: pending.handle.operationId };
  }

  function readConflict() {
    const captured = pending, ticket = epoch;
    if (!captured || captured.status !== 'conflict') return Promise.resolve(failure('edit-conflict-required'));
    if (!baseCurrent(captured)) return Promise.resolve(failure('stale-request'));
    if (reviewTask) return reviewTask;
    currentReview = null;
    const task = (async () => {
      let snapshot;
      try { snapshot = structuredClone(await boundary.persistence.loadCalendarState(captured.calendarId)); }
      catch { return failure('snapshot-read-failed'); }
      if (ticket !== epoch || pending !== captured || !baseCurrent(captured)) return failure('stale-request');
      if (!snapshot) return failure('calendar-unavailable');
      if (snapshot.calendar?.id !== captured.calendarId || !Number.isSafeInteger(snapshot.revision)
        || snapshot.revision <= captured.expectedRevision || snapshot.calendar.revision !== snapshot.revision
        || !snapshot.shifts || typeof snapshot.shifts !== 'object' || Array.isArray(snapshot.shifts)
        || !Array.isArray(snapshot.shiftTypes)) return failure('invalid-conflict-snapshot');
      const matches = Object.entries(snapshot.shifts).flatMap(([date, entries]) => Array.isArray(entries)
        ? entries.filter(entry => entry?.id === captured.shiftId).map(entry => ({ date, entry })) : []);
      const latest = matches.length === 1 ? matches[0] : null;
      const fields = value => [value.id, value.typeId, value.kind, value.startTime, value.endTime,
        value.kind === 'timed' ? getShiftInterval(captured.date, value).endDate : null];
      const change = matches.length === 0 ? 'deleted' : matches.length > 1 ? 'ambiguous'
        : latest.date !== captured.date ? 'moved' : latest.entry.kind !== captured.proposed.kind ? 'kind-changed'
        : JSON.stringify(fields(latest.entry)) === JSON.stringify(fields(captured.original)) ? 'unchanged' : 'modified';
      const built = ['unchanged', 'modified'].includes(change)
        ? buildProposal(contents(snapshot), captured.date, captured.shiftId, captured.proposed) : failure('invalid-edit-target');
      const review = Object.freeze({});
      reviews.set(review, { captured, ticket, snapshot, built });
      currentReview = review;
      return { ok: true, outcome: 'review', review, change, canConfirm: built.ok === true,
        baseRevision: snapshot.revision, currentDate: latest?.date ?? null,
        original: structuredClone(captured.original), proposed: structuredClone(captured.proposed),
        current: latest ? structuredClone(latest.entry) : null,
        originalType: structuredClone(captured.snapshot.shiftTypes.find(type => type.id === captured.original.typeId) ?? null),
        currentType: structuredClone(snapshot.shiftTypes.find(type => type.id === latest?.entry.typeId) ?? null),
        proposedType: structuredClone(snapshot.shiftTypes.find(type => type.id === captured.proposed.typeId) ?? null) };
    })().catch(() => failure('invalid-conflict-snapshot'))
      .finally(() => { if (reviewTask === task) reviewTask = null; });
    reviewTask = task;
    return task;
  }

  function confirmConflict(review) {
    const known = review && reviews.get(review);
    if (!known || currentReview !== review) return failure('invalid-conflict-review');
    const { captured, ticket, snapshot, built } = known;
    if (ticket !== epoch || pending !== captured || captured.status !== 'conflict' || !baseCurrent(captured)) return failure('stale-request');
    if (!built.ok) return failure('edit-review-not-applicable');
    const result = cloudSave.prepareSaveAttempt(captured.calendarId, built.snapshot, snapshot.revision);
    if (!result.ok) return result;
    if (result.attempt.operationId === captured.handle.operationId) return failure('operation-id-reused');
    // This installs only the explicitly accepted READ baseline, never the draft.
    // A future save remains a separate explicit action, with a different operation ID.
    state.shifts = structuredClone(snapshot.shifts);
    state.shiftTypes = structuredClone(snapshot.shiftTypes);
    state.calendarRevision = snapshot.revision;
    pending = { context: captured.context, calendarId: captured.calendarId, expectedRevision: snapshot.revision,
      handle: result.attempt, snapshot: built.snapshot, base: built.base, original: built.original,
      proposed: built.proposed, date: captured.date, shiftId: captured.shiftId,
      status: 'prepared', sent: false, inFlight: null, confirmation: null };
    currentReview = null;
    return { ok: true, outcome: 'rebased', baseRevision: snapshot.revision, operationId: result.attempt.operationId };
  }

  function cancelConflict(review) {
    if (currentReview === review) currentReview = null;
  }

  function revisePrepared(entry) {
    const captured = pending;
    if (!captured || captured.status !== 'prepared' || captured.sent || captured.inFlight || reviewTask) {
      return failure('edit-unsent-proposal-required');
    }
    if (!baseCurrent(captured)) return failure('stale-request');
    const built = buildProposal(contents(state), captured.date, captured.shiftId, entry);
    if (!built.ok) return built;
    const result = cloudSave.prepareSaveAttempt(captured.calendarId, built.snapshot, captured.expectedRevision);
    if (!result.ok) return result;
    if (result.attempt.operationId === captured.handle.operationId) return failure('operation-id-reused');
    epoch++;
    currentReview = null;
    pending = { ...captured, snapshot: built.snapshot, base: built.base, original: built.original,
      proposed: built.proposed, handle: result.attempt, status: 'prepared', sent: false,
      inFlight: null, confirmation: null };
    return { ok: true, outcome: 'prepared-revised', operationId: result.attempt.operationId };
  }

  function run(replay) {
    const captured = pending, ticket = epoch;
    if (!captured) return Promise.resolve(failure('edit-proposal-required'));
    if (!contextCurrent(captured)) return Promise.resolve(stale());
    if (captured.inFlight) return captured.inFlight;
    if (captured.confirmation) {
      return Promise.resolve(cloudSave.isCurrent(captured.confirmation) ? captured.confirmation : stale());
    }
    if (captured.status === 'conflict' || captured.status === 'rejected') return Promise.resolve(failure('edit-review-required'));
    if (captured.status === 'uncertain' && !replay) return Promise.resolve(failure('edit-replay-required'));
    if (replay && !captured.sent) return Promise.resolve(failure('attempt-not-sent'));
    if (!baseCurrent(captured)) return Promise.resolve(captured.sent ? stale() : failure('edit-base-changed'));
    captured.status = 'saving';
    captured.sent = true;
    captured.inFlight = (async () => {
      let result;
      try { result = await cloudSave[replay ? 'replaySaveAttempt' : 'saveCalendarState'](captured.handle); }
      catch { result = { ok: false, code: 'save-response-unknown', outcome: 'uncertain', replayRequired: true }; }
      if (ticket !== epoch || pending !== captured || !baseCurrent(captured)) {
        captured.status = 'uncertain';
        return stale();
      }
      if (result?.ok && result.outcome === 'confirmed' && cloudSave.isCurrent(result)
        && result.operationId === captured.handle.operationId && result.calendarId === captured.calendarId
        && result.revision === captured.expectedRevision + 1) {
        // No await between the final context check and the one application commit.
        const installed = structuredClone(captured.snapshot);
        state.shifts = installed.shifts;
        state.calendarRevision = result.revision;
        captured.status = 'confirmed';
        captured.confirmation = result;
        return result;
      }
      if (!result || result.ok || result.outcome === 'uncertain') {
        captured.status = 'uncertain';
        return { ok: false, code: result?.code ?? 'save-response-unknown', outcome: 'uncertain', replayRequired: true };
      }
      captured.status = result.conflict ? 'conflict' : 'rejected';
      return result;
    })().finally(() => { captured.inFlight = null; });
    return captured.inFlight;
  }

  function getProposal() {
    if (!pending || !contextCurrent(pending)) return null; // Never expose old user's proposal to a new context.
    return structuredClone({ date: pending.date, shiftId: pending.shiftId, original: pending.original,
      proposed: pending.proposed, expectedRevision: pending.expectedRevision, operationId: pending.handle.operationId,
      status: pending.status });
  }

  function leave() {
    // Explicit discard of this controller's memory is not cancellation of a commit.
    const mayHaveCommitted = !!pending?.sent && !['conflict', 'rejected'].includes(pending.status);
    epoch++;
    currentReview = null;
    reviewTask = null;
    pending = null;
    return { ok: true, outcome: 'left', mayHaveCommitted };
  }

  return Object.freeze({ prepare, save: () => run(false), replay: () => run(true), getProposal, leave,
    readConflict, confirmConflict, cancelConflict, revisePrepared,
    hasPendingChanges: () => !!pending && contextCurrent(pending) && pending.status !== 'confirmed' });
}
