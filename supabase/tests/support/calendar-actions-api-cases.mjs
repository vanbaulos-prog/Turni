import { randomUUID } from 'node:crypto';
import { createCloudReadAdapter } from '../../../src/services/cloud-read-adapter.js';
import { createCloudCalendarActions } from '../../../src/services/cloud-calendar-actions.js';

/** Ordinary JWTs prove all access. SQL only prepares scoped synthetic fixtures/faults and checks cleanup. */
export async function testCalendarActionsApi({ request, sql, users, verify, trackCalendar, adapterOptions, assertCatalog }) {
  const [owner,editor,viewer,stranger] = users;
  const create = await request('/rest/v1/rpc/create_calendar',{method:'POST',token:owner.token,
    body:{p_operation_id:randomUUID(),p_name:'Actions '+randomUUID(),p_shift_types:[{id:'D',code:'D',description:'Synthetic',color:'#123456'}]}});
  verify(create.status===200 && create.data?.ok,'Synthetic action calendar created with ordinary owner JWT');
  const id = create.data.calendarId;trackCalendar(id);
  const save = await request('/rest/v1/rpc/save_calendar_snapshot',{method:'POST',token:owner.token,
    body:{p_operation_id:randomUUID(),p_calendar_id:id,p_expected_revision:0,
      p_shift_types:[{id:'D',code:'D',description:'Synthetic',color:'#123456'}],
      p_shifts:{'2026-12-01':[{id:'synthetic-entry',typeId:'D',kind:'all-day'}]}}});
  verify(save.status===200 && save.data.revision===1,'Synthetic contents committed at revision one');
  await sql(`insert into public.calendar_members(calendar_id,user_id,role) values('${id}','${editor.id}','editor'),('${id}','${viewer.id}','viewer'); select true as scoped_members;`);
  const mutation = (kind,user,operation,revision,name) => request('/rest/v1/rpc/'+kind+'_calendar',{
    method:'POST',token:user?.token,body:{p_operation_id:operation,p_calendar_id:id,p_expected_revision:revision,...(kind==='rename'?{p_name:name}: {})}});
  for(const kind of ['rename','delete']) {
    for(const user of [editor,viewer,stranger,null]) {
      const denied = await mutation(kind,user,randomUUID(),1,'Forbidden');
      verify([401,403].includes(denied.status),`${kind} denies ${user?.role??'anonymous'} ordinary identity`);
    }
  }
  const direct = await request('/rest/v1/calendars?id=eq.'+id,{method:'DELETE',token:owner.token});
  verify([401,403].includes(direct.status),'Even owner direct deletion remains denied');
  const duplicate = await mutation('rename',owner,randomUUID(),1,'Actions duplicate '+id);
  verify(duplicate.status===200 && duplicate.data.revision===2,'Ordinary rename shares the snapshot revision');
  const nameCollision = await request('/rest/v1/rpc/create_calendar',{method:'POST',token:owner.token,
    body:{p_operation_id:randomUUID(),p_name:'Actions collision '+id,p_shift_types:[]}});
  verify(nameCollision.status===200,'Second synthetic calendar prepared for collision');trackCalendar(nameCollision.data.calendarId);
  verify((await mutation('rename',owner,randomUUID(),2,'Actions collision '+id)).status===409,'Owner duplicate-name constraint enforced');

  const reader = createCloudReadAdapter(adapterOptions);
  verify((await reader.setSession({accessToken:owner.token,userId:owner.id})).ok,'Adapter reader verifies ordinary owner JWT');
  let lose = null, hold = null, unread = false;
  const bodies = [];
  const adapter = createCloudCalendarActions({...adapterOptions,
    fetch:async(url,init)=>{
      const action = /\/(rename|delete)_calendar$/.test(url);
      if(action)bodies.push(init.body);
      const response = await fetch(url,init);
      if(action && response.ok && lose) {lose=null;await response.body?.cancel();throw new Error('Simulated response loss after real HTTP acknowledgement');}
      if(action && response.ok && hold){await hold;}
      return response;
    },
    getAccess:()=>reader.getContext()?{userId:owner.id,accessToken:owner.token}:null,
    getContext:reader.getContext,isContextCurrent:context=>reader.isCurrent({ok:true,context}),
    listCalendars:()=>unread?Promise.resolve({ok:false,code:'controlled-read-failure'}):reader.listCalendars(),loadCalendarState:reader.loadCalendarState});
  verify((await adapter.calendarActionCapabilities()).delete===true,'Applied 017 advertises deletion to authenticated client');
  const renamed = adapter.prepareCalendarAction({kind:'rename',calendarId:id,expectedRevision:2,name:'Adapter '+id,activeCalendarId:id}).attempt;
  lose=true;
  const lostRename=await adapter.sendCalendarAction(renamed);
  verify(lostRename.outcome==='uncertain','Real rename acknowledgement discarded only in test transport');
  unread=true;
  const committedUnread=await adapter.replayCalendarAction(renamed);
  verify(committedUnread.ok && !committedUnread.refresh.ok,'Confirmed real rename survives simulated read failure');
  const mutationCount=bodies.length;unread=false;
  const recovered=await adapter.readCalendarAction(renamed);
  verify(bodies.length===mutationCount,'Real confirmed action recovers only reads, not another mutation');
  verify(recovered.ok && recovered.refresh.ok && recovered.revision===3 && bodies.at(-1)===bodies.at(-2),'Adapter rename replay keeps identical payload and rereads');
  verify(recovered.data.snapshot.calendar.name==='Adapter '+id,'Catalog and snapshot agree after rename');
  verify(recovered.data.snapshot.calendar.id===id,'Renamed snapshot retains the requested fixture identity');
  await assertCatalog(recovered.data.catalog, owner.id, 'Rename recovery full catalog has exact tracked access');
  adapter.releaseCalendarAction(renamed);
  const changedPayload=await mutation('rename',owner,renamed.operationId,2,'Different');
  verify(changedPayload.status===409,'Operation ID cannot be reused with another rename payload');
  verify((await mutation('delete',owner,randomUUID(),2)).status===409,'Delete rejects old revision after successful rename');

  // Scoped receipt insertion fault: data erasure must roll back on real PostgreSQL.
  const rollbackId=randomUUID(),failureName='turni_delete_probe_'+randomUUID().replaceAll('-','');
  const removeFault=()=>sql(`drop trigger if exists ${failureName} on public.operation_receipts;
    drop function if exists turni_private.${failureName}(); select true as fault_removed;`);
  try {
    await sql(`begin; create function turni_private.${failureName}() returns trigger language plpgsql set search_path='' as $body$
      begin raise exception using errcode='P0001',message='synthetic-delete-receipt-failure'; end; $body$;
      revoke all on function turni_private.${failureName}() from public,anon,authenticated,service_role;
      create trigger ${failureName} before insert on public.operation_receipts for each row
        when(new.calendar_id='${id}'::uuid and new.operation_id='${rollbackId}'::uuid)
        execute function turni_private.${failureName}(); commit; select true as fault_ready;`);
    verify((await mutation('delete',owner,rollbackId,3)).status>=400,'Injected receipt failure rejects delete');
    const snapshot=await request('/rest/v1/rpc/read_calendar_snapshot',{method:'POST',token:owner.token,body:{calendar:id}});
    verify(snapshot.status===200 && snapshot.data.revision===3 && snapshot.data.shifts['2026-12-01'].length===1,'Rollback preserved snapshot and revision');
  } finally { await removeFault(); }
  const faultCount=await sql(`select count(*)::int as remaining from pg_proc where proname='${failureName}'`,true);
  verify(faultCount[0]?.remaining===0,'Scoped test fault function removed');

  const deletion=adapter.prepareCalendarAction({kind:'delete',calendarId:id,expectedRevision:3,activeCalendarId:id}).attempt;
  lose=true;verify((await adapter.sendCalendarAction(deletion)).outcome==='uncertain','Delete response-loss simulation preserves original attempt');
  const deleted=await adapter.replayCalendarAction(deletion);
  verify(deleted.ok && deleted.revision===4 && deleted.refresh.ok && bodies.at(-1)===bodies.at(-2),'Delete replay confirms once and reads a remaining calendar');
  verify(!deleted.data.catalog.some(row=>row.id===id),'Deleted calendar absent from refreshed catalog');
  await assertCatalog(deleted.data.catalog, owner.id, 'Delete recovery catalog preserves other authorized fixtures only');
  verify((await mutation('delete',owner,deletion.operationId,4)).status===409,'Delete ID payload mismatch denied');
  const erased=await sql(`select
    (select count(*)::int from public.shifts where calendar_id='${id}') as shifts,
    (select count(*)::int from public.shift_types where calendar_id='${id}') as types,
    (select count(*)::int from public.calendar_members where calendar_id='${id}') as members,
    (select count(*)::int from public.calendar_invitations where calendar_id='${id}') as invitations,
    (select deleted_at is not null and name='Eliminato' and revision=4 from public.calendars where id='${id}') as tombstone`,true);
  verify(erased[0]?.tombstone && ['shifts','types','members','invitations'].every(key=>erased[0][key]===0),'Real tombstone has no retained user contents');
  const hidden=await request('/rest/v1/rpc/read_calendar_snapshot',{method:'POST',token:editor.token,body:{calendar:id}});
  verify(hidden.status===200 && hidden.data===null,'Former collaborator loses all snapshot access');
  const resurrect=await request('/rest/v1/rpc/save_calendar_snapshot',{method:'POST',token:owner.token,
    body:{p_operation_id:randomUUID(),p_calendar_id:id,p_expected_revision:4,p_shift_types:[],p_shifts:{}}});
  verify(resurrect.status===403,'Snapshot writer cannot resurrect the tombstone after deletion');
  await sql(`update public.calendars set owner_id='${stranger.id}' where id='${id}'; select true as synthetic_ownership_loss;`);
  verify((await mutation('delete',owner,deletion.operationId,3)).data?.revision===4,'Previous actor replays only historical receipt after ownership loss');
  verify((await mutation('rename',owner,renamed.operationId,2,'Adapter '+id)).data?.revision===3,'Historical rename receipt survives tombstone without current contents');
  adapter.releaseCalendarAction(deletion);

  // Late result is real HTTP held in memory, not a physical network fault.
  const otherId=nameCollision.data.calendarId;
  const late=adapter.prepareCalendarAction({kind:'rename',calendarId:otherId,expectedRevision:0,name:'Late '+otherId}).attempt;
  let release;hold=new Promise(resolve=>{release=resolve;});
  // A separate wrapping adapter is unnecessary: invalidate immediately after
  // dispatch, then unblock the response. No old account data may be published.
  const pending=adapter.sendCalendarAction(late);
  await reader.setSession(null);release();
  const old=await pending;
  verify(!old.ok && !adapter.isCurrent(old),'Account context loss suppresses late response');
  adapter.invalidateCalendarActions();

  // Concurrent HTTP requests exercise both serial orders, without claiming a
  // deterministic barrier/overlap between PostgreSQL backend transactions.
  const race=await request('/rest/v1/rpc/create_calendar',{method:'POST',token:owner.token,
    body:{p_operation_id:randomUUID(),p_name:'Race '+randomUUID(),p_shift_types:[]}});
  verify(race.status===200,'Dedicated race fixture created');const raceId=race.data.calendarId;trackCalendar(raceId);
  const raced=await Promise.all([
    request('/rest/v1/rpc/save_calendar_snapshot',{method:'POST',token:owner.token,
      body:{p_operation_id:randomUUID(),p_calendar_id:raceId,p_expected_revision:0,p_shift_types:[],p_shifts:{}}}),
    request('/rest/v1/rpc/delete_calendar',{method:'POST',token:owner.token,
      body:{p_operation_id:randomUUID(),p_calendar_id:raceId,p_expected_revision:0}})
  ]);
  verify(raced.filter(result=>result.status===200).length===1 && raced.every(result=>[200,403,409].includes(result.status)),
    'Concurrent ordinary save/delete have exactly one revision-zero winner');
  const raceSnapshot=await request('/rest/v1/rpc/read_calendar_snapshot',{method:'POST',token:owner.token,body:{calendar:raceId}});
  verify(raceSnapshot.status===200 && (raced[1].status===200 ? raceSnapshot.data===null : raceSnapshot.data?.revision===1),
    'Winning delete stays unavailable, winning save stays coherent');

  const twins=await request('/rest/v1/rpc/create_calendar',{method:'POST',token:owner.token,
    body:{p_operation_id:randomUUID(),p_name:'Twins '+randomUUID(),p_shift_types:[]}});
  verify(twins.status===200,'Dedicated duplicate fixture created');const twinsId=twins.data.calendarId;trackCalendar(twinsId);
  const renameOperation=randomUUID(),deleteOperation=randomUUID();
  const renameBody={p_operation_id:renameOperation,p_calendar_id:twinsId,p_expected_revision:0,p_name:'Twin renamed '+twinsId};
  const renames=await Promise.all([1,2].map(()=>request('/rest/v1/rpc/rename_calendar',{method:'POST',token:owner.token,body:renameBody})));
  verify(renames.every(reply=>reply.status===200 && reply.data?.revision===1),'Concurrent duplicate rename returns the same committed revision');
  const deleteBody={p_operation_id:deleteOperation,p_calendar_id:twinsId,p_expected_revision:1};
  const deletions=await Promise.all([1,2].map(()=>request('/rest/v1/rpc/delete_calendar',{method:'POST',token:owner.token,body:deleteBody})));
  verify(deletions.every(reply=>reply.status===200 && reply.data?.revision===2),'Concurrent duplicate delete commits only once');
  const stored=await sql(`select
    (select count(*)::int from public.operation_receipts where actor_id='${owner.id}' and operation_id='${renameOperation}') as renames,
    (select count(*)::int from public.operation_receipts where actor_id='${owner.id}' and operation_id='${deleteOperation}') as deletions,
    (select revision=2 and deleted_at is not null from public.calendars where id='${twinsId}') as coherent`,true);
  verify(stored[0]?.coherent && stored[0].renames===1 && stored[0].deletions===1,'Parallel duplicates leave one minimal receipt each and one tombstone revision');
}
