const assert=require('node:assert/strict');
if(!globalThis.crypto)globalThis.crypto=require('node:crypto').webcrypto;
const C=require('./docs/calendar-adapter.js');
(async()=>{
  assert.equal(C.warsawInstant('2026-01-01T00:00:00'),'2025-12-31T23:00:00.000Z');
  assert.equal(C.warsawInstant('2026-07-01T00:00:00'),'2026-06-30T22:00:00.000Z');
  assert.throws(()=>C.warsawInstant('2026-03-29T02:30:00'));
  const mock=[
    {id:'a',summary:'SCBD Studio',accessRole:'owner'},
    {id:'b',summary:'SCBD Sesje zewnętrzne',accessRole:'owner'},
    {id:'c',summary:'Inspiracja/SCBD Studio',accessRole:'owner'},
    {id:'read',summary:'inspiracja22-demo',accessRole:'reader'},
    {id:'other',summary:'Inny',accessRole:'owner'}
  ];
  assert.equal(C.resolveCalendars(mock).scbd.id,'a');
  assert.equal(C.resolveCalendars([...mock,{id:'dup',summary:'SCBD Studio',accessRole:'owner'}]).scbd,undefined);
  const calls=[];let refuse=false;
  const adapter=await C.create({request:async(path,opts={})=>{
    calls.push({path,opts});
    if(path.startsWith('/users/me/calendarList'))return {items:mock};
    if(opts.method==='POST')return {id:'event'};
    if(opts.method==='DELETE')return {};
    if(opts.method==='PATCH')return {id:'event'};
    if(path.includes('/events/event'))return {id:'event',description:'Dodano automatycznie z appki Rozliczenia.',etag:'"demo"'};
    if(path.includes('/events?'))return {items:[]};
    throw Error('unexpected request');
  },guard:async()=>{if(refuse)throw Error('Drive no commit');}});
  assert.equal(calls.length,1); // discovery only: no mutation
  const p={calendarId:'a',itemId:'demo-item',eventId:'event',startTime:'2026-12-24T10:00:00',endTime:'2026-12-24T11:00:00',summary:'Test',description:'Dodano automatycznie z appki Rozliczenia.'};
  for(const id of ['other','read',null])await assert.rejects(adapter.callTool('Google Calendar','create_event',{...p,calendarId:id}));
  assert.equal(calls.length,1);
  refuse=true;await assert.rejects(adapter.callTool('Google Calendar','create_event',p));assert.equal(calls.length,1);refuse=false;
  await adapter.callTool('Google Calendar','list_events',{...p,calendarId:'read'});
  assert.match(calls.at(-1).path,/timeMin=2026-12-24T09%3A00%3A00.000Z/);
  const created=await adapter.callTool('Google Calendar','create_event',p);assert.equal(created.payload.id,'event');
  assert.equal(calls.at(-1).opts.body.extendedProperties.private.rozliczeniaItemId,'demo-item');
  assert.match(calls.at(-1).opts.body.id,/^[0-9a-f]{64}$/);
  await adapter.callTool('Google Calendar','update_event',p);assert.equal(calls.at(-1).opts.method,'PATCH');
  await adapter.callTool('Google Calendar','move_event',{...p,destination:'b'});assert.match(calls.at(-1).path,/move\?destination=b/);
  await adapter.callTool('Google Calendar','delete_event',p);assert.equal(calls.at(-1).opts.method,'DELETE');
  console.log('PASS: calendar mapping, timezone, permissions, confirmed Drive guard, CRUD/move with fake API.');
})().catch(e=>{console.error(e);process.exit(1);});
