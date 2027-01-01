export function createProfileInterface({ document, cloud, available = () => false }) {
  const form = document.getElementById('accountProfileForm');
  const opener = document.getElementById('openAccount');
  const status = document.getElementById('profileNotice');
  const save = document.getElementById('profileSave');
  const fields = ['first_name','last_name','display_name'];
  const controls = ['profileFirstName','profileLastName','profileDisplayName'].map(id => document.getElementById(id));
  let epoch = 0, dirty = false, busy = false;
  let userId = null;
  const current = (ticket, context) => ticket === epoch && cloud.isCurrent({ ok: true, context });
  function clear() {
    epoch++; dirty = false; busy = false;
    userId = null;
    opener.textContent = 'Account'; opener.setAttribute('aria-label', 'Account');
    controls.forEach(control => { control.value = ''; });
    form.hidden = true; status.textContent = ''; save.disabled = true;
  }
  controls.forEach(control => control.addEventListener('input', () => { dirty = true; }));
  async function refresh() {
    if (!cloud.getContext()) { clear(); return; }
    if (userId && userId !== cloud.getContext().userId) clear();
    userId = cloud.getContext().userId;
    const ticket = ++epoch, context = cloud.getContext();
    form.hidden = false; save.disabled = !available() || busy;
    const result = await cloud.readProfile();
    if (!current(ticket, context)) return;
    if (!result.ok || !cloud.isCurrent(result)) { status.textContent = 'Profilo non disponibile. Riapri Account per riprovare.'; return; }
    const data = result.data;
    if (typeof data.display_name === 'string' && data.display_name.trim()) {
      const initials = data.display_name.trim().split(/\s+/u).filter(Boolean).map(part => [...part][0]).filter(Boolean);
      const avatar = (initials.length > 1 ? initials[0] + initials.at(-1) : initials[0]).toLocaleUpperCase('it-IT');
      opener.textContent = `${avatar} · ${data.display_name}`;
      opener.setAttribute('aria-label', `Profilo di ${data.display_name}`);
    } else { opener.textContent = 'Completa profilo'; opener.setAttribute('aria-label', 'Profilo incompleto'); }
    if (!dirty) controls.forEach((control, index) => {
      const value = !data.complete ? data.registration?.[fields[index]] ?? data[fields[index]] : data[fields[index]];
      control.value = typeof value === 'string' ? value : '';
    });
    status.textContent = !available() ? 'Gestione profilo in preparazione: il nuovo contratto cloud non è ancora attivato.'
      : dirty ? 'Profilo letto. I campi contengono modifiche ancora da confermare.'
        : data.complete ? 'Profilo aggiornato.' : 'Completa il profilo. I dati della registrazione sono una bozza privata: confermali prima di pubblicare il nome visualizzato.';
  }
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (!available() || busy || !form.reportValidity()) return;
    const context = cloud.getContext(); if (!context) return;
    const ticket = ++epoch, values = Object.fromEntries(fields.map((key,i) => [key, controls[i].value.trim()]));
    const fingerprint = controls.map(control => control.value).join('\u0000');
    busy = true; save.disabled = true; status.textContent = 'Salvataggio profilo…';
    try {
      const result = await cloud.saveProfile(values);
      if (!current(ticket, context)) return;
      if (!result.ok) { status.textContent = 'Esito non confermato. I campi sono conservati: riapri il profilo per rileggerlo prima di riprovare.'; return; }
      if (fingerprint === controls.map(control => control.value).join('\u0000')) dirty = false;
      await refresh();
    } catch {
      if (current(ticket, context)) status.textContent = 'Esito non confermato. I campi sono conservati: riapri il profilo per rileggerlo prima di riprovare.';
    } finally { if (cloud.isCurrent({ ok: true, context })) { busy = false; save.disabled = !available(); } }
  });
  clear();
  return { clear, refresh, hasPendingChanges: () => !!cloud.getContext() && (dirty || busy) };
}
