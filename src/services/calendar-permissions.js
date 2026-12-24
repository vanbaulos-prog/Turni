// Presentation only: persistence remains the authoritative write boundary.
export function applyCalendarPermissions(state, context, document) {
  const writable = context?.canWrite === true;
  state.canWrite = writable;
  for (const id of ['openConfig', 'calendarActionsSlot', 'createCalendarFromSettings', 'backupCard']) {
    const control = document.getElementById(id);
    if (control) control.hidden = !writable;
  }
}
