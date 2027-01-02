import { randomUUID } from 'node:crypto';

/** Ordinary JWT verification of the existing snapshot RPC; no schema changes. */
export async function testTypeDeleteApi({request,sql,users,verify,trackCalendar}) {
  const [owner,editor,viewer,stranger]=users;
  const types=[{id:'T',code:'T',description:'Original',color:'#123456',archived:false},{id:'U',code:'U',description:'Unused',color:'#abcdef',archived:false}];
  const created=await request('/rest/v1/rpc/create_calendar',{method:'POST',token:owner.token,
    body:{p_operation_id:randomUUID(),p_name:'Types '+randomUUID(),p_shift_types:types}});
  verify(created.status===200,'Synthetic type-flow calendar created');const id=created.data.calendarId;
  verify(typeof id==='string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id),'Synthetic calendar identity validated before fixture SQL');trackCalendar(id);
  await sql(`insert into public.calendar_members(calendar_id,user_id,role) values('${id}','${editor.id}','editor'),('${id}','${viewer.id}','viewer'); select true as members_ready;`);
  const read=async user=>{const r=await request('/rest/v1/rpc/read_calendar_snapshot',{method:'POST',token:user.token,body:{calendar:id}});verify(r.status===200 && r.data?.calendar.id===id,'Ordinary JWT reads coherent flow snapshot');return r.data;};
  const save=(user,op,rev,t,s)=>request('/rest/v1/rpc/save_calendar_snapshot',{method:'POST',token:user?.token,
    body:{p_operation_id:op,p_calendar_id:id,p_expected_revision:rev,p_shift_types:t,p_shifts:s}});
  const shifts={'2026-12-01':[{id:'night',typeId:'T',kind:'timed',startTime:'22:00',endTime:'06:00',endDate:'2026-12-02'}]};
  verify((await save(owner,randomUUID(),0,types,shifts)).data?.revision===1,'Owner seeds a synthetic night shift');
  const version=[{...types[0],archived:true},types[1],{id:'T-v2',code:'T',description:'New version',color:'#aabbcc',archived:false}];
  verify((await save(editor,randomUUID(),1,version,shifts)).data?.revision===2,'Editor archives used record and creates new version');
  let snapshot=await read(editor);
  verify(snapshot.shifts['2026-12-01'][0].typeId==='T' && snapshot.shiftTypes.find(t=>t.id==='T').description==='Original','Historical shift keeps original version');
  const damaged=structuredClone(version);damaged[0].description='Forbidden historical rewrite';
  verify((await save(editor,randomUUID(),2,damaged,shifts)).status===400,'Used archived content cannot be rewritten');
  const noHistory=version.filter(t=>t.id!=='T');
  verify((await save(editor,randomUUID(),2,noHistory,{})).status===400,'Cannot remove historical type even when deleting its last shift in same attempt');
  verify((await read(owner)).revision===2,'Rejected destructive writes roll back revision');
  const changed=structuredClone(version);changed[2].code='V';changed[2].description='Unused editable version';
  verify((await save(editor,randomUUID(),2,changed,shifts)).data?.revision===3,'Unused active type edits in place');
  changed[0].archived=false;
  verify((await save(editor,randomUUID(),3,changed,shifts)).data?.revision===4,'Historical version reactivates by flag after code is freed');
  changed[0].archived=true;
  verify((await save(editor,randomUUID(),4,changed,shifts)).data?.revision===5,'Editor archives without changing references');
  const pruned=changed.filter(t=>t.id!=='U');
  const op=randomUUID(),first=await save(editor,op,5,pruned,{});
  verify(first.status===200 && first.data.revision===6,'Unused type and selected shift may be removed atomically');
  // The actual HTTP reply above is discarded by this test consumer, then replayed.
  const replay=await save(editor,op,5,pruned,{});
  verify(replay.status===200 && replay.data.revision===6,'Simulated lost-response replay does not repeat the write');
  verify((await save(editor,op,5,changed,{})).status===409,'Changed payload cannot reuse operation ID');
  snapshot=await read(owner);verify(snapshot.revision===6 && Object.keys(snapshot.shifts).length===0
    && snapshot.shiftTypes.some(t=>t.id==='T' && t.description==='Original'),'Deletion preserves type history in its committed snapshot');
  for(const user of [viewer,stranger,null])verify([401,403].includes((await save(user,randomUUID(),6,pruned,{})).status),'Viewer/stranger/anonymous cannot mutate snapshots');
  verify((await save(owner,randomUUID(),5,pruned,{})).status===409,'Stale revision cannot overwrite concurrent type changes');
  const direct=await request('/rest/v1/shift_types?calendar_id=eq.'+id,{method:'PATCH',token:editor.token,body:{description:'Forbidden bypass'}});
  verify([401,403].includes(direct.status),'Direct writes remain denied to editor');
  await sql(`delete from public.calendar_members where calendar_id='${id}' and user_id='${editor.id}'; select true as editor_revoked;`);
  verify((await save(editor,randomUUID(),6,pruned,{})).status===403,'Revoked editor cannot create a new operation');
  verify((await save(editor,op,5,pruned,{})).data?.revision===6,'Revocation still allows only own minimal historical receipt');
}
