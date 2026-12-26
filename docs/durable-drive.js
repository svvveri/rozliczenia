(() => {
  'use strict';
  if(!window.ROZLICZENIA_BACKEND)return;
  const C=window.RozliczeniaCore,O=window.RozliczeniaOffline,S=window.RozliczeniaSession;
  const API='https://www.googleapis.com/drive/v3',UP='https://www.googleapis.com/upload/drive/v3';
  const bar=document.getElementById('drive-status');
  let j=null,ready=false,blocked=false,busy=false,stageScheduled=false,pending=[],editTail=Promise.resolve(),calendar=null,calendarError='Kalendarz jeszcze niepołączony.',retryTimer,reauth=false;
  const waiters=new Map(),calWaiters=new Map();
  const say=s=>{bar.textContent=s;};
  const err=e=>String(e?.message||e);
  const local=()=>C.apply(C.toMap(j.docs),j.ops.map(x=>x.op));
  function backup(x,name){const blob=new Blob([JSON.stringify(x,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);}
  function recovery(){if(j)backup({format:'rozliczenia-recovery-v2',base:j.docs,baseRevision:j.rev,local:C.asDocs(local()),pending:[...j.ops,...pending],attempt:j.attempt,calendar:j.calendarJobs,remote:j.conflict||null},'rozliczenia-odzysk.json');}
  function panel(title,message,actions=[]){
    document.getElementById('drive-gate')?.remove();const el=document.createElement('div');el.id='drive-gate';el.setAttribute('role','dialog');el.setAttribute('aria-modal','true');
    const card=document.createElement('div');card.className='drive-card';const h=document.createElement('h1');h.textContent=title;const p=document.createElement('p');p.textContent=message;card.append(h,p);
    for(const a of actions){const b=document.createElement('button');b.textContent=a.text;b.onclick=a.run;card.append(b);}
    el.append(card);document.body.append(el);document.getElementById('app').inert=true;return card;
  }
  function hide(){document.getElementById('drive-gate')?.remove();document.getElementById('app').inert=false;}
  function block(message){blocked=true;say('Zapis wstrzymany · kopia lokalna zachowana');panel('Rozliczenia — zatrzymano zapis',message+' Żadna wersja na Dysku nie została nadpisana.',[{text:'Pobierz kopię odzyskiwania',run:recovery},{text:'Odśwież / sprawdź stan',run:()=>location.reload()}]);}
  function status(){
    if(blocked)return;
    const q=(j?.ops.length||0)+pending.length, c=j?.calendarJobs.length||0;
    if(reauth)say('Google wymaga ponownej autoryzacji · dotknij, aby połączyć');
    else if(j?.calendarJobs[0]?.started)say('Kalendarz do sprawdzenia · kolejka zachowana (dotknij, aby pobrać kopię)');
    else if(q||c)say('Oczekuje na synchronizację · dane lokalne ('+q+' / kal. '+c+')');
    else if(!navigator.onLine)say('Offline · ostatnia kopia na urządzeniu');
    else say('Dysk Google · zapis potwierdzony');
  }
  // Serialize all persistent state mutations; no remote wait inside the lock.
  const edit=fn=>{
    const run=editTail.then(async()=>{const n=C.clone(j);const out=fn(n);await S.save(n);j=n;return out;});
    editTail=run.catch(()=>{});return run;
  };
  async function list(q){
    const files=[];let pageToken;
    do{const p=new URLSearchParams({q,spaces:'drive',pageSize:'1000',fields:'nextPageToken,files(id,name,appProperties,mimeType,owners(me),shared)'});if(pageToken)p.set('pageToken',pageToken);
      const r=await S.request(API+'/files?'+p);files.push(...(r.files||[]));pageToken=r.nextPageToken;
    }while(pageToken);return files;
  }
  async function folder(){
    const fs=await list("trashed=false and mimeType='application/vnd.google-apps.folder' and appProperties has { key='app' and value='rozliczenia-veri-v1' }");
    if(fs.length!==1||fs[0].shared||!fs[0].owners?.some(x=>x.me))throw Error('Nie można potwierdzić istniejącego prywatnego folderu Rozliczeń. Nie tworzę ani nie importuję bazy.');
    return fs[0];
  }
  async function head(id){
    const files=await list("'"+id.replace(/'/g,"\\'")+"' in parents and trashed=false");
    const snapshots=files.filter(f=>f.appProperties?.app==='rozliczenia-veri-v1');
    if(files.some(f=>/^wersja-/.test(f.name)&&!snapshots.includes(f))||snapshots.some(f=>f.shared||!f.owners?.some(o=>o.me)))throw Error('Nieprawidłowa lub udostępniona historia Dysku.');
    const h=C.head(snapshots);if(!h)throw Error('Brak istniejącej bazy. Nie importuję.');return h;
  }
  async function readHead(h){
    const s=await S.request(API+'/files/'+encodeURIComponent(h.id)+'?alt=media');
    if(s.format!=='rozliczenia-drive-v1'||s.revision!==h.appProperties.revision||s.parent!==h.appProperties.parent)throw Error('Uszkodzona wersja bazy.');
    return C.toMap(s.documents);
  }
  async function upload(a){
    const s=a.snapshot,b='r'+crypto.randomUUID();
    const meta={id:a.fileId,name:'wersja-'+s.createdAt.replace(/[:.]/g,'-')+'-'+s.revision+'.json',mimeType:'application/json',parents:[j.folderId],appProperties:{app:'rozliczenia-veri-v1',revision:s.revision,parent:s.parent}};
    const body=new Blob(['--'+b+'\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n',JSON.stringify(meta),'\r\n--'+b+'\r\nContent-Type: application/json\r\n\r\n',JSON.stringify(s),'\r\n--'+b+'--\r\n']);
    // Same preallocated Drive ID is reused after an ambiguous response, not a second file.
    try{await S.request(UP+'/files?uploadType=multipart&fields=id,appProperties',{method:'POST',headers:{'Content-Type':'multipart/related; boundary='+b},body});}catch(e){if(e.status!==409)throw e;}
  }
  const editing=()=>!!document.querySelector('.modal-overlay')||['INPUT','TEXTAREA','SELECT'].includes(document.activeElement?.tagName);
  function emitRefresh(){window.dispatchEvent(new Event('rozliczenia-refresh'));}
  async function initCalendar(){
    try{
      calendar=await window.RozliczeniaCalendar.create({request:calendarRequest,guard:calendarGuard});
      if(j)await edit(n=>{n.calendars=calendar.calendars;});
      calendarError=Object.keys(calendar.calendars).length?'':'Brak rozpoznanych kalendarzy.';
    }catch(e){calendarError=err(e);}
    // Keep mappings when offline. Mutations are queued; no availability is guessed.
    const map=calendar?.calendars||j?.calendars;
    if(map&&Object.keys(map).length)window.rozliczeniaCalendar={durable:true,calendars:map,callTool:(service,method,p)=>method==='list_events'?(calendar?calendar.callTool(service,method,p):Promise.reject(Error('Kalendarz offline'))):enqueueCalendar(service,method,p)};
  }
  async function start(){
    j=await S.load();
    if(j){
      if(j.format!=='rozliczenia-local-v2'||!C.validId(j.rev)||!j.folderId||!Array.isArray(j.ops)||!Array.isArray(j.calendarJobs))throw Error('Uszkodzona lokalna kopia. Nie usuwam jej.');
      local();
      if(j.calendars&&Object.keys(j.calendars).length)window.rozliczeniaCalendar={durable:true,calendars:j.calendars,callTool:(service,method,p)=>method==='list_events'?(calendar?calendar.callTool(service,method,p):Promise.reject(Error('Kalendarz offline'))):enqueueCalendar(service,method,p)};
      activate();schedule();
    }else{
      try{await connectExisting();}catch(e){if(e.reauth||e.status===403)pairPanel();else panel('Rozliczenia',err(e),[{text:'Spróbuj ponownie',run:()=>location.reload()},{text:'Połącz urządzenie',run:pairPanel}]);}
    }
  }
  async function connectExisting(){
    say('Wczytywanie danych…');const f=await folder(),h=await head(f.id),map=await readHead(h);
    const n={format:'rozliczenia-local-v2',folderId:f.id,rev:h.appProperties.revision,docs:C.asDocs(map),ops:[],attempt:null,calendarJobs:[],calendars:{},conflict:null};
    await S.save(n);j=n;await initCalendar();activate();schedule();
  }
  function activate(){
    if(ready)return;ready=true;hide();status();window.dispatchEvent(new Event('rozliczenia-ready'));
    navigator.storage?.persist?.().catch(()=>{});
  }
  let pairingCheck=false,pairingGeneration=0;
  const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  async function restartPairing(){pairingGeneration++;pairingCheck=false;await S.clearPair();await pairPanel();}
  async function paired(){
    reauth=false;
    if(ready){hide();schedule();return;}
    try{await connectExisting();}
    catch(e){panel('Urządzenie połączone',err(e)+' Twoje istniejące dane pozostają bez zmian.',[{text:'Ponów odczyt',run:()=>location.reload()}]);}
  }
  async function waitForPairing(card,b){
    if(pairingCheck)return;pairingCheck=true;const generation=++pairingGeneration;b.disabled=true;b.textContent='Sprawdzam połączenie…';
    const message=card.querySelector('p');let attempt=0;
    try{
      for(;;){
        if(generation!==pairingGeneration)return;
        try{
          const result=await S.pairStatus();
          if(generation!==pairingGeneration)return;
          if(result.status==='paired'){await paired();return;}
          if(result.status==='cancelled'){
            panel('Google nie wyraził zgody','Połączenie nie zostało zapisane. Wróć i spróbuj ponownie.',[{text:'Spróbuj ponownie',run:pairPanel}]);return;
          }
          if(result.status==='failed'){
            const oauthErrors=new Set(['access_denied','invalid_request','invalid_client','invalid_grant','unauthorized_client','unsupported_grant_type','invalid_scope','server_error','temporarily_unavailable','unrecognized','network_error','userinfo_unavailable']);
            const reason={owner_mismatch:'Wybierz konto Google właściciela i potwierdź jego adres.',missing_permissions:'Zaakceptuj wszystkie wymagane uprawnienia Google.',missing_code:'Callback Google nie zawierał kodu autoryzacji. Zacznij nową próbę.',storage_failure:'Nie udało się potwierdzić zapisu próby. Sprawdź połączenie i zacznij nową próbę.',userinfo_unavailable:'Google nie odpowiedział podczas sprawdzania konta. Spróbuj ponownie.',network_error:'Nie udało się połączyć z Google. Spróbuj ponownie.',invalid_client:'Google zwrócił kod invalid_client. Sprawdź konfigurację OAuth z właścicielem projektu.',invalid_grant:'Google zwrócił kod invalid_grant. Zacznij nowe parowanie.',oauth_unavailable:'Google nie zakończył połączenia. Możesz bezpiecznie spróbować ponownie.'}[result.reason]||(oauthErrors.has(result.reason)?'Google zwrócił kod OAuth '+result.reason+'. Sprawdź ustawienia z właścicielem projektu.':'Sprawdź połączenie z Google i spróbuj ponownie.');
            panel('Nie udało się połączyć',reason,[{text:'Spróbuj ponownie',run:pairPanel}]);return;
          }
          message.textContent='Otwórz Google, wybierz konto właściciela i zaakceptuj uprawnienia. Po powrocie tutaj połączenie dokończy się samo.';
          b.textContent='Czekam na zgodę Google…';
        }catch(e){
          if(generation!==pairingGeneration)return;
          if(e.status===410){await S.clearPair();panel('Czas minął','To połączenie wygasło. Wpisz kod konfiguracji i rozpocznij ponownie.',[{text:'Rozpocznij ponownie',run:pairPanel}]);return;}
          if(e.status===403||e.status===401){await S.clearPair();panel('Nie można potwierdzić urządzenia',err(e)+' Wpisz kod konfiguracji i rozpocznij ponownie.',[{text:'Spróbuj ponownie',run:pairPanel}]);return;}
          message.textContent='Nie udało się sprawdzić stanu połączenia: '+err(e)+' Spróbuję ponownie bez rozpoczynania nowego parowania.';
          b.textContent='Ponawiam sprawdzenie…';
        }
        attempt++;await pause(Math.min(attempt<10?2000:5000,5000));
      }
    }finally{if(generation===pairingGeneration)pairingCheck=false;}
  }
  async function pairPanel(){
    const state=await S.read('pairState');
    if(state){const card=panel('Dokończ połączenie','Wróć z Google do Rozliczeń na tym samym urządzeniu. Sprawdzę bezpiecznie, czy zgoda została zakończona.');const b=document.createElement('button');b.textContent='Sprawdź połączenie';card.append(b);b.onclick=()=>waitForPairing(card,b);const restart=document.createElement('button');restart.textContent='Zgubiło się okno Google? Zacznij ponownie';restart.onclick=restartPairing;card.append(restart);if(ready){const cancel=document.createElement('button');cancel.textContent='Wróć do danych lokalnych';cancel.onclick=hide;card.append(cancel);}waitForPairing(card,b);return;}
    const card=panel('Połącz urządzenie','Wpisz prywatny kod konfiguracji. Potem otworzy się Google, gdzie właściciel potwierdzi dostęp. Nie podawaj hasła Google w aplikacji.');
    const input=document.createElement('input');input.type='password';input.placeholder='Prywatny kod konfiguracji';input.autocomplete='off';input.setAttribute('aria-label','Prywatny kod konfiguracji');card.append(input);
    const b=document.createElement('button');b.textContent='Połącz z Google';card.append(b);
    b.onclick=async()=>{
      if(!input.value.trim()){input.focus();return;}
      b.disabled=true;
      // Open while the click still has user activation; Safari may otherwise block the OAuth tab.
      const authTab=window.open('about:blank','_blank');
      try{
        const url=await S.pairStart(input.value.trim());input.value='';
        if(authTab){authTab.opener=null;authTab.location.replace(url);}
        else location.assign(url);
        const waiting=panel('Połącz z Google','Wybierz konto właściciela i zaakceptuj uprawnienia. Po powrocie do Rozliczeń parowanie dokończy się automatycznie.');
        const check=document.createElement('button');check.textContent='Sprawdź połączenie';check.onclick=()=>waitForPairing(waiting,check);waiting.append(check);
        const restart=document.createElement('button');restart.textContent='Zgubiło się okno Google? Zacznij ponownie';restart.onclick=restartPairing;waiting.append(restart);
        waitForPairing(waiting,check);
      }catch(e){authTab?.close();b.disabled=false;alert(err(e));}
    };
    if(ready){const cancel=document.createElement('button');cancel.textContent='Wróć do danych lokalnych';cancel.onclick=hide;card.append(cancel);}
  }
  document.addEventListener('visibilitychange',()=>{if(!document.hidden&&!pairingCheck&&document.querySelector('#drive-gate')){const b=document.querySelector('#drive-gate button');if(b&&/Sprawdź|Czekam|Ponawiam/.test(b.textContent))waitForPairing(document.querySelector('#drive-gate .drive-card'),b);}});
  function enqueue(op){
    if(!ready||blocked)return Promise.reject(Error('Zapis niedostępny.'));
    return new Promise((resolve,reject)=>{const id=crypto.randomUUID();waiters.set(id,{resolve,reject});pending.push({id,op});say('Zapis lokalny…');if(!stageScheduled){stageScheduled=true;queueMicrotask(stage);}});
  }
  async function stage(){
    stageScheduled=false;const batch=pending.splice(0);if(!batch.length)return;
    try{await edit(n=>{n.ops.push(...batch);C.apply(C.toMap(n.docs),n.ops.map(x=>x.op));});status();schedule();}
    catch(e){pending.unshift(...batch);block('Nie udało się potwierdzić zapisu lokalnego: '+err(e));}
  }
  function schedule(ms=0){clearTimeout(retryTimer);retryTimer=setTimeout(sync,ms);}
  async function sync(){
    if(!ready||blocked||busy||document.hidden||!navigator.onLine)return;busy=true;
    try{
      await editTail;
      const f=await folder();if(f.id!==j.folderId)throw Error('Zmieniono folder bazy. Nie zapisuję.');
      let h=await head(j.folderId),remoteRev=h.appProperties.revision;
      if(j.attempt){
        const a=j.attempt;
        if(remoteRev===a.snapshot.revision){
          const m=await readHead(h);if(!O.same(C.asDocs(m),a.snapshot.documents))throw Error('Kontrola danych po zapisie niezgodna.');
          await acknowledge(a);
        }else if(remoteRev===a.snapshot.parent){
          await upload(a);h=await head(j.folderId);
          if(h.appProperties.revision!==a.snapshot.revision){const e=Error('Oczekiwanie na potwierdzenie wersji.');e.transient=true;throw e;}
          if(!O.same(C.asDocs(await readHead(h)),a.snapshot.documents))throw Error('Kontrola odczytu po zapisie niezgodna.');
          await acknowledge(a);
        }else{
          const remote=C.asDocs(await readHead(h));await edit(n=>{n.conflict={revision:remoteRev,documents:remote};});throw Error('Inne urządzenie zmieniło bazę podczas zapisu. Zachowano obie wersje.');
        }
      }else if(remoteRev!==j.rev){
        if(editing()||pending.length||stageScheduled){schedule(2000);return;}
        const remote=await readHead(h);
        try{
          await edit(n=>{
            const base=C.toMap(n.docs),l=C.apply(base,n.ops.map(x=>x.op)),merged=O.rebase(C,base,l,remote);
            const ids=n.ops.map(x=>x.id),ops=O.diff(C,remote,merged);n.docs=C.asDocs(remote);n.rev=remoteRev;
            // Keep all promises until the rebased snapshot is confirmed.
            n.ops=ops.map(op=>({id:crypto.randomUUID(),op}));n.carried=[...(n.carried||[]),...ids];
          });
        }catch(e){await edit(n=>{n.conflict={revision:remoteRev,documents:C.asDocs(remote)};});throw e;}
        emitRefresh();
      }
      if(!j.attempt&&j.ops.length){
        // Preallocate ID and durably record exact payload BEFORE any upload.
        const ids=await S.request(API+'/files/generateIds?count=1&space=drive&type=files');
        if(!ids.ids?.[0])throw Error('Nie udało się przygotować identyfikatora wersji.');
        await edit(n=>{const m=C.apply(C.toMap(n.docs),n.ops.map(x=>x.op));n.attempt={fileId:ids.ids[0],count:n.ops.length,snapshot:C.snapshot(C.asDocs(m),crypto.randomUUID(),n.rev)};});
        schedule();return;
      }
      if(!j.ops.length&&!j.attempt&&j.carried?.length){const ids=j.carried;await edit(n=>{n.carried=[];});resolve(ids);}
      if(!calendar){await initCalendar();if(!editing())emitRefresh();}
      if(j.calendarJobs.length&&!j.ops.length&&!j.attempt)await runCalendar();
      reauth=false;status();schedule(j.ops.length||j.attempt||(calendar&&j.calendarJobs[0]&&!j.calendarJobs[0].started&&!editing())?250:30000);
    }catch(e){
      if(e.reauth){reauth=true;status();schedule(60000);}
      else if(e.transient||!navigator.onLine){status();schedule(8000);}
      else block(err(e));
    }finally{busy=false;}
  }
  function resolve(ids){for(const id of ids){waiters.get(id)?.resolve();waiters.delete(id);}}
  async function acknowledge(a){
    let ids;
    await edit(n=>{if(n.attempt?.snapshot.revision!==a.snapshot.revision)throw Error('Niezgodna próba zapisu.');ids=[...n.ops.slice(0,a.count).map(x=>x.id),...(n.carried||[])];n.docs=a.snapshot.documents;n.rev=a.snapshot.revision;n.ops=n.ops.slice(a.count);n.attempt=null;n.carried=[];});
    resolve(ids);
  }
  function doc(collection,id){
    return {get:async()=>{const d=local().get(C.key(collection,id));return {id,exists:!!d,data:()=>d?C.clone(d.data):undefined};},set:d=>enqueue({kind:'set',collection,id,data:C.clone(d)}),delete:()=>enqueue({kind:'delete',collection,id})};
  }
  window.rozliczeniaDB=Object.freeze({collection:c=>({doc:id=>doc(c,id),get:async()=>({docs:[...local().values()].filter(d=>d.collection===c).map(d=>({id:d.id,data:()=>C.clone(d.data)}))})}),doc:path=>doc(...path.split('/'))});
  window.driveRozliczenia={block,calendarError:()=>calendarError,download:()=>{if(j)backup(C.snapshot(C.asDocs(local()),j.rev,'root'),'rozliczenia-backup.json');},recovery,reauth:pairPanel};
  // Calendar mutations are queued separately and never run before the drive
  // revision that contains the relevant session has been confirmed.
  async function calendarRequest(path,opts={}){
    if(!path.startsWith('/'))throw Error('Nieprawidłowy adres kalendarza.');
    return S.request('https://www.googleapis.com/calendar/v3'+path,{...opts,headers:{...(opts.body?{'Content-Type':'application/json'}:{}),...opts.headers},body:opts.body?JSON.stringify(opts.body):undefined});
  }
  async function calendarGuard(method,p){
    if(pending.length||stageScheduled||j.ops.length||j.attempt||blocked)throw Error('Zapis rozliczenia nie został potwierdzony.');
    const h=await head(j.folderId);if(h.appProperties.revision!==j.rev)throw Error('Dane na Dysku zmieniły się; kalendarz bez zmian.');
    const active=[],trash=[];for(const d of C.toMap(j.docs).values()){if(d.collection==='clients')active.push(...d.data.items);if(d.collection==='trash'&&d.data.type==='item')trash.push(d.data.data);}
    const own=i=>i.id===p.itemId&&(i.producer==null||i.producer==='veri');
    const linked=i=>own(i)&&i.googleCalendarId===p.calendarId&&i.googleEventId===p.eventId;
    if(method==='create_event'){if(!active.some(i=>own(i)&&!i.googleEventId))throw Error('Brak zapisanej sesji bez wydarzenia.');}
    if(['create_event','update_event'].includes(method)){
      const i=active.find(own);
      const endDate=i?.sessionContinuous ? i.sessionEndDate : i&&i.sessionEndTime<=i.sessionStartTime ? new Date(Date.parse(i.sessionDate+'T00:00:00Z')+86400000).toISOString().slice(0,10) : i?.sessionDate;
      if(!i||p.startTime!==i.sessionDate+'T'+i.sessionStartTime+':00'||p.endTime!==endDate+'T'+i.sessionEndTime+':00')throw Error('Sesja zmieniła się od dodania do kolejki. Nie odtwarzam nieaktualnych godzin.');
    }
    if(method==='delete_event'){if(active.some(own)||!trash.some(linked))throw Error('Brak potwierdzonego usunięcia sesji.');}
    else if(method!=='create_event'&&!active.some(linked))throw Error('Brak zapisanego powiązania.');
  }
  function enqueueCalendar(service,method,p){
    if(!ready||blocked||service!=='Google Calendar'||!['create_event','update_event','delete_event','move_event'].includes(method))return Promise.reject(Error('Kalendarz niedostępny.'));
    return new Promise((resolve,reject)=>{const id=crypto.randomUUID();calWaiters.set(id,{resolve,reject});edit(n=>{n.calendarJobs.push({id,method,p:C.clone(p),started:false});}).then(()=>{status();schedule();},e=>{calWaiters.delete(id);reject(e);block('Nie zapisano kolejki kalendarza: '+err(e));});});
  }
  async function runCalendar(){
    if(!calendar||editing()||pending.length||stageScheduled)return;
    const job=j.calendarJobs[0];if(!job)return;
    if(job.started){calendarError='Nie potwierdzono operacji kalendarza. Pobierz kopię odzyskiwania i sprawdź wydarzenie; nie ponawiam niejednoznacznej operacji.';say('Kalendarz do sprawdzenia · kolejka zachowana');return;}
    // Perform preflight before marking as started: offline at preflight is safe to retry.
    try{await calendarGuard(job.method,job.p);}catch(e){if(e.transient||e.reauth)throw e;calendarError=err(e);await edit(n=>{n.calendarJobs[0].started=true;n.calendarJobs[0].error=err(e);});calWaiters.get(job.id)?.reject(e);return;}
    await edit(n=>{n.calendarJobs[0].started=true;});
    try{
      const result=await calendar.callTool('Google Calendar',job.method,job.p);
      // Persist returned links in the local journal before reporting success.
      await edit(n=>{
        const m=C.apply(C.toMap(n.docs),n.ops.map(x=>x.op));const p=job.p;
        for(const d of m.values()){
          const copy=C.clone(d.data);let item;
          if(d.collection==='clients'&&job.method!=='delete_event')item=copy.items.find(i=>i.id===p.itemId);
          if(d.collection==='trash'&&job.method==='delete_event'&&copy.type==='item'&&copy.data.id===p.itemId)item=copy.data;
          if(!item)continue;
          if(job.method==='create_event'||job.method==='move_event'){item.googleEventId=result.payload.id;item.googleCalendarId=job.method==='move_event'?p.destination:p.calendarId;}
          else if(job.method==='delete_event'){item.googleEventId=null;item.calendarEventDeleted=true;}
          else continue;
          n.ops.push({id:crypto.randomUUID(),op:{kind:'set',collection:d.collection,id:d.id,data:copy}});
        }
        n.calendarJobs.shift();
        if(job.method==='move_event'&&p.details)n.calendarJobs.unshift({id:crypto.randomUUID(),method:'update_event',p:{...p.details,itemId:p.itemId,calendarId:p.destination,eventId:result.payload.id},started:false});
        C.apply(C.toMap(n.docs),n.ops.map(x=>x.op));
      });
      window.dispatchEvent(new CustomEvent('rozliczenia-calendar-link',{detail:{method:job.method,itemId:job.p.itemId,calendarId:job.method==='move_event'?job.p.destination:job.p.calendarId,eventId:result.payload?.id}}));
      calWaiters.get(job.id)?.resolve({...result,durable:true});calWaiters.delete(job.id);schedule();
    }catch(e){
      calendarError='Nie potwierdzono operacji kalendarza: '+err(e);
      calWaiters.get(job.id)?.reject(e);calWaiters.delete(job.id);say('Kalendarz do sprawdzenia · kolejka zachowana');
    }
  }
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)schedule();});
  window.addEventListener('online',()=>schedule());window.addEventListener('offline',status);
  window.addEventListener('beforeunload',e=>{if(pending.length||stageScheduled){e.preventDefault();e.returnValue='';}});
  bar.style.pointerEvents='auto';bar.onclick=()=>{if(reauth)pairPanel();else if(j?.calendarJobs.some(c=>c.started))recovery();else schedule();};
  // Single writer per browser origin. Separate iPhone/Mac are reconciled via version checks.
  if(!navigator.locks){block('Ta przeglądarka nie obsługuje bezpiecznego blokowania zapisu.');return;}
  navigator.locks.request('rozliczenia-v2-exclusive',{ifAvailable:true},async lock=>{
    if(!lock){panel('Rozliczenia','Aplikacja jest otwarta w innej karcie lub oknie. Zamknij je i odśwież.',[{text:'Odśwież',run:()=>location.reload()}]);return;}
    try{await start();}catch(e){block(err(e));}await new Promise(()=>{});
  }).catch(e=>block(err(e)));
})();
