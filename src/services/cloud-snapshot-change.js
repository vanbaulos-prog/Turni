import { findActiveTypeCodeDuplicate, isUsableTypeRecord } from './type-utils.js';

const fail = code => ({ok:false,code,outcome:'not-sent'});
const dataOf = state => ({shiftTypes:state.shiftTypes,shifts:state.shifts});
const signature = state => JSON.stringify([state.calendarRevision,dataOf(state)]);
const used = (snapshot,id) => Object.values(snapshot.shifts).some(day=>day.some(entry=>entry.typeId===id));

/** One intent, never a client-supplied replacement for somebody else's remote snapshot. */
export function buildCloudSnapshotChange(source,intent,{allowChangedTarget=false}={}) {
  const snapshot=structuredClone(dataOf(source));
  const reject=code=>{throw Object.assign(new Error(code),{code});};
  if(intent.domain==='shift-delete') {
    const matches=Object.entries(snapshot.shifts).flatMap(([date,entries])=>entries.filter(entry=>entry.id===intent.shiftId).map(entry=>({date,entry})));
    if(matches.length!==1 || matches[0].date!==intent.date) reject('shift-unavailable');
    if(!allowChangedTarget && intent.beforeEntry && ['id','typeId','kind','startTime','endTime','endDate'].some(key=>intent.beforeEntry[key]!==matches[0].entry[key]))reject('target-changed');
    snapshot.shifts[intent.date]=snapshot.shifts[intent.date].filter(entry=>entry.id!==intent.shiftId);
    if(!snapshot.shifts[intent.date].length) delete snapshot.shifts[intent.date];
    return snapshot;
  }
  if(intent.domain!=='types') reject('invalid-intent');
  const types=snapshot.shiftTypes, matches=types.filter(type=>type.id===intent.typeId), target=matches[0];
  if(intent.kind!=='create' && (matches.length!==1 || !isUsableTypeRecord(target))) reject('type-unavailable');
  if(!allowChangedTarget && intent.beforeType && ['id','code','description','color','archived'].some(key=>intent.beforeType[key]!==target[key]))reject('target-changed');
  if(intent.kind==='create' || intent.kind==='edit' || intent.kind==='version') {
    const proposed={...intent.proposed,id:intent.kind==='edit'?target.id:intent.newId,archived:false};
    if(!isUsableTypeRecord(proposed) || proposed.color.length!==7) reject('invalid-type');
    if(intent.kind!=='create' && target.archived===true) reject('type-archived');
    if(intent.kind==='edit' && used(snapshot,target.id)) reject('type-now-used');
    if(intent.kind==='version' && !used(snapshot,target.id)) reject('type-no-longer-used');
    if(findActiveTypeCodeDuplicate(types,proposed.code,intent.kind==='create'?undefined:target.id)) reject('type-code-conflict');
    if(intent.kind!=='edit' && types.some(type=>type.id===proposed.id)) reject('type-id-conflict');
    if(intent.kind==='edit') snapshot.shiftTypes=types.map(type=>type.id===target.id?proposed:type);
    else {
      if(intent.kind==='version') target.archived=true;
      snapshot.shiftTypes.push(proposed);
    }
  } else if(intent.kind==='archive') {
    if(target.archived===true) reject('type-already-archived');
    target.archived=true;
  } else if(intent.kind==='reactivate') {
    if(target.archived!==true) reject('type-already-active');
    if(findActiveTypeCodeDuplicate(types,target.code,target.id)) reject('type-code-conflict');
    target.archived=false;
  } else if(intent.kind==='delete') {
    if(target.archived===true || used(snapshot,target.id)) reject('type-not-removable');
    snapshot.shiftTypes=types.filter(type=>type.id!==target.id);
  } else reject('invalid-intent');
  return snapshot;
}

/** Isolated custodian shared by type operations and deletion, not by the approved editors. */
export function createCloudSnapshotChange({state,boundary}) {
  let pending=null,epoch=0;
  const reviews=new WeakMap();
  const current=p=>!!p && boundary.applicationContext.isCurrent(p.context) && state.activeCalendarId===p.context.calendarId;
  const baseCurrent=p=>current(p) && signature(state)===p.base;
  const stale=()=>({ok:false,code:'stale-request',outcome:'uncertain'});
  function prepare(intent) {
    if(pending?.status==='confirmed' && pending.applied) {epoch++;pending=null;}
    if(pending && current(pending)) return fail('change-pending');
    const context=boundary.applicationContext.getContext();
    if(context?.backend!=='supabase' || !context.userId || !['owner','editor'].includes(context.role) || !context.calendarId || context.calendarId!==state.activeCalendarId) return fail('change-not-allowed');
    let snapshot;try{intent=structuredClone(intent);snapshot=buildCloudSnapshotChange(state,intent);}catch(error){return fail(error.code??'invalid-intent');}
    const prepared=boundary.cloudSave.prepareSaveAttempt(context.calendarId,snapshot,state.calendarRevision);
    if(!prepared.ok) return prepared;
    pending={context,intent,snapshot,base:signature(state),handle:prepared.attempt,status:'prepared',task:null,confirmation:null,applied:false};
    epoch++;return {ok:true,outcome:'prepared'};
  }
  function send(replay=false) {
    const p=pending,ticket=epoch;
    if(!current(p)) return Promise.resolve(stale());
    if(p.task) return p.task;
    if(replay ? p.status!=='uncertain' : p.status!=='prepared') return Promise.resolve(fail('change-not-ready'));
    if(!replay && !baseCurrent(p)) return Promise.resolve(fail('base-changed'));
    p.status='saving';
    const task=(async()=>{
      let result;
      try{result=await boundary.cloudSave[replay?'replaySaveAttempt':'saveCalendarState'](p.handle);}
      catch{result={ok:false,outcome:'uncertain',code:'response-uncertain'};}
      if(ticket!==epoch || pending!==p || !current(p)) return stale();
      if(result?.ok && result.outcome==='confirmed' && boundary.cloudSave.isCurrent(result)
        && result.operationId===p.handle.operationId && result.calendarId===p.context.calendarId && result.revision===p.handle.expectedRevision+1) {
        p.confirmation=result;
        if(!baseCurrent(p)) {p.status='confirmed-stale';return {...result,applied:false};}
        state.shifts=structuredClone(p.snapshot.shifts);state.shiftTypes=structuredClone(p.snapshot.shiftTypes);state.calendarRevision=result.revision;
        p.applied=true;p.status='confirmed';return {...result,applied:true};
      }
      p.status=!result || result.ok || result.outcome==='uncertain'?'uncertain':result.code==='calendar-revision-conflict' || result.conflict?'conflict':'rejected';
      return p.status==='uncertain' && result?.outcome!=='uncertain'?{ok:false,code:'invalid-confirmation',outcome:'uncertain'}:result;
    })().finally(()=>{if(p.task===task)p.task=null;});
    p.task=task;return task;
  }
  async function review() {
    const p=pending,ticket=epoch;
    if(!current(p) || !['conflict','confirmed-stale'].includes(p.status)) return fail('review-not-allowed');
    const before=signature(state),catalog=await boundary.persistence.listCalendars();
    if(ticket!==epoch || pending!==p || !current(p) || before!==signature(state))return stale();
    if(!['owner','editor'].includes(catalog.find(row=>row.id===p.context.calendarId)?.role))return fail('change-not-allowed');
    const snapshot=await boundary.persistence.loadCalendarState(p.context.calendarId);
    if(ticket!==epoch || pending!==p || !current(p) || before!==signature(state)) return stale();
    if(!snapshot || snapshot.calendar.id!==p.context.calendarId || snapshot.calendar.revision!==snapshot.revision
      || !Number.isSafeInteger(snapshot.revision) || snapshot.revision<Math.max(p.handle.expectedRevision+1,state.calendarRevision,p.confirmation?.revision??0)) return fail('calendar-unavailable');
    let proposed,error;
    try{proposed=buildCloudSnapshotChange(snapshot,p.intent,{allowChangedTarget:true});}catch(e){error=e.code??'invalid-intent';}
    const token=Object.freeze({});reviews.set(token,{p,ticket,before,snapshot,proposed,error});
    return {ok:true,token,baseRevision:p.handle.expectedRevision,revision:snapshot.revision,
      intent:structuredClone(p.intent),remote:structuredClone(dataOf(snapshot)),error};
  }
  function confirmReview(token) {
    const r=reviews.get(token),p=pending;
    if(!r || r.p!==p || r.ticket!==epoch || !current(p) || signature(state)!==r.before) return stale();
    reviews.delete(token);
    state.shifts=structuredClone(r.snapshot.shifts);state.shiftTypes=structuredClone(r.snapshot.shiftTypes);state.calendarRevision=r.snapshot.revision;
    if(p.confirmation) {p.status='confirmed';p.applied=true;return {ok:true,applied:true,confirmedRead:true};}
    p.base=signature(state);p.snapshot=r.proposed;
    if(r.error){p.status='blocked';return fail(r.error);}
    const prepared=boundary.cloudSave.prepareSaveAttempt(p.context.calendarId,p.snapshot,state.calendarRevision);
    if(!prepared.ok || prepared.attempt.operationId===p.handle.operationId) {p.status='blocked';return prepared.ok?fail('operation-id-reused'):prepared;}
    p.handle=prepared.attempt;p.status='prepared';return {ok:true,outcome:'prepared'};
  }
  function leave() {const mayHaveCommitted=!!pending && ['saving','uncertain','confirmed-stale'].includes(pending.status);epoch++;pending=null;return {mayHaveCommitted};}
  return Object.freeze({prepare,send:()=>send(false),replay:()=>send(true),review,confirmReview,leave,
    get:()=>current(pending)?structuredClone({intent:pending.intent,status:pending.status,operationId:pending.handle.operationId,
      revision:pending.handle.expectedRevision,applied:pending.applied}):null});
}
