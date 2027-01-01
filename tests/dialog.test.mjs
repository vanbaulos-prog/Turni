import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

let importSequence = 0;

async function setup(t) {
  class Element extends EventTarget {
    constructor(tag) {
      super();
      this.tag = tag;
      this.children = [];
      this.attributes = new Map();
      this.value = '';
      this.isConnected = true;
    }

    append(...children) { children.forEach(child => this.appendChild(child)); }
    appendChild(child) { child.parent = this; this.children.push(child); }
    replaceChildren() { this.children = []; }
    querySelector(selector) {
      return this.children.find(child => child.className?.split(' ').includes(selector.slice(1)));
    }
    setAttribute(name, value) { this.attributes.set(name, value); }
    removeAttribute(name) { this.attributes.delete(name); }
    focus() { document.activeElement = this; }
    showModal() { assert.ok(!this.open); this.open = true; }
    getBoundingClientRect() { return { left: 100, right: 500, top: 100, bottom: 400 }; }
    close() {
      assert.ok(this.open);
      this.open = false;
      this.closeCount = (this.closeCount ?? 0) + 1;
      queueMicrotask(() => this.dispatchEvent(new Event('close')));
    }
    requestSubmit() {
      assert.equal(this.tag, 'form');
      assert.equal(this.dispatchEvent(new Event('submit', { cancelable: true })), false);
    }
    click() {
      if (this.disabled) return;
      this.dispatchEvent(new Event('click', { cancelable: true }));
      if (this.type === 'submit') this.parent.parent.requestSubmit();
    }
  }

  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const elements = new Map();
  for (const [markup, tag, id] of html.matchAll(/<([a-z][a-z0-9]*)\b[^>]*\bid="(appDialog\w*|createCalendarFromSettings)"[^>]*>/g)) {
    const element = new Element(tag);
    element.disabled = /\sdisabled\b/.test(markup);
    elements.set(id, element);
  }
  const modal = elements.get('appDialog');
  const title = elements.get('appDialogTitle');
  const actions = elements.get('appDialogActions');
  const opener = elements.get('createCalendarFromSettings');
  const openerInitiallyDisabled = opener.disabled;
  opener.disabled = false;
  const body = new Element('body');
  const document = {
    body,
    activeElement: opener,
    createElement: tag => new Element(tag),
    getElementById: id => elements.get(id)
  };

  const persistenceAccess = [];
  for (const [name, descriptor] of Object.entries({
    document: { value: document },
    indexedDB: { get() { persistenceAccess.push('IndexedDB'); throw new Error('Accesso inatteso'); } },
    localStorage: { get() { persistenceAccess.push('LocalStorage'); throw new Error('Accesso inatteso'); } }
  })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, ...descriptor });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, name, previous);
      else delete globalThis[name];
    });
  }
  t.after(() => assert.deepEqual(persistenceAccess, []));

  const { dialog } = await import(`../src/components/dialog.js?test=${++importSequence}`);
  const prompt = () => {
    const [form] = actions.children;
    const [label, input, help, error, row] = form.children;
    const [cancel, submit] = row.children;
    return { form, label, input, help, error, cancel, submit };
  };
  const pressEnter = () => {
    const field = document.activeElement;
    assert.equal(field.tag, 'input');
    // Simulate the native implicit submit of a form with a single text field.
    field.parent.requestSubmit();
  };
  const pressEscape = () => {
    assert.equal(modal.dispatchEvent(new Event('cancel', { cancelable: true })), false);
  };
  return { dialog, modal, title, actions, opener, openerInitiallyDisabled, document, prompt, pressEnter, pressEscape };
}

test('dialoghi generali accodati risolvono una volta e la chiusura nativa precede la richiesta successiva', async t => {
  const ui = await setup(t);
  const first = ui.dialog.confirm({ title: 'Prima richiesta' });
  const second = ui.dialog.info({ title: 'Seconda richiesta' });
  assert.equal(ui.title.textContent, 'Prima richiesta');
  ui.actions.children[1].click();
  assert.equal(ui.modal.open, false);
  assert.equal(await first, true);
  assert.equal(ui.title.textContent, 'Seconda richiesta');
  assert.equal(ui.modal.open, true);
  ui.pressEscape();
  assert.equal(await second, false);
  assert.equal(ui.document.activeElement, ui.opener);
  assert.equal(ui.modal.closeCount, 2);
});

test('v79: account invalidation cancels active and queued dialogs without showing old content', async t => {
  const ui = await setup(t);
  const active = ui.dialog.confirm({ title: 'Old account', message: 'Old shift details' });
  const queued = ui.dialog.prompt({ title: 'Old queued prompt', initialValue: 'Old value' });
  ui.dialog.cancelContext();
  assert.equal(ui.modal.open, false); assert.equal(ui.title.textContent, 'Accesso terminato');
  assert.equal(ui.actions.children.length, 0); assert.equal(await active, false); assert.equal(await queued, null);
  const next = ui.dialog.info({ title: 'New context' });
  assert.equal(ui.title.textContent, 'New context'); ui.actions.children[0].click(); await next;
});

test('chiusura nativa esterna conserva il risultato di annullamento e la coda', async t => {
  const ui = await setup(t);
  const first = ui.dialog.confirm({ title: 'Chiusa esternamente' });
  const second = ui.dialog.confirm({ title: 'Conferma successiva' });
  ui.modal.close();
  assert.equal(await first, false);
  assert.equal(ui.title.textContent, 'Conferma successiva');
  ui.actions.children[1].click();
  assert.equal(await second, true);
  assert.equal(ui.document.activeElement, ui.opener);
});

test('il prompt usa il dialogo esistente, associa campo e guida, e restituisce il focus dopo Invio', async t => {
  const ui = await setup(t);
  assert.equal(ui.openerInitiallyDisabled, true);
  const name = ui.dialog.prompt();
  const { label, input, help, error, cancel, submit } = ui.prompt();
  assert.equal(ui.modal.open, true);
  assert.equal(ui.title.textContent, 'Nuovo calendario');
  assert.equal(ui.document.activeElement, input);
  assert.equal(input.id, label.htmlFor);
  assert.equal(label.textContent, 'Nome del calendario');
  assert.equal(input.attributes.get('aria-describedby'), `${help.id} ${error.id}`);
  assert.equal(help.textContent, 'Massimo 60 caratteri');
  assert.equal(cancel.textContent, 'Annulla');
  assert.equal(submit.textContent, 'Crea e apri');
  assert.equal(submit.type, 'submit');

  input.value = '  Lavoro 🌙  ';
  ui.pressEnter();
  assert.equal(await name, 'Lavoro 🌙');
  assert.equal(ui.modal.open, false);
  assert.equal(ui.document.activeElement, ui.opener);
});

test('gli errori locali lasciano aperto il prompt e mantengono testo e focus', async t => {
  const ui = await setup(t);
  const name = ui.dialog.prompt();
  const { input, error, submit } = ui.prompt();
  assert.equal(error.attributes.get('role'), 'alert');
  const sixty = '🌙'.repeat(60);
  for (const [value, message] of [
    ['', 'Inserisci un nome'], ['  \t ', 'Inserisci un nome'], [`${sixty}a`, 'Usa al massimo 60 caratteri']
  ]) {
    input.value = value;
    submit.click();
    assert.equal(input.value, value);
    assert.equal(input.attributes.get('aria-invalid'), 'true');
    assert.equal(error.textContent, message);
    assert.equal(ui.modal.open, true);
    assert.equal(ui.document.activeElement, input);
  }

  input.value = `  ${sixty} `;
  input.dispatchEvent(new Event('input'));
  assert.equal(input.attributes.has('aria-invalid'), false);
  assert.equal(error.textContent, '');
  submit.click();
  assert.equal(await name, sixty);
});

test('Esc e Annulla restituiscono null e ripristinano il focus', async t => {
  const ui = await setup(t);
  for (const cancel of [ui.pressEscape, () => ui.prompt().cancel.click()]) {
    const result = ui.dialog.prompt();
    ui.prompt().input.value = 'Non confermato';
    cancel();
    assert.equal(await result, null);
    assert.equal(ui.document.activeElement, ui.opener);
  }
});

test('un errore del validatore resta nel campo e i doppi invii non avanzano la coda', async t => {
  const ui = await setup(t);
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  const submitted = [];
  const name = ui.dialog.prompt({ validate(value) { submitted.push(value); return value === 'Lavoro' ? pending : undefined; } });
  const recovery = ui.dialog.error({ title: 'Ricarica l’app' });
  const { form, input, error, submit } = ui.prompt();
  input.value = 'Lavoro';
  form.requestSubmit();
  form.requestSubmit();
  assert.deepEqual(submitted, ['Lavoro']);
  assert.equal(submit.disabled, true);
  assert.equal(input.readOnly, true);
  release('Esiste già un calendario con questo nome');
  await pending;
  assert.equal(ui.modal.open, true);
  assert.equal(input.value, 'Lavoro');
  assert.equal(input.attributes.get('aria-invalid'), 'true');
  assert.equal(error.textContent, 'Esiste già un calendario con questo nome');
  assert.equal(ui.document.activeElement, input);

  input.value = 'Personale';
  form.requestSubmit();
  assert.equal(await name, 'Personale');
  assert.equal(ui.title.textContent, 'Ricarica l’app');
  assert.equal(ui.modal.closeCount, 1);
  form.requestSubmit();
  assert.equal(ui.modal.open, true);
  ui.actions.children[0].click();
  assert.equal(await recovery, true);
  assert.deepEqual(submitted, ['Lavoro', 'Personale']);
  assert.equal(ui.document.activeElement, ui.opener);
});

test('annullare durante la validazione lascia funzionare la conferma successiva', async t => {
  const ui = await setup(t);
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  const name = ui.dialog.prompt({ validate: () => pending });
  const confirmation = ui.dialog.confirm({ title: 'Conferma successiva' });
  const { form, input } = ui.prompt();
  input.value = 'Personale';
  form.requestSubmit();
  ui.pressEscape();
  assert.equal(await name, null);
  const [cancel] = ui.actions.children;
  assert.equal(ui.title.textContent, 'Conferma successiva');
  assert.equal(ui.document.activeElement, cancel);
  release();
  await pending;
  assert.equal(ui.modal.open, true);
  cancel.click();
  assert.equal(await confirmation, false);
  assert.equal(ui.document.activeElement, ui.opener);
});

function backdropEvent(ui,type,x=0,y=0) {
  const event=new Event(type,{cancelable:true});Object.assign(event,{clientX:x,clientY:y});
  ui.modal.dispatchEvent(event);
}
for (const dismiss of ['secondary','escape','backdrop']) {
  test('post-create Material dialog: '+dismiss+' closes as Stay and restores focus',async t=>{
    const ui=await setup(t);
    const result=ui.dialog.confirm({title:'Calendario creato. Vuoi aprirlo adesso?',primaryText:'Apri nuovo calendario',
      secondaryText:'Resta nel calendario attuale',dismissOnBackdrop:true});
    assert.deepEqual(ui.actions.children.map(button=>button.textContent),['Resta nel calendario attuale','Apri nuovo calendario']);
    assert.equal(ui.document.activeElement,ui.actions.children[0]);
    if(dismiss==='secondary')ui.actions.children[0].click();
    if(dismiss==='escape')ui.pressEscape();
    if(dismiss==='backdrop'){backdropEvent(ui,'pointerdown');backdropEvent(ui,'click');}
    assert.equal(ui.modal.open,false);assert.equal(await result,false);
    assert.equal(ui.document.activeElement,ui.opener);assert.equal(ui.modal.closeCount,1);
  });
}
test('post-create backdrop requires an outside press and release for the same queued request',async t=>{
  const ui=await setup(t);
  const first=ui.dialog.confirm({dismissOnBackdrop:true});
  backdropEvent(ui,'pointerdown',200,200);backdropEvent(ui,'click');assert.equal(ui.modal.open,true,'Inside-to-outside drag is not dismissal');
  backdropEvent(ui,'pointerdown');backdropEvent(ui,'pointercancel');backdropEvent(ui,'click');assert.equal(ui.modal.open,true);
  const second=ui.dialog.confirm({title:'Second request',dismissOnBackdrop:true});
  backdropEvent(ui,'pointerdown');ui.pressEscape();assert.equal(await first,false);
  backdropEvent(ui,'click');assert.equal(ui.modal.open,true);assert.equal(ui.title.textContent,'Second request');
  backdropEvent(ui,'pointerdown');backdropEvent(ui,'click');assert.equal(await second,false);
});
test('general dialogs retain the previous backdrop contract unless explicitly opted in',async t=>{
  const ui=await setup(t),result=ui.dialog.confirm({title:'Unchanged confirmation'});
  backdropEvent(ui,'pointerdown');backdropEvent(ui,'click');assert.equal(ui.modal.open,true);
  ui.pressEscape();assert.equal(await result,false);
});
test('post-create Open resolves only after native close and forwards a single primary result',async t=>{
  const ui=await setup(t),result=ui.dialog.confirm({title:'Calendario creato. Vuoi aprirlo adesso?',
    primaryText:'Apri nuovo calendario',secondaryText:'Resta nell’elenco',dismissOnBackdrop:true});
  ui.actions.children[1].click();ui.actions.children[1].click();assert.equal(ui.modal.open,false);assert.equal(await result,true);
  assert.equal(ui.modal.closeCount,1);
});
