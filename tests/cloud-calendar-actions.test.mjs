import test from 'node:test';
import assert from 'node:assert/strict';
import { createCloudSessionProvider } from '../src/services/cloud-session-provider.js';
import { createApplicationPersistence } from '../src/services/persistence.js';
import { publishCalendarAction } from '../src/services/cloud-calendar-action-publication.js';
import { createCloudCalendarActionsInterface } from '../src/components/cloud-calendar-actions.js';
import { canInsertCloudShift } from '../src/services/calendar-permissions.js';
import { createCloudCalendarActions } from '../src/services/cloud-calendar-actions.js';
import { createCloudEditProposal } from '../src/services/cloud-edit-proposal.js';
import { createCloudInsertProposal } from '../src/services/cloud-insert-proposal.js';

const A = '00000000-0000-4000-8000-000000000001', B = '00000000-0000-4000-8000-000000000002';
const C = '10000000-0000-4000-8000-000000000001', D = '10000000-0000-4000-8000-000000000002';
const json = (data,status=200) => new Response(JSON.stringify(data),{status});
function fixture() {
  const controls = { lost: false, unread: false, conflict: false, duplicate: false, malformed: false, capability: true, pause: null, role: 'owner',catalogReads:0,data:{shifts:{},shiftTypes:[]} };
  const rows = new Map([[C,{id:C,name:'Sintetico',revision:0}],[D,{id:D,name:'Secondo',revision:0}]]);
  const receipts = new Map(), writes = [], local = []; let counter = 0;
  const provider = createCloudSessionProvider({ url:'https://cloud.example',publishableKey:'sb_publishable_test',
    createOperationId: () => '30000000-0000-4000-8000-' + String(++counter).padStart(12,'0'),
    fetch: async (url,init) => {
      const body = init.body ? JSON.parse(init.body) : {};
      if (url.includes('/token?')) { const userId = body.email?.startsWith('b@') ? B : A;
        return json({access_token:'access-'+userId,refresh_token:'refresh-'+userId,expires_at:Math.floor(Date.now()/1000)+3600,user:{id:userId}}); }
      const userId = init.headers.Authorization?.endsWith(B) ? B : A;
      if (url.endsWith('/user')) return json({id:userId,role:'authenticated',email_confirmed_at:'2026-12-01T00:00:00.000Z'});
      if (url.endsWith('/logout')) return json({});
      if (url.endsWith('/calendar_action_capabilities')) return controls.capability ? json({rename:true,delete:true}) : json({code:'PGRST202'},404);
      if (url.endsWith('/read_calendar_catalog')) {
        controls.catalogReads++;
        if (controls.unread) throw new Error('controlled read failure');
        return json([...rows.values()].map(row => ({...row,ownerId:controls.role==='owner'?A:B,ownerDisplayName:'Synthetic owner',role:controls.role})));
      }
      if (url.endsWith('/read_calendar_snapshot')) {
        const row = rows.get(body.calendar);
        return json(row ? {calendar:{...row,originId:'20000000-0000-4000-8000-000000000001',createdAt:'2026-12-01T00:00:00.000Z',updatedAt:'2026-12-01T00:00:00.000Z'},revision:row.revision,...structuredClone(controls.data)} : null);
      }
      if (url.endsWith('/rename_calendar') || url.endsWith('/delete_calendar')) {
        writes.push({url,body,headers:init.headers});
        if (controls.pause) await controls.pause;
        if (userId !== A) return json({code:'42501',message:'calendar-unavailable'},403);
        const key = userId+body.p_operation_id, old = receipts.get(key);
        if (old && old.body !== init.body) return json({code:'PT409',message:'operation-id-reused'},409);
        let receipt = old?.receipt;
        if (!receipt) {
          const row = rows.get(body.p_calendar_id);
          if (controls.conflict || row?.revision !== body.p_expected_revision) return json({code:'PT409',message:'calendar-revision-conflict'},409);
          if (controls.duplicate) return json({code:'PT409',message:'calendar-name-conflict'},409);
          if (url.endsWith('/rename_calendar')) {
            const changed = row.name !== body.p_name; row.name = body.p_name; row.revision += Number(changed);
            receipt = {ok:true,changed,revision:row.revision};
          } else { rows.delete(row.id); receipt = {ok:true,revision:row.revision+1}; }
          receipts.set(key,{receipt,body:init.body});
        }
        if (controls.lost) { controls.lost = false; throw new Error('simulated response discarded after commit'); }
        if (controls.malformed) { controls.malformed = false; return json({ok:true,revision:-1}); }
        return json(receipt);
      }
      throw new Error('Unexpected synthetic endpoint');
    } });
  const boundary = createApplicationPersistence({cloudProvider:provider,cloudActionsAdapter:provider,cloudSaveAdapter:provider,
    local:{renameCalendar:async (...args) => {local.push(args);return {ok:true};}}});
  const select = id => boundary.applicationContext.selectCalendar(boundary.applicationContext.getContext(),id,controls.role);
  return { provider,boundary,controls,rows,writes,receipts,local,select,
    async login(account='a') { await provider.signIn(account+'@example.invalid','synthetic password'); boundary.transition('supabase'); select(C); },
    prepare: (kind='rename',id=C,name='Nuovo') => boundary.cloudActions.prepareCalendarAction({kind,calendarId:id,expectedRevision:rows.get(id)?.revision ?? 0,name}) };
}
function attach(f,{confirm=async()=>true,prompt=async()=> 'Nuovo',approve=async()=>true}={}) {
  const nodes = new Map(), events = new Map(), catalog = [];
  const state = {activeCalendarId:C,activeCalendarName:'Sintetico',calendarRevision:0,shifts:{},shiftTypes:[]};
  let published = 0;
  const document = {activeElement:null,body:{},getElementById(id) {
    if (!nodes.has(id)) nodes.set(id,{hidden:false,disabled:false,isConnected:true,textContent:'',
      setAttribute(){},addEventListener(type,fn){this[type]=fn;},focus(){document.activeElement=this;}});
    return nodes.get(id);
  }};
  const ui = createCloudCalendarActionsInterface({document,boundary:f.boundary,dialog:{confirm,danger:confirm,prompt},
    canStart:()=>!!f.boundary.applicationContext.getContext(),run:async work=>({started:true,result:await work()}),approveDelete:approve,
    setPending:pending=>{state.calendarActionsPending=pending;},
    refreshCatalog:async()=>{const result=await f.boundary.persistence.listCalendars();catalog.splice(0,catalog.length,...result);},
    publish:result=>{const outcome=publishCalendarAction({result,route:f.boundary.cloudActions,applicationContext:f.boundary.applicationContext,state,catalog});if(outcome)published++;return outcome;},
    pageTarget:{addEventListener(type,fn){events.set(type,fn);}} });
  return {ui,state,catalog,node:document.getElementById,events,get published(){return published;}};
}

test('calendar actions: owner rename confirms once, rereads, preserves selection and draft, local route unchanged',async()=>{
  const f=fixture();await f.login();const before=f.boundary.applicationContext.getContext(),u=attach(f);
  const draft={day:[{id:'pending'}]},copy=structuredClone(draft);
  await u.ui.start('rename',{...f.rows.get(C),role:'owner'});
  assert.equal(u.ui.getStatus(),'success');assert.equal(u.state.activeCalendarName,'Nuovo');assert.equal(u.state.calendarRevision,1);
  assert.deepEqual(f.boundary.applicationContext.getContext(),before);assert.deepEqual(draft,copy);assert.equal(u.published,1);
  assert.equal(f.writes[0].headers.Authorization,'Bearer access-'+A);
  f.boundary.transition('local');await f.boundary.persistence.renameCalendar('local','Locale',0);assert.equal(f.local.length,1);
});
for (const kind of ['rename','delete']) {
  test(`calendar actions ${kind}: lost response requires original replay, double click deduplicated and new writes blocked`,async()=>{
    const f=fixture();await f.login();f.controls.lost=true;const u=attach(f);
    const olderSave=f.boundary.cloudSave.prepareSaveAttempt(C,{shiftTypes:[],shifts:{}},0);
    assert.equal(olderSave.ok,true);
    await u.ui.start(kind,{...f.rows.get(C),role:'owner'});
    assert.equal(u.ui.getStatus(),'uncertain');assert.equal(u.published,0);assert.equal(u.node('cloudActionsVerify').hidden,false);
    const readsBefore=f.controls.catalogReads;
    assert.equal((await f.prepare()).code,'calendar-action-pending');
    assert.equal((await f.prepare('rename',D)).code,'calendar-action-pending','Another target must not allocate a new attempt either');
    assert.equal(f.controls.catalogReads,readsBefore,'Pending context is checked before any fresh catalog/permission lookup');
    assert.equal(f.boundary.cloudSave.prepareSaveAttempt(C,{shiftTypes:[],shifts:{}},0).code,'calendar-action-pending');
    assert.equal((await f.boundary.cloudSave.saveCalendarState(olderSave.attempt)).code,'calendar-action-pending');
    assert.equal(canInsertCloudShift(u.state,f.boundary.applicationContext.getContext()),false);
    const payload=structuredClone(f.writes[0].body);
    await Promise.all([u.node('cloudActionsVerify').click(),u.node('cloudActionsVerify').click()]);
    assert.equal(f.writes.length,2);assert.deepEqual(f.writes[1].body,payload);assert.equal(u.published,1);assert.equal(u.ui.getStatus(),'success');
  });
  test(`calendar actions ${kind}: confirmed commit with failed read retries only reads`,async()=>{
    const f=fixture();await f.login();const prepared=await f.prepare(kind);f.controls.unread=true;
    const result=await f.boundary.cloudActions.sendCalendarAction(prepared.attempt);
    assert.equal(result.outcome,'confirmed');assert.equal(result.refresh.ok,false);const count=f.writes.length;
    f.controls.unread=false;const recovered=await f.boundary.cloudActions.readCalendarAction(prepared.attempt);
    assert.equal(recovered.refresh.ok,true);assert.equal(f.writes.length,count);
  });
  test(`calendar actions ${kind}: calendar/account/logout context changes reject late publication`,async()=>{
    for (const change of ['calendar','account','logout']) {
      const f=fixture();await f.login();let release;f.controls.pause=new Promise(resolve=>{release=resolve;});
      const prepared=await f.prepare(kind),task=f.boundary.cloudActions.sendCalendarAction(prepared.attempt);
      // Controlled transport announces dispatch before allowing a context switch.
      for(let i=0;i<30 && !f.writes.length;i++) await new Promise(resolve=>setImmediate(resolve));
      assert.equal(f.writes.length,1,'Controlled request must reach dispatch');
      if(change==='calendar')f.select(D);else if(change==='account')await f.login('b');else await f.provider.signOut();
      release();const result=await task;
      assert.equal(result.ok,false);assert.equal(f.boundary.cloudActions.isCurrent(result),false);
    }
  });
}
test('calendar actions: owner-only target, runtime deletion gate, legacy cloud writes stay denied',async()=>{
  const f=fixture();await f.login();
  for(const role of ['editor','viewer']){f.controls.role=role;assert.equal((await f.prepare()).code,'calendar-action-not-allowed');}
  f.controls.role='owner';f.controls.capability=false;
  assert.equal((await f.prepare('delete')).code,'calendar-action-unavailable');assert.equal((await f.prepare('rename')).ok,true);
  assert.equal((await f.boundary.persistence.deleteCalendar(C,0)).error.code,'read-only');assert.equal(f.writes.length,0);
});
test('calendar actions: malformed acknowledgement cannot advance UI or revision before verified replay',async()=>{
  const f=fixture();await f.login();f.controls.malformed=true;const u=attach(f);
  await u.ui.start('rename',{...f.rows.get(C),role:'owner'});
  assert.equal(u.ui.getStatus(),'uncertain');assert.equal(u.state.calendarRevision,0);assert.equal(u.published,0);
  await u.node('cloudActionsVerify').click();assert.equal(u.published,1);assert.equal(u.state.calendarRevision,1);
});
test('calendar actions: revision and duplicate errors are certain and preserve UI proposal',async()=>{
  for(const [control,status] of [['conflict','conflict'],['duplicate','duplicate']]){
    const f=fixture();await f.login();f.controls[control]=true;const u=attach(f);
    await u.ui.start('rename',{...f.rows.get(C),role:'owner'});
    assert.equal(u.ui.getStatus(),status);assert.equal(u.state.activeCalendarName,'Sintetico');assert.equal(u.published,0);
    assert.equal(u.node('cloudActionsVerify').hidden,true);assert.equal(u.node('cloudActionsReload').hidden,false);
  }
});
test('calendar actions: active deletion selects coherent alternative; last deletion publishes empty state',async()=>{
  for(const last of [false,true]){
    const f=fixture();await f.login();if(last)f.rows.delete(D);const u=attach(f);
    await u.ui.start('delete',{...f.rows.get(C),role:'owner'});
    assert.equal(u.ui.getStatus(),'success');assert.equal(u.state.activeCalendarId,last?null:D);
    assert.equal(f.boundary.applicationContext.getContext().calendarId,last?null:D);
    assert.equal(u.catalog.length,last?0:1);assert.deepEqual(u.state.shifts,{});
  }
});
test('calendar actions: deletion/dirty-draft cancellation and rename Esc send nothing',async()=>{
  for(const options of [{confirm:async()=>false},{approve:async()=>false}]){
    const f=fixture();await f.login();const u=attach(f,options);await u.ui.start('delete',{...f.rows.get(C),role:'owner'});
    assert.equal(f.writes.length,0);assert.equal(u.state.activeCalendarId,C);
  }
  const f=fixture();await f.login();const u=attach(f,{prompt:async()=>null});await u.ui.start('rename',{...f.rows.get(C),role:'owner'});assert.equal(f.writes.length,0);
});
test('calendar actions: uncertain exit warns and does not promise cancellation; beforeunload remains guarded',async()=>{
  const f=fixture();await f.login();f.controls.lost=true;const messages=[];
  const u=attach(f,{confirm:async value=>{messages.push(value.message);return false;}});
  await u.ui.start('rename',{...f.rows.get(C),role:'owner'});
  assert.equal(await u.ui.confirmExit(),false);assert.match(messages.at(-1),/non annulla/);
  let prevented=false;u.events.get('beforeunload')({preventDefault(){prevented=true;}});assert.equal(prevented,true);
});
test('calendar actions: stale or historical receipt cannot install data; rename does not advance over unseen remote shifts',async()=>{
  const f=fixture();await f.login();const prepared=await f.prepare(),result=await f.boundary.cloudActions.sendCalendarAction(prepared.attempt);
  const state={activeCalendarId:C,calendarRevision:0,shifts:{pending:[{id:'draft'}]},shiftTypes:[]},catalog=[];
  publishCalendarAction({result,route:f.boundary.cloudActions,applicationContext:f.boundary.applicationContext,state,catalog});
  assert.equal(state.calendarRevision,0);assert.equal(state.shifts.pending[0].id,'draft');
  f.select(D);assert.equal(publishCalendarAction({result,route:f.boundary.cloudActions,applicationContext:f.boundary.applicationContext,state,catalog}),false);
});

test('calendar actions: deleting a non-active calendar preserves the active selection and drafts',async()=>{
  const f=fixture();await f.login();const u=attach(f),before=f.boundary.applicationContext.getContext();
  u.state.shifts={'2026-12-01':[{id:'pending-draft'}]};const original=structuredClone(u.state.shifts);
  await u.ui.start('delete',{...f.rows.get(D),role:'owner'});
  assert.equal(u.state.activeCalendarId,C);assert.deepEqual(f.boundary.applicationContext.getContext(),before);
  assert.deepEqual(u.state.shifts,original);assert.equal(u.state.calendarRevision,0);
});

test('calendar actions: no selected calendar stays in the catalog after deleting another',async()=>{
  const f=fixture();await f.login();f.boundary.applicationContext.clearSelection(f.boundary.applicationContext.getContext());
  const prepared=await f.prepare('delete',D),result=await f.boundary.cloudActions.sendCalendarAction(prepared.attempt);
  const state={activeCalendarId:null,activeCalendarName:'',calendarRevision:null,shifts:{},shiftTypes:[]},catalog=[];
  const published=publishCalendarAction({result,route:f.boundary.cloudActions,applicationContext:f.boundary.applicationContext,state,catalog});
  assert.equal(published.switchSelection,false);assert.equal(state.activeCalendarId,null);assert.equal(catalog.length,1);
});

test('calendar actions: cancellation after confirmed deletion keeps read recovery instead of resending',async()=>{
  const f=fixture();await f.login();let decisions=0;
  const u=attach(f,{approve:async()=>++decisions!==2});
  await u.ui.start('delete',{...f.rows.get(C),role:'owner'});
  assert.equal(u.ui.getStatus(),'unread');assert.equal(u.published,0);assert.equal(u.state.activeCalendarId,C);
  assert.equal(u.node('cloudActionsRead').hidden,false);const count=f.writes.length;
  await u.node('cloudActionsRead').click();
  assert.equal(u.ui.getStatus(),'success');assert.equal(f.writes.length,count);assert.equal(u.state.activeCalendarId,D);
});

test('calendar actions: click while prompt is open cannot allocate a second operation',async()=>{
  const f=fixture();await f.login();let release;const value=new Promise(resolve=>{release=resolve;});
  const u=attach(f,{prompt:()=>value}),row={...f.rows.get(C),role:'owner'};
  const first=u.ui.start('rename',row);assert.equal(await u.ui.start('rename',row),false);
  release('Una sola');await first;assert.equal(f.writes.length,1);assert.equal(u.published,1);
});

test('calendar actions: immutable rename payload and same-name receipt keep the revision',async()=>{
  const f=fixture();await f.login();const input={kind:'rename',calendarId:C,expectedRevision:0,name:' Sintetico '};
  const prepared=await f.boundary.cloudActions.prepareCalendarAction(input);input.name='Late mutation';input.expectedRevision=99;
  const result=await f.boundary.cloudActions.sendCalendarAction(prepared.attempt);
  assert.equal(result.receipt.changed,false);assert.equal(result.revision,0);assert.equal(f.writes[0].body.p_name,'Sintetico');
  const replay=await f.boundary.cloudActions.replayCalendarAction(prepared.attempt);
  assert.equal(replay.revision,0);assert.equal(f.writes.length,1,'Confirmed attempt performs reads only');
});

test('calendar actions: deadline and a late successful response never confirm until explicit replay',async()=>{
  const context={userId:A,generation:1},bodies=[];let release;
  const row={id:C,name:'Dopo',revision:1,role:'owner'};
  const adapter=createCloudCalendarActions({url:'https://cloud.example',publishableKey:'sb_publishable_test',timeoutMs:1,
    getAccess:()=>({userId:A,accessToken:'synthetic'}),getContext:()=>context,isContextCurrent:value=>value===context,
    createOperationId:()=> '30000000-0000-4000-8000-000000000999',
    listCalendars:async()=>({ok:true,data:[row]}),loadCalendarState:async()=>({ok:true,data:{calendar:row,revision:1,shifts:{},shiftTypes:[]}}),
    fetch:async(_url,init)=>{bodies.push(init.body);return bodies.length===1 ? new Promise(resolve=>{release=resolve;}) : json({ok:true,changed:true,revision:1});}});
  const attempt=adapter.prepareCalendarAction({kind:'rename',calendarId:C,expectedRevision:0,name:'Dopo'}).attempt;
  const timedOut=await adapter.sendCalendarAction(attempt);assert.equal(timedOut.outcome,'uncertain');
  release(json({ok:true,changed:true,revision:1}));
  assert.equal(adapter.isCurrent(timedOut),false);
  const replay=await adapter.replayCalendarAction(attempt);assert.equal(replay.refresh.ok,true);assert.equal(bodies[0],bodies[1]);
});

test('calendar rename preserves a real prepared editor custodian base rather than invalidating its draft',async()=>{
  const f=fixture();await f.login();
  const entry={id:'existing',kind:'all-day',typeId:'D'};
  f.controls.data={shifts:{'2026-12-01':[entry]},shiftTypes:[{id:'D',code:'D',description:'Synthetic',color:'#123456',archived:false}]};
  const state={activeCalendarId:C,activeCalendarName:'Sintetico',calendarRevision:0,...structuredClone(f.controls.data)};
  const custodian=createCloudEditProposal({state,boundary:f.boundary});
  const prepared=custodian.prepare({date:'2026-12-01',shiftId:'existing',entry});assert.equal(prepared.ok,true);
  const before=custodian.getProposal(),operation=await f.prepare('rename');
  const result=await f.boundary.cloudActions.sendCalendarAction(operation.attempt);
  publishCalendarAction({result,route:f.boundary.cloudActions,applicationContext:f.boundary.applicationContext,state,catalog:[],preserveBase:true});
  assert.equal(state.calendarRevision,0,'Old revision must remain usable by the explicit conflict realignment path');
  assert.equal(state.activeCalendarName,'Nuovo');assert.deepEqual(custodian.getProposal(),before);
});

test('calendar rename preserves the insertion custodian and its multi-day draft on the original base',async()=>{
  const f=fixture();await f.login();
  f.controls.data={shifts:{},shiftTypes:[{id:'D',code:'D',description:'Synthetic',color:'#123456',archived:false}]};
  const state={activeCalendarId:C,activeCalendarName:'Sintetico',calendarRevision:0,...structuredClone(f.controls.data)};
  const custodian=createCloudInsertProposal({state,boundary:f.boundary});
  const draft={'2026-12-01':[{id:'one',kind:'all-day',typeId:'D'}],'2026-12-02':[{id:'two',kind:'timed',typeId:'D',startTime:'22:00',endTime:'06:00',endDate:'2026-12-03'}]};
  assert.equal(custodian.prepare({draft}).ok,true);const before=custodian.getProposal(),operation=await f.prepare('rename');
  const result=await f.boundary.cloudActions.sendCalendarAction(operation.attempt);
  publishCalendarAction({result,route:f.boundary.cloudActions,applicationContext:f.boundary.applicationContext,state,catalog:[],preserveBase:true});
  assert.equal(state.calendarRevision,0);assert.deepEqual(custodian.getProposal(),before);assert.deepEqual(custodian.getProposal().draft,draft);
});
