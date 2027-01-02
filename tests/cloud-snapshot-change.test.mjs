import test from 'node:test';
import assert from 'node:assert/strict';
import {buildCloudSnapshotChange,createCloudSnapshotChange} from '../src/services/cloud-snapshot-change.js';
import {createCloudSnapshotChangeInterface} from '../src/components/cloud-snapshot-change.js';
const type=(id,code=id,archived=false)=>({id,code,description:code,color:'#123456',archived});
const original=()=>({activeCalendarId:'calendar',calendarRevision:4,shiftTypes:[type('N'),type('U'),type('A','A',true)],
  shifts:{'2026-12-01':[{id:'night',typeId:'N',kind:'timed',startTime:'22:00',endTime:'06:00',endDate:'2026-12-02'}]}});
function fixture(){
  const state=original(),calls=[],receipts=new Map();let generation=0,role='owner',current=true,count=0,respond=null;
  let remote=structuredClone(state);
  const context=()=>current?{backend:'supabase',userId:'synthetic',calendarId:'calendar',generation,role}:null;
  const isCurrent=c=>!!c && !!context() && c.generation===generation;
  const boundary={applicationContext:{getContext:context,isCurrent},cloudSave:{
    prepareSaveAttempt(id,snapshot,rev){const attempt=Object.freeze({calendarId:id,expectedRevision:rev,operationId:String(++count)});
      calls.push({kind:'prepare',attempt,snapshot:structuredClone(snapshot)});return {ok:true,attempt};},
    isCurrent:r=>r?.ok && isCurrent(r.context),
    saveCalendarState:a=>send(a),replaySaveAttempt:a=>send(a)
  },persistence:{listCalendars:async()=>[{id:'calendar',role}],loadCalendarState:async()=>({calendar:{id:'calendar',revision:remote.calendarRevision},revision:remote.calendarRevision,shifts:structuredClone(remote.shifts),shiftTypes:structuredClone(remote.shiftTypes)})}};
  async function send(a){calls.push({kind:'send',attempt:a});if(respond)return respond(a);
    if(!receipts.has(a.operationId))receipts.set(a.operationId,{ok:true,outcome:'confirmed',context:context(),operationId:a.operationId,calendarId:a.calendarId,revision:a.expectedRevision+1});
    return receipts.get(a.operationId);}
  const proposal=createCloudSnapshotChange({state,boundary});
  return {state,boundary,proposal,calls,setResponse:r=>{respond=r;},setRemote:r=>{remote=r;},setRole:r=>{role=r;},change:()=>{generation++;},logout:()=>{current=false;}};
}
test('type intents preserve historical fields and references without mutating input',()=>{
  const source=original(),copy=structuredClone(source);
  const next=buildCloudSnapshotChange(source,{domain:'types',kind:'version',typeId:'N',newId:'N2',proposed:{code:'N',description:'Nuova',color:'#abcdef'}});
  assert.deepEqual(source,copy);assert.deepEqual(next.shifts,source.shifts);
  assert.deepEqual(next.shiftTypes.find(t=>t.id==='N'),{...source.shiftTypes[0],archived:true});assert.equal(next.shiftTypes.at(-1).id,'N2');
  assert.throws(()=>buildCloudSnapshotChange(source,{domain:'types',kind:'edit',typeId:'N',proposed:{code:'N',description:'Bad',color:'#abcdef'}}),/type-now-used/);
  assert.throws(()=>buildCloudSnapshotChange(source,{domain:'types',kind:'delete',typeId:'N'}),/type-not-removable/);
  assert.throws(()=>buildCloudSnapshotChange(source,{domain:'types',kind:'delete',typeId:'A'}),/type-not-removable/);
});
test('unused edit/delete, archive/reactivate and active-code collisions follow local rules',()=>{
  const source=original();
  assert.equal(buildCloudSnapshotChange(source,{domain:'types',kind:'delete',typeId:'U'}).shiftTypes.length,2);
  assert.equal(buildCloudSnapshotChange(source,{domain:'types',kind:'edit',typeId:'U',proposed:{code:'X',description:'Free',color:'#abcdef'}}).shiftTypes[1].id,'U');
  assert.equal(buildCloudSnapshotChange(source,{domain:'types',kind:'archive',typeId:'N'}).shiftTypes[0].archived,true);
  assert.equal(buildCloudSnapshotChange(source,{domain:'types',kind:'reactivate',typeId:'A'}).shiftTypes[2].archived,false);
  assert.throws(()=>buildCloudSnapshotChange(source,{domain:'types',kind:'create',newId:'X',proposed:{code:'n',description:'Duplicate',color:'#abcdef'}}),/type-code-conflict/);
});
test('shift deletion uses stable identity, drops only empty day and keeps types/night neighbours',()=>{
  const source=original();source.shifts['2026-12-02']=[{id:'later',kind:'all-day',typeId:'U'}];
  const next=buildCloudSnapshotChange(source,{domain:'shift-delete',date:'2026-12-01',shiftId:'night'});
  assert.equal(next.shifts['2026-12-01'],undefined);assert.equal(next.shifts['2026-12-02'][0].id,'later');assert.deepEqual(next.shiftTypes,source.shiftTypes);
  assert.throws(()=>buildCloudSnapshotChange(source,{domain:'shift-delete',date:'2026-12-02',shiftId:'night'}),/shift-unavailable/);
});
for(const intent of [{domain:'types',kind:'archive',typeId:'N'},{domain:'shift-delete',date:'2026-12-01',shiftId:'night'}]){
  test(intent.domain+': uncertain retry reuses immutable payload/ID and publishes only once',async()=>{
    const f=fixture(),before=structuredClone(f.state);assert.equal(f.proposal.prepare(intent).ok,true);
    intent.extra='caller mutation';f.setResponse(async()=>({ok:false,outcome:'uncertain'}));await f.proposal.send();
    assert.deepEqual(f.state,before);assert.equal(f.proposal.prepare(intent).code,'change-pending');
    f.setResponse(null);const first=await f.proposal.replay();assert.equal(first.applied,true);assert.equal(f.state.calendarRevision,5);
    assert.equal((await f.proposal.replay()).ok,false);assert.equal(f.calls.filter(c=>c.kind==='send').length,2);
    assert.equal(f.calls.filter(c=>c.kind==='send')[0].attempt,f.calls.filter(c=>c.kind==='send')[1].attempt);
  });
  test(intent.domain+': explicit conflict rebase preserves unrelated remote content and creates a new unsent ID',async()=>{
    const f=fixture();f.proposal.prepare(intent);const old=f.proposal.get().operationId;
    f.setResponse(async()=>({ok:false,outcome:'rejected',conflict:true}));await f.proposal.send();
    const remote=original();remote.calendarRevision=9;remote.shifts['2026-12-05']=[{id:'remote',kind:'all-day',typeId:'U'}];f.setRemote(remote);
    const before=structuredClone(f.state),review=await f.proposal.review();assert.equal(review.ok,true);assert.deepEqual(f.state,before,'reading/cancel does not adopt');
    const sends=f.calls.filter(c=>c.kind==='send').length;assert.equal(f.proposal.confirmReview(review.token).ok,true);
    assert.notEqual(f.proposal.get().operationId,old);assert.equal(f.proposal.get().status,'prepared');assert.equal(f.calls.filter(c=>c.kind==='send').length,sends);
    f.setResponse(null);await f.proposal.send();assert.equal(f.state.shifts['2026-12-05'][0].id,'remote');assert.equal(f.state.calendarRevision,10);
  });
}
test('removed/used/archived target after conflict cannot silently recreate or destructively change history',async()=>{
  for(const domain of ['shift-delete','types']){
    const f=fixture(),intent=domain==='types'?{domain,kind:'edit',typeId:'U',proposed:{code:'U',description:'Edited',color:'#abcdef'}}:{domain,date:'2026-12-01',shiftId:'night'};
    f.proposal.prepare(intent);f.setResponse(async()=>({ok:false,outcome:'rejected',conflict:true}));await f.proposal.send();
    const remote=original();remote.calendarRevision=6;
    if(domain==='types')remote.shifts['2026-12-03']=[{id:'new-use',kind:'all-day',typeId:'U'}];else remote.shifts={};
    f.setRemote(remote);const review=await f.proposal.review();assert.ok(review.error);assert.equal(f.proposal.confirmReview(review.token).ok,false);
    assert.equal(f.proposal.get().status,'blocked');assert.equal(f.calls.filter(c=>c.kind==='send').length,1);
  }
});
test('roles, response after context changes, concurrent base and revision guards reject publication',async()=>{
  for(const role of ['viewer',null]){const f=fixture();f.setRole(role);assert.equal(f.proposal.prepare({domain:'types',kind:'archive',typeId:'N'}).ok,false);}
  for(const change of ['change','logout']){
    const f=fixture();f.proposal.prepare({domain:'types',kind:'archive',typeId:'N'});let release;
    f.setResponse(()=>new Promise(resolve=>{release=resolve;}));const pending=f.proposal.send();f[change]();release({ok:true});
    assert.equal((await pending).ok,false);assert.equal(f.state.calendarRevision,4);assert.equal(f.proposal.get(),null);
  }
  const f=fixture();f.proposal.prepare({domain:'types',kind:'archive',typeId:'N'});f.state.calendarRevision=8;
  assert.equal((await f.proposal.send()).code,'base-changed');assert.equal(f.calls.filter(c=>c.kind==='send').length,0);
});
test('confirmed receipt with locally changed base requires explicit fresh read, never another write',async()=>{
  const f=fixture();f.proposal.prepare({domain:'types',kind:'archive',typeId:'N'});
  f.setResponse(async a=>{f.state.shifts.extra=[];return {ok:true,outcome:'confirmed',context:f.boundary.applicationContext.getContext(),operationId:a.operationId,calendarId:a.calendarId,revision:5};});
  assert.equal((await f.proposal.send()).applied,false);assert.equal(f.proposal.get().status,'confirmed-stale');
  const remote=original();remote.calendarRevision=6;f.setRemote(remote);const review=await f.proposal.review();
  assert.equal(f.proposal.confirmReview(review.token).confirmedRead,true);assert.equal(f.state.calendarRevision,6);assert.equal(f.calls.filter(c=>c.kind==='send').length,1);
});
function attach(f,{confirm=async()=>true}={}){
  const nodes=new Map(),events=new Map(),document={activeElement:null,getElementById(id){if(!nodes.has(id))nodes.set(id,{hidden:false,isConnected:true,setAttribute(){},addEventListener(type,fn){this[type]=fn;},getClientRects:()=>[{}],focus(){document.activeElement=this;}});return nodes.get(id);}};
  let fields='initial',applied=0;
  const ui=createCloudSnapshotChangeInterface({document,state:f.state,boundary:f.boundary,prefix:'typeCloud',dialog:{confirm},
    coordinator:{run:async work=>({started:true,result:await work()})},fingerprint:()=>fields,onConfirmed:()=>{applied++;},pageTarget:{addEventListener:(type,fn)=>events.set(type,fn)}});
  return {ui,node:document.getElementById,events,fields:value=>{fields=value;},applied:()=>applied};
}
test('recovery UI hides cancel/send for uncertainty, protects reload and deduplicates replay',async()=>{
  const f=fixture(),u=attach(f,{confirm:async()=>false});f.setResponse(async()=>({ok:false,outcome:'uncertain'}));
  await u.ui.begin({domain:'types',kind:'archive',typeId:'N'});
  assert.equal(u.node('typeCloudVerify').hidden,false);assert.equal(u.node('typeCloudSend').hidden,true);assert.equal(u.node('typeCloudCancel').hidden,true);
  assert.equal(await u.ui.confirmExit(),false);let warned=false;u.events.get('beforeunload')({preventDefault(){warned=true;}});assert.equal(warned,true);
  f.setResponse(null);await Promise.all([u.ui.verify(),u.ui.verify()]);assert.equal(u.applied(),1);assert.equal(f.calls.filter(c=>c.kind==='send').length,2);
});

test('accepted uncertain exit loses only the handle and keeps same-context reload recovery across resets',async()=>{
  const f=fixture(),u=attach(f);f.setResponse(async()=>({ok:false,outcome:'uncertain'}));
  await u.ui.begin({domain:'types',kind:'archive',typeId:'N'});
  assert.equal(await u.ui.confirmExit(),true);u.ui.reset();u.ui.sync();
  assert.equal(u.ui.getProposal(),null);assert.equal(u.node('typeCloudReload').hidden,false);
  assert.equal(u.ui.canStart(),false);assert.equal(u.ui.needsExitConfirmation(),false);
  assert.equal(await u.ui.begin({domain:'types',kind:'archive',typeId:'U'}),false);
  assert.equal(f.calls.filter(c=>c.kind==='send').length,1);
  f.change();u.ui.reset();assert.equal(u.node('typeCloudReload').hidden,true);
});

test('review after role revocation or context change cannot adopt a snapshot or prepare a new write',async()=>{
  const f=fixture();f.proposal.prepare({domain:'types',kind:'archive',typeId:'N'});
  f.setResponse(async()=>({ok:false,outcome:'rejected',conflict:true}));await f.proposal.send();
  f.setRole('viewer');assert.equal((await f.proposal.review()).code,'change-not-allowed');
  f.setRole('owner');const remote=original();remote.calendarRevision=7;f.setRemote(remote);
  const review=await f.proposal.review(),before=structuredClone(f.state);f.change();
  assert.equal(f.proposal.confirmReview(review.token).code,'stale-request');assert.deepEqual(f.state,before);
  assert.equal(f.calls.filter(c=>c.kind==='prepare').length,1);
});
