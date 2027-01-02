const uuid = value => typeof value === 'string'
  && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value);

/** Scope the matrix fixture, not every operation previously made by its actors.
 * Keep ALL fixture actors in the query so RLS must enforce actor isolation.
 */
export function receiptFixtureFilter(actorIds, operationId) {
  if (!Array.isArray(actorIds) || !actorIds.length || !actorIds.every(uuid) || !uuid(operationId)) {
    throw new TypeError('Invalid receipt fixture identity');
  }
  return `actor_id=in.(${actorIds.join(',')})&operation_id=eq.${operationId}`;
}

/** Validate the unfiltered server response: never hide leaked rows client-side. */
export function matchesReceiptFixtureScope(response, actorId, operationId) {
  return response?.status === 200 && Array.isArray(response.data) && response.data.length === 1
    && response.data[0]?.actor_id === actorId && response.data[0]?.operation_id === operationId;
}
