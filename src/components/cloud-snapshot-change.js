import { createCloudSnapshotChange } from '../services/cloud-snapshot-change.js';

/** Recovery controls for a single type/deletion intent, with the existing dialog service. */
export function createCloudSnapshotChangeInterface({document,state,boundary,prefix,dialog,coordinator,
  beforeBegin=async()=>true,onConfirmed=()=>{},onRebase=()=>{},onStateChange=()=>{},fingerprint=()=>'',pageTarget=globalThis.window,reloadPage=()=>globalThis.location?.reload()}) {
  const proposal=createCloudSnapshotChange({state,boundary});
  const panel=document.getElementById(prefix+'Outcome'),status=document.getElementById(prefix+'Status');
  const controls=Object.fromEntries(['Verify','Realign','Send','Cancel','Reload'].map(key=>[key,document.getElementById(prefix+key)]));
  let busy=false,lost=false,task=null,exitTask=null,originFields='',notice='',owned=false;
  let originContext=null,lostContext=null;
  const notified=new Set();
  const reason=code=>({'shift-unavailable':'Il turno è stato eliminato o spostato e non verrà ricreato.',
    'type-unavailable':'La tipologia non è più disponibile.', 'type-now-used':'La tipologia ora è usata: occorre una nuova versione, non una modifica diretta.',
    'type-no-longer-used':'La tipologia non è più usata: rivedi la scelta della versione.',
    'type-code-conflict':'La sigla è già attiva.', 'type-archived':'La tipologia è archiviata.', 'type-not-removable':'La tipologia è usata o archiviata e non può essere rimossa.',
    'type-already-active':'La tipologia è già attiva.', 'type-already-archived':'La tipologia è già archiviata.',
    'target-changed':'I dati del turno o della tipologia sono cambiati. Rileggili prima di confermare.',
    'type-id-conflict':'Identificativo tipologia già presente.', 'save-outcome-pending':'Un altro salvataggio richiede prima la verifica dell’esito.'}[code] ?? 'La proposta non è valida o il salvataggio non è disponibile.');
  const permitted=()=>{const c=boundary.applicationContext.getContext();return c?.backend==='supabase' && !!c.userId && ['owner','editor'].includes(c.role)
    && c.calendarId===state.activeCalendarId && !!c.calendarId && state.calendarActionsPending!==true;};
  const needsExitConfirmation=()=>busy || !!proposal.get() && proposal.get().status!=='confirmed';
  function sync() {
    const previous=state.cloudSnapshotChangePending,owner=state.cloudSnapshotChangeOwner;
    const p=proposal.get();
    if(owned && !p){owned=false;lost=boundary.applicationContext.isCurrent(originContext);lostContext=originContext;}
    if(lost && !boundary.applicationContext.isCurrent(lostContext)){lost=false;lostContext=null;}
    const c=boundary.applicationContext.getContext();
    if(c?.backend==='supabase' && owned) state.cloudSnapshotChangePending=true;
    else if(state.cloudSnapshotChangeOwner===prefix) state.cloudSnapshotChangePending=false;
    if(owned)state.cloudSnapshotChangeOwner=prefix;
    const messages={prepared:prefix==='deleteCloud'?'Eliminazione preparata sulla revisione aggiornata. Usa Elimina turno proposto: nessun secondo invio è automatico.':'Proposta preparata sulla revisione aggiornata. Usa Salva proposta: nessun secondo invio è automatico.',
      saving:'Salvataggio in corso. La proposta è conservata.',uncertain:'Esito incerto: usa solo Verifica esito con lo stesso ID e payload. Nessun nuovo salvataggio.',
      conflict:'Conflitto certo. La proposta è conservata: usa Riallinea proposta per confrontare lo stato remoto.',
      blocked:'Proposta incompatibile con i dati riletti. I campi sono conservati: annulla la proposta e correggi i valori.',
      rejected:'Richiesta rifiutata. La proposta e i campi restano conservati.',
      'confirmed-stale':'Salvataggio confermato, ma la base locale è cambiata. Riallinea la lettura prima di modificare ancora.',confirmed:'Salvataggio confermato. Dati e revisione aggiornati una volta sola.'};
    panel.hidden=c?.backend!=='supabase' || (!p && !lost && !notice);
    panel.setAttribute('aria-busy',String(busy));
    status.textContent=lost?'Tentativo non più recuperabile qui. Ricarica e rileggi il calendario: una richiesta inviata potrebbe essere stata eseguita.':notice || messages[p?.status] || '';
    controls.Verify.hidden=p?.status!=='uncertain' || lost;
    controls.Realign.hidden=!['conflict','confirmed-stale'].includes(p?.status) || lost;
    controls.Send.hidden=p?.status!=='prepared' || lost;
    controls.Cancel.hidden=!['prepared','conflict','blocked','rejected'].includes(p?.status) || lost;
    controls.Reload.hidden=!lost && p?.status!=='confirmed-stale' && p?.status!=='rejected';
    Object.values(controls).forEach(button=>{button.disabled=busy || !permitted();});
    if(lost)controls.Reload.disabled=busy;
    if(previous!==state.cloudSnapshotChangePending || owner!==state.cloudSnapshotChangeOwner)onStateChange();
  }
  function finish(result) {
    const p=proposal.get();
    if(result?.applied && p?.status==='confirmed' && !notified.has(p.operationId)) {
      notified.add(p.operationId);owned=false;state.cloudSnapshotChangePending=false;state.cloudSnapshotChangeOwner=null;
      onStateChange();
      onConfirmed({intent:p.intent,preserveFields:originFields!==fingerprint(),confirmedRead:result.confirmedRead===true});
    }
  }
  async function perform(work) {
    if(busy || exitTask || !permitted())return false;
    busy=true;sync();
    try {const operation=await coordinator.run(work);return operation.started?operation.result:false;}
    catch {notice='Operazione non completata. La proposta è conservata; verifica lo stato prima di proseguire.';return false;}
    finally {
      busy=false;sync();
      const active=document.activeElement;
      if(Object.values(controls).includes(active) && (active.hidden || active.disabled) && !document.getElementById('appDialog').open
        && !panel.hidden && status.getClientRects?.().length)status.focus();
    }
  }
  function run(replay) {
    if(task)return task;
    if(!replay && state.cloudSnapshotChangePending && state.cloudSnapshotChangeOwner!==prefix)return Promise.resolve(false);
    notice='';
    const promise=perform(async()=>{
      if(!replay && originFields!==fingerprint()) {
        const intent=proposal.get()?.intent;
        const accepted=await dialog.confirm({title:'Inviare la proposta conservata?',primaryText:'Salva la proposta conservata',secondaryText:'Resta nei campi',
          message:`Il tentativo contiene ${JSON.stringify(intent?.proposed??intent?.kind??'eliminazione del turno')}. I campi hanno modifiche successive: ${fingerprint()}. Queste modifiche non fanno parte del tentativo e resteranno nei campi.`});
        if(!accepted)return false;
      }
      return proposal[replay?'replay':'send']();
    }).then(result=>{finish(result);sync();return result;})
      .finally(()=>{if(task===promise)task=null;});task=promise;return promise;
  }
  async function begin(intent) {
    if(busy || task || exitTask || lost || !permitted() || needsExitConfirmation() || (state.cloudSnapshotChangePending && state.cloudSnapshotChangeOwner!==prefix))return false;
    busy=true;
    const context=boundary.applicationContext.getContext();
    try {
      if(!await beforeBegin() || !boundary.applicationContext.isCurrent(context))return false;
      const prepared=proposal.prepare(intent);
      if(!prepared.ok){notice='Proposta non preparata. '+reason(prepared.code);if(prepared.code==='save-outcome-pending'){lost=true;lostContext=context;}sync();return false;}
      owned=true;lost=false;originContext=context;notice='';originFields=fingerprint();
    } finally {busy=false;sync();}
    return run(false);
  }
  async function realign() {
    if(busy || task || !permitted())return false;
    const context=boundary.applicationContext.getContext();
    notice='';return perform(async()=>{
      const review=await proposal.review();
      if(!review.ok){notice='Lettura non riuscita. La proposta rimane disponibile.';return false;}
      const describeType=t=>t?`${t.code} — ${t.description}, colore ${t.color}, ${t.archived?'archiviata':'attiva'}`:'non presente';
      const describeShift=e=>e?`${e.typeId}, ${e.kind==='timed'?e.startTime+'–'+e.endTime+(e.endDate?' (fine '+e.endDate+')':''):'intera giornata'}`:'non presente';
      const description=review.intent.domain==='shift-delete'
        ? `Data ${review.intent.date}. Base: ${describeShift(review.intent.beforeEntry)}. Remoto: ${describeShift(review.remote.shifts[review.intent.date]?.find(e=>e.id===review.intent.shiftId))}. Proposta: eliminare soltanto questo ID.`
        : `Base: ${describeType(review.intent.beforeType)}. Remoto: ${describeType(review.remote.shiftTypes.find(t=>t.id===review.intent.typeId))}. Proposta: ${review.intent.proposed?describeType(review.intent.proposed):({archive:'archiviare',reactivate:'riattivare',delete:'rimuovere'}[review.intent.kind]??review.intent.kind)}.`;
      const acknowledged=proposal.get()?.status==='confirmed-stale';
      const accepted=await dialog.confirm({title:'Riallinea proposta',primaryText:'Adotta la revisione letta',secondaryText:'Annulla',
        message:`Revisione base ${review.baseRevision}; revisione remota ${review.revision}. ${description} ${acknowledged?'Il salvataggio è già confermato. Verrà caricato solo lo stato attuale, senza una nuova scrittura.':review.error?reason(review.error)+' La proposta non verrà inviata.':'La proposta sarà preparata sulla nuova base, senza invio automatico.'}`});
      if(!accepted || !boundary.applicationContext.isCurrent(context))return false;
      const result=proposal.confirmReview(review.token);
      if(result.code==='stale-request')return false;
      onRebase();
      notice=result.ok?'':`Proposta conservata ma non preparabile. ${reason(result.code)} Annulla la proposta per correggere i campi.`;
      finish(result);return result;
    });
  }
  function confirmExit() {
    if(busy || task)return Promise.resolve(false);
    if(exitTask)return exitTask;
    if(!needsExitConfirmation())return Promise.resolve(true);
    const context=boundary.applicationContext.getContext();
    exitTask=dialog.confirm({title:'Lasciare la proposta cloud?',primaryText:'Continua',secondaryText:'Resta qui',
      message:['uncertain','confirmed-stale'].includes(proposal.get()?.status) || lost
        ? 'Il salvataggio potrebbe essere avvenuto. Uscire o ricaricare perde ID e proposta in memoria, non annulla la richiesta. Rileggi il calendario prima di modificare ancora.'
        : 'La proposta non salvata rimane solo in questa pagina. Vuoi scartarla e continuare?'}).then(accepted=>{
      if(!accepted || !boundary.applicationContext.isCurrent(context))return false;
      reset();return true;
    }).finally(()=>{exitTask=null;});
    return exitTask;
  }
  function reset() {
    const outcome=proposal.leave();
    if(outcome.mayHaveCommitted && boundary.applicationContext.isCurrent(originContext)){lost=true;lostContext=originContext;}
    else if(!lost || !boundary.applicationContext.isCurrent(lostContext)){lost=false;lostContext=null;}
    owned=false;notice='';
    if(state.cloudSnapshotChangeOwner===prefix){state.cloudSnapshotChangePending=false;state.cloudSnapshotChangeOwner=null;onStateChange();}sync();
  }
  controls.Verify.addEventListener('click',()=>run(true));
  controls.Send.addEventListener('click',()=>run(false));
  controls.Realign.addEventListener('click',realign);
  controls.Cancel.addEventListener('click',()=>{
    if(busy || !permitted() || ['saving','uncertain'].includes(proposal.get()?.status))return;
    reset();const target=document.getElementById(prefix==='typeCloud'?'typeCode':'editDateTitle');
    if(target?.getClientRects?.().length && !target.disabled)target.focus();
  });
  controls.Reload.addEventListener('click',async()=>{if(await confirmExit())reloadPage();});
  pageTarget?.addEventListener?.('beforeunload',event=>{if(needsExitConfirmation()){event.preventDefault();event.returnValue='';}});
  sync();
  return Object.freeze({begin,realign,verify:()=>run(true),send:()=>run(false),getProposal:proposal.get,reset,sync,
    needsExitConfirmation,confirmExit,hasUncertainOutcome:()=>proposal.get()?.status==='uncertain',
    canStart:()=>permitted() && (!state.cloudSnapshotChangePending || state.cloudSnapshotChangeOwner===prefix) && !busy && !lost && !needsExitConfirmation(),canUseControl:()=>permitted() && !panel.hidden});
}
