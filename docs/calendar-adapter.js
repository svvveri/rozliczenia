(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.RozliczeniaCalendar=api;
})(globalThis,function(){
  'use strict';
  const base='https://www.googleapis.com/auth/';
  const scopes=['calendar.calendarlist.readonly','calendar.events.owned','calendar.events.readonly'].map(s=>base+s);
  const zone='Europe/Warsaw';
  const definitions=[
    {key:'zewnetrzna',title:'SCBD Sesje zewnętrzne',write:true},
    {key:'scbd',title:'SCBD Studio',write:true},
    {key:'inspiracja',title:'Inspiracja/SCBD Studio',write:true},
    {key:'inspiracja22',prefix:'inspiracja22',write:false}
  ];
  function resolveCalendars(entries){
    const map={};
    for(const d of definitions){
      const matches=entries.filter(c=>!c.deleted&&!c.primary&&(d.write?c.accessRole==='owner'&&c.summary===d.title:['reader','freeBusyReader'].includes(c.accessRole)&&String(c.summary||'').toLowerCase().startsWith(d.prefix)));
      if(matches.length===1&&typeof matches[0].id==='string')map[d.key]=Object.freeze({id:matches[0].id,write:d.write});
    }
    const ids=Object.values(map).map(c=>c.id);
    if(new Set(ids).size!==ids.length)throw Error('Niejednoznaczne przypisanie kalendarzy.');
    return Object.freeze(map);
  }
  function warsawInstant(value){
    const m=/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})$/.exec(value);
    if(!m)throw Error('Nieprawidłowa data kalendarza.');
    const n=m.slice(1).map(Number);
    const target=Date.UTC(n[0],n[1]-1,n[2],n[3],n[4],n[5]);
    const fmt=new Intl.DateTimeFormat('en-GB',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
    let instant=target;
    for(let i=0;i<3;i++){
      const p=Object.fromEntries(fmt.formatToParts(new Date(instant)).filter(x=>x.type!=='literal').map(x=>[x.type,Number(x.value)]));
      const local=Date.UTC(p.year,p.month-1,p.day,p.hour,p.minute,p.second);
      if(local===target)return new Date(instant).toISOString();
      instant+=target-local;
    }
    throw Error('Nieistniejąca godzina w strefie Europe/Warsaw.');
  }
  function body(p){
    const result={start:{dateTime:p.startTime,timeZone:zone},end:{dateTime:p.endTime,timeZone:zone}};
    if(Date.parse(warsawInstant(p.endTime))<=Date.parse(warsawInstant(p.startTime)))throw Error('Koniec wydarzenia musi być po początku.');
    if(typeof p.summary==='string')result.summary=p.summary;
    if(typeof p.description==='string')result.description=p.description;
    return result;
  }
  const enc=encodeURIComponent;
  async function create({request,guard}){
    async function pages(path,query){
      const result=[];let pageToken;
      do{
        const q=new URLSearchParams(query);
        if(pageToken)q.set('pageToken',pageToken);
        const r=await request(path+'?'+q);result.push(...(r.items||[]));pageToken=r.nextPageToken;
      }while(pageToken);
      return result;
    }
    const calendars=resolveCalendars(await pages('/users/me/calendarList',{maxResults:250,fields:'nextPageToken,items(id,summary,accessRole,primary,deleted)'}));
    function allowed(id,write=false){
      if(!id||!Object.values(calendars).some(c=>c.id===id&&(!write||c.write)))throw Error('Kalendarz nie jest dostępny dla tej operacji.');
      return '/calendars/'+enc(id)+'/events';
    }
    async function checkedEvent(path,p){
      const e=await request(path+'/'+enc(p.eventId));
      if(e.status==='cancelled'||e.recurringEventId||e.recurrence?.length||(e.eventType&&e.eventType!=='default'))throw Error('Wydarzenie nie jest zwykłą pojedynczą sesją.');
      const marker=e.extendedProperties?.private?.rozliczeniaItemId;
      if(marker?marker!==p.itemId:!String(e.description||'').includes('Dodano automatycznie z appki Rozliczenia.'))throw Error('Nie potwierdzono pochodzenia wydarzenia. Nie zmieniam go.');
      return e;
    }
    async function callTool(service,method,p){
      if(service!=='Google Calendar')throw Error('Nieobsługiwana usługa.');
      if(method==='list_events'){
        const path=allowed(p.calendarId);
        const events=await pages(path,{timeMin:warsawInstant(p.startTime),timeMax:warsawInstant(p.endTime),timeZone:zone,singleEvents:'true',showDeleted:'false',orderBy:'startTime',maxResults:250,fields:'nextPageToken,items(id,summary,start,end,status)'});
        return {payload:{events}};
      }
      const path=allowed(p.calendarId,true);
      if(!['create_event','update_event','delete_event','move_event'].includes(method))throw Error('Nieobsługiwana operacja kalendarza.');
      await guard(method,p);
      if(method==='create_event'){
        const event=body(p);
        if(!p.itemId)throw Error('Brak powiązania z rozliczeniem.');
        event.extendedProperties={private:{rozliczeniaItemId:p.itemId}};
        const digest=await globalThis.crypto.subtle.digest('SHA-256',new TextEncoder().encode('rozliczenia:'+p.itemId));
        event.id=Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
        // No retries after ambiguous network writes; no creation during import or startup.
        const result=await request(path+'?sendUpdates=none',{method:'POST',body:event});
        if(!result.id)throw Error('Nie potwierdzono identyfikatora wydarzenia.');
        return {payload:result};
      }
      if(!p.eventId)throw Error('Brak identyfikatora powiązanego wydarzenia.');
      const existing=await checkedEvent(path,p);
      const eventPath=path+'/'+enc(p.eventId);
      const headers=existing.etag?{'If-Match':existing.etag}:{};
      if(method==='update_event')return {payload:await request(eventPath+'?sendUpdates=none',{method:'PATCH',body:body(p),headers})};
      if(method==='delete_event'){await request(eventPath+'?sendUpdates=none',{method:'DELETE',headers});return {payload:{id:p.eventId}};}
      allowed(p.destination,true);
      const result=await request(eventPath+'/move?'+new URLSearchParams({destination:p.destination,sendUpdates:'none'}),{method:'POST',headers});
      if(!result.id)throw Error('Nie potwierdzono przeniesienia wydarzenia.');
      return {payload:result};
    }
    return Object.freeze({calendars,callTool});
  }
  return {scopes,resolveCalendars,warsawInstant,create};
});
