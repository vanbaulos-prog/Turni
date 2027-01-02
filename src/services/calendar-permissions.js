// Presentation only: persistence remains the authoritative write boundary.
export function canEditCloudShift(state, context) {
  return state.cloudSnapshotChangePending !== true && cloudCalendarAccess(state,context);
}
function cloudCalendarAccess(state,context) {
  return state.calendarActionsPending !== true && context?.backend === 'supabase' && ['owner', 'editor'].includes(context.role)
    && typeof context.calendarId === 'string' && !!context.calendarId
    && context.calendarId === state.activeCalendarId
    && Number.isSafeInteger(state.calendarRevision) && state.calendarRevision >= 0;
}
export const canManageCloudTypes = (state,context) => cloudCalendarAccess(state,context)
  && typeof context.userId==='string' && !!context.userId
  && (!state.cloudSnapshotChangePending || state.cloudSnapshotChangeOwner==='typeCloud');
export const canDeleteCloudShift = (state,context) => cloudCalendarAccess(state,context)
  && typeof context.userId==='string' && !!context.userId
  && (!state.cloudSnapshotChangePending || state.cloudSnapshotChangeOwner==='deleteCloud');

export function canInsertCloudShift(state, context) {
  return canEditCloudShift(state, context) && typeof context.userId === 'string' && !!context.userId
    && state.calendarRevision < Number.MAX_SAFE_INTEGER;
}

export function applyCalendarPermissions(state, context, document) {
  const writable = context?.canWrite === true;
  state.canWrite = writable;
  state.canEditExistingShifts = canEditCloudShift(state, context);
  state.canInsertShifts = canInsertCloudShift(state, context);
  state.canManageTypes=canManageCloudTypes(state,context);
  state.canDeleteShift=canDeleteCloudShift(state,context);
  const saveEdit = document.getElementById('saveEdit');
  if (saveEdit) saveEdit.disabled = !writable;
  for (const id of ['calendarActionsSlot', 'backupCard']) {
    const control = document.getElementById(id);
    if (control) control.hidden = !writable;
  }
  const config=document.getElementById('openConfig');
  if(config){config.hidden=!writable && !canManageCloudTypes(state,context);config.disabled=!writable && !canManageCloudTypes(state,context);}
  const create = document.getElementById('createCalendarFromSettings');
  if (create) create.hidden = !writable && !(context?.backend === 'supabase' && !!context.userId);
}
