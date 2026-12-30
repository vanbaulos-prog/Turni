import { getShiftInterval, findShiftConflicts } from './shift-utils.js';
import { getUsableActiveTypes } from './type-utils.js';

const failure = code => ({ ok: false, code, outcome: 'not-sent' });
const stale = () => ({ ok: false, code: 'stale-request', outcome: 'uncertain', replayRequired: true });
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value)
  && [Object.prototype, null].includes(Object.getPrototypeOf(value));
const contents = state => ({ shiftTypes: state.shiftTypes, shifts: state.shifts });

// Detached data only: never invoke getters/toJSON or silently erase extra fields.
// The existing save adapter remains authoritative for the canonical cloud DTO.
function copyData(value, ancestors = new Set()) {
  if (value === null || ['string', 'boolean', 'undefined'].includes(typeof value)) return value;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if ((!record(value) && !Array.isArray(value)) || ancestors.has(value)) throw new TypeError('Invalid snapshot data');
  ancestors.add(value);
  const array = Array.isArray(value), result = array ? [] : {};
  const keys = Reflect.ownKeys(value);
  if (array && keys.length !== value.length + 1) throw new TypeError('Invalid snapshot array');
  const names = array ? Array.from({ length: value.length }, (_, index) => String(index)) : keys;
  for (const key of names) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (typeof key !== 'string' || !descriptor?.enumerable || !('value' in descriptor)) throw new TypeError('Invalid snapshot field');
    Object.defineProperty(result, key, { value: copyData(descriptor.value, ancestors), enumerable: true, configurable: true, writable: true });
  }
  ancestors.delete(value);
  return result;
}

/** Isolated multi-day insertion custodian. No controller, DOM, storage or auto retry.
 * Prepare appends new IDs to a complete baseline; never replaces existing entries.
 * A confirmed receipt and applying its snapshot are deliberately separate steps.
 */
export function createCloudInsertProposal({ state, boundary }) {
  const { applicationContext, cloudSave } = boundary;
  let pending = null, epoch = 0;
  const reviews = new WeakMap();
  let currentReview = null;
  const contextCurrent = entry => applicationContext.isCurrent(entry.context) && state.activeCalendarId === entry.calendarId;
  const baseCurrent = entry => {
    try { return contextCurrent(entry) && state.calendarRevision === entry.expectedRevision
      && JSON.stringify(copyData(contents(state))) === entry.base; }
    catch { return false; }
  };

  function buildProposal(source, draft) {
    let snapshot, additions;
    try { snapshot = copyData(source); additions = copyData(draft); }
    catch { return failure('invalid-snapshot'); }
    if (!record(snapshot.shifts) || !Array.isArray(snapshot.shiftTypes) || !record(additions)) return failure('invalid-snapshot');
    const dates = Object.keys(additions);
    if (dates.some(date => !Array.isArray(additions[date]))) return failure('invalid-insert-draft');
    if (!dates.length || dates.some(date => !additions[date].length)) return failure('empty-insert-draft');
    const base = JSON.stringify(snapshot), ids = new Set();
    for (const entries of Object.values(snapshot.shifts)) {
      if (!Array.isArray(entries)) return failure('invalid-snapshot');
      for (const entry of entries) {
        if (!record(entry) || typeof entry.id !== 'string' || !entry.id.trim() || ids.has(entry.id)) return failure('invalid-snapshot');
        ids.add(entry.id);
      }
    }
    const activeTypes = new Set(getUsableActiveTypes(snapshot.shiftTypes).map(type => type.id));
    for (const date of dates) {
      for (const entry of additions[date]) {
        if (!record(entry) || typeof entry.id !== 'string' || !entry.id.trim()) return failure('invalid-shift-id');
        if (ids.has(entry.id)) return { ...failure('shift-id-conflict'), problem: { date, entry } };
        ids.add(entry.id);
        if (!activeTypes.has(entry.typeId)) return { ...failure('type-unavailable'), problem: { date, entry } };
        if (!getShiftInterval(date, entry).valid) return failure('invalid-interval');
      }
      // Preserve every old entry and its order, including historical overlaps.
      snapshot.shifts[date] = [...(snapshot.shifts[date] ?? []), ...additions[date]];
    }
    for (const date of dates) for (const entry of additions[date]) {
      const check = findShiftConflicts(snapshot.shifts, date, entry, { excludeId: entry.id });
      if (!check.valid) return { ...failure('shift-conflict'), problem: { date, entry, conflicts: check.conflicts } };
    }
    return { ok: true, snapshot, additions, base };
  }

  function prepare({ draft } = {}, replace = null) {
    if (pending && pending !== replace) return failure('insert-proposal-pending');
    const context = applicationContext.getContext();
    if (context?.backend !== 'supabase' || !['owner', 'editor'].includes(context.role)
      || !context.calendarId || context.calendarId !== state.activeCalendarId) return failure('cloud-insert-not-allowed');
    if (!Number.isSafeInteger(state.calendarRevision) || state.calendarRevision < 0
      || state.calendarRevision >= Number.MAX_SAFE_INTEGER) return failure('invalid-revision');
    const built = buildProposal(contents(state), draft);
    if (!built.ok) return built;
    const { snapshot, additions, base } = built;
    const expectedRevision = state.calendarRevision;
    const result = cloudSave.prepareSaveAttempt(context.calendarId, snapshot, expectedRevision);
    if (!result.ok) return result;
    if (replace && result.attempt.operationId === replace.handle.operationId) return failure('operation-id-reused');
    const entry = { context, calendarId: context.calendarId, expectedRevision, base, snapshot, draft: additions,
      handle: result.attempt, status: 'prepared', sent: false, inFlight: null, confirmation: null, applied: false };
    if (!baseCurrent(entry)) return failure('insert-base-changed');
    epoch++; currentReview = null; pending = entry;
    return { ok: true, outcome: 'prepared', operationId: entry.handle.operationId };
  }

  function reviewConflict(snapshot, draft) {
    const entry = pending;
    if (!entry || entry.status !== 'conflict') return failure('insert-conflict-required');
    if (!baseCurrent(entry)) return failure('stale-request');
    currentReview = null;
    let latest, proposed;
    try { latest = copyData(snapshot); } catch { return failure('invalid-conflict-snapshot'); }
    try { proposed = copyData(draft); } catch { return failure('invalid-insert-draft'); }
    if (latest?.calendar?.id !== entry.calendarId || !Number.isSafeInteger(latest.revision)
      || latest.revision <= entry.expectedRevision || latest.revision >= Number.MAX_SAFE_INTEGER
      || latest.calendar.revision !== latest.revision || !record(latest.shifts) || !Array.isArray(latest.shiftTypes)) return failure('invalid-conflict-snapshot');
    const built = buildProposal(contents(latest), proposed);
    if (built.code === 'invalid-snapshot') return failure('invalid-conflict-snapshot');
    const review = Object.freeze({});
    reviews.set(review, { entry, epoch, latest, built }); currentReview = review;
    return { ok: true, outcome: 'review', review, canConfirm: built.ok,
      issue: built.code ?? null, problem: built.problem ? structuredClone(built.problem) : null,
      base: JSON.parse(entry.base), latest: structuredClone(contents(latest)), draft: proposed };
  }

  function confirmConflict(review) {
    const known = review && reviews.get(review);
    if (!known || currentReview !== review) return failure('invalid-conflict-review');
    const { entry, latest, built } = known;
    if (known.epoch !== epoch || pending !== entry || entry.status !== 'conflict' || !baseCurrent(entry)) return failure('stale-request');
    if (!built.ok) return { ...failure(built.code), problem: built.problem ? structuredClone(built.problem) : null };
    const result = cloudSave.prepareSaveAttempt(entry.calendarId, built.snapshot, latest.revision);
    if (!result.ok) return result;
    if (result.attempt.operationId === entry.handle.operationId) return failure('operation-id-reused');
    if (!baseCurrent(entry)) return failure('stale-request');
    // Explicitly adopt the read baseline only. Draft submission remains a later action.
    state.shifts = structuredClone(latest.shifts); state.shiftTypes = structuredClone(latest.shiftTypes);
    state.calendarRevision = latest.revision;
    epoch++; currentReview = null;
    pending = { ...entry, expectedRevision: latest.revision, base: built.base, snapshot: built.snapshot, draft: built.additions,
      handle: result.attempt, status: 'prepared', sent: false, inFlight: null, confirmation: null, applied: false };
    return { ok: true, outcome: 'rebased', baseRevision: latest.revision, operationId: result.attempt.operationId };
  }

  function revisePrepared(draft) {
    const entry = pending;
    if (!entry || entry.sent || entry.inFlight || entry.status !== 'prepared') return failure('insert-unsent-proposal-required');
    if (!baseCurrent(entry)) return failure('stale-request');
    const built = buildProposal(contents(state), draft);
    if (!built.ok) return built;
    const result = cloudSave.prepareSaveAttempt(entry.calendarId, built.snapshot, entry.expectedRevision);
    if (!result.ok) return result;
    if (result.attempt.operationId === entry.handle.operationId) return failure('operation-id-reused');
    if (!baseCurrent(entry)) return failure('stale-request');
    epoch++; currentReview = null;
    pending = { ...entry, handle: result.attempt, snapshot: built.snapshot, draft: built.additions };
    return { ok: true, outcome: 'proposal-revised', operationId: result.attempt.operationId };
  }

  function run(replay) {
    const entry = pending, ticket = epoch;
    if (!entry) return Promise.resolve(failure('insert-proposal-required'));
    if (!contextCurrent(entry)) return Promise.resolve(stale());
    if (entry.inFlight) return entry.inFlight;
    if (entry.confirmation) return Promise.resolve(cloudSave.isCurrent(entry.confirmation) ? entry.confirmation : stale());
    if (['conflict', 'rejected'].includes(entry.status)) return Promise.resolve(failure('insert-review-required'));
    if (entry.status === 'uncertain' && !replay) return Promise.resolve(failure('insert-replay-required'));
    if (replay && !entry.sent) return Promise.resolve(failure('attempt-not-sent'));
    if (!entry.sent && !baseCurrent(entry)) return Promise.resolve(failure('insert-base-changed'));
    // Replay may recover a historical receipt even if the published base changed.
    // applyConfirmed still refuses to overwrite that changed base.
    entry.status = 'saving'; entry.sent = true;
    const task = (async () => {
      let result;
      try { result = await cloudSave[replay ? 'replaySaveAttempt' : 'saveCalendarState'](entry.handle); }
      catch { result = { ok: false, code: 'save-response-unknown', outcome: 'uncertain', replayRequired: true }; }
      if (ticket !== epoch || pending !== entry || !contextCurrent(entry)) {
        entry.status = 'uncertain'; return stale();
      }
      if (result?.ok && result.outcome === 'confirmed' && cloudSave.isCurrent(result)
        && result.operationId === entry.handle.operationId && result.calendarId === entry.calendarId
        && result.revision === entry.expectedRevision + 1) {
        entry.status = 'confirmed'; entry.confirmation = result;
        return result;
      }
      if (!result || result.ok || result.outcome === 'uncertain') {
        entry.status = 'uncertain';
        return { ok: false, code: result?.code ?? 'save-response-unknown', outcome: 'uncertain', replayRequired: true };
      }
      entry.status = result.conflict ? 'conflict' : 'rejected';
      return result;
    })().finally(() => { entry.inFlight = null; });
    entry.inFlight = task;
    return task;
  }

  function applyConfirmed() {
    const entry = pending;
    if (!entry?.confirmation) return failure('insert-confirmation-required');
    if (!contextCurrent(entry) || !cloudSave.isCurrent(entry.confirmation)) return failure('stale-request');
    if (entry.applied) return { ok: true, outcome: 'already-applied', revision: entry.confirmation.revision };
    if (!baseCurrent(entry)) return failure('insert-base-changed');
    // No await between context/base verification and the single application update.
    state.shifts = structuredClone(entry.snapshot.shifts);
    state.calendarRevision = entry.confirmation.revision;
    entry.applied = true;
    return { ok: true, outcome: 'applied', revision: entry.confirmation.revision };
  }

  function getProposal() {
    if (!pending || !contextCurrent(pending)) return null;
    return structuredClone({ calendarId: pending.calendarId, expectedRevision: pending.expectedRevision,
      operationId: pending.handle.operationId, status: pending.status, sent: pending.sent, draft: pending.draft, snapshot: pending.snapshot,
      applied: pending.applied, canApply: !!pending.confirmation && !pending.applied
        && cloudSave.isCurrent(pending.confirmation) && baseCurrent(pending) });
  }
  function leave() {
    const mayHaveCommitted = !!pending?.sent && !pending.applied && !['conflict', 'rejected'].includes(pending.status);
    epoch++; pending = null; currentReview = null;
    return { ok: true, outcome: 'left', mayHaveCommitted };
  }
  return Object.freeze({ prepare, save: () => run(false), replay: () => run(true), applyConfirmed, getProposal, leave,
    prepareNext: ({ draft } = {}) => pending?.status === 'confirmed' && pending.applied
      ? prepare({ draft }, pending) : failure('insert-confirmation-required'),
    revisePrepared, reviewConflict, confirmConflict, cancelConflict: review => { if (currentReview === review) currentReview = null; },
    hasPendingChanges: () => !!pending && contextCurrent(pending) && !pending.applied });
}
