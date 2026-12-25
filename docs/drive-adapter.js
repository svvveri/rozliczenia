(() => {
  'use strict';
  if(window.ROZLICZENIA_BACKEND)return;
  const C=window.RozliczeniaCore, API='https://www.googleapis.com/drive/v3', UP='https://www.googleapis.com/upload/drive/v3';
  const status=document.getElementById('drive-status');
  const scope='https://www.googleapis.com/auth/drive.file';
  const calendarScopes=window.RozliczeniaCalendar.scopes;
  let granted=[], calendarError='Nie połączono Google Calendar.';
  let token='', expires=0, client, folder, rev, data, blocked=false, pending=[], scheduled=false, writing=false, candidate=null, ready=false;
  let generation=0;
  const say=s=>{status.textContent=s;};
  const errText=e=>String(e?.message||e);
  const esc=s=>s.replace(/\\/g,'\\\\').replace(/'/g,"\\'");
  const newRev=()=>crypto.randomUUID();
  function downloadDocs(d,name='rozliczenia-backup.json'){
    const url=URL.createObjectURL(new Blob([JSON.stringify(d,null,2)],{type:'application/json'}));
    const a=document.createElement('a');a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30_000);
  }
  function panel(title, message, actions=[]){
    document.getElementById('drive-gate')?.remove();
    const el=document.createElement('div');el.id='drive-gate';el.setAttribute('role','dialog');el.setAttribute('aria-modal','true');
    const card=document.createElement('div');card.className='drive-card';const h=document.createElement('h1');h.textContent=title;const p=document.createElement('p');p.textContent=message;
    card.append(h,p);for(const action of actions){const b=document.createElement('button');b.textContent=action.text;b.onclick=action.run;card.append(b);}
    el.append(card);document.body.append(el);document.getElementById('app').inert=true;return card;
  }
  function block(message){
    blocked=true;say('Zapis wstrzymany');
    panel('Rozliczenia — zatrzymano zapis',message+' Żadna wcześniejsza wersja na Dysku nie została nadpisana.',[
      ...(candidate||data?[{text:'Pobierz kopię tej sesji',run:()=>downloadDocs(candidate||C.snapshot(C.asDocs(data),rev||'pending','root'),'rozliczenia-odzysk-sesji.json')}]:[]),
      {text:'Odśwież / połącz ponownie',run:()=>{if(confirm('Czy zapisałeś kopię niezapisanych zmian, jeśli są potrzebne?'))location.reload();}}
    ]);
  }
  async function req(url,opts={}){
    if(!token||Date.now()>=expires)throw Error('Sesja Google wygasła. Połącz ponownie.');
    const res=await fetch(url,{...opts,cache:'no-store',headers:{Authorization:'Bearer '+token,...opts.headers}});
    if(!res.ok)throw Error('Google Drive: HTTP '+res.status+'.');
    return res.json();
  }
  async function list(q){
    const files=[];let pageToken;
    do{
      const p=new URLSearchParams({q,spaces:'drive',pageSize:'1000',fields:'nextPageToken,files(id,name,appProperties,mimeType,owners(me),shared)'});
      if(pageToken)p.set('pageToken',pageToken);
      const r=await req(API+'/files?'+p);files.push(...(r.files||[]));pageToken=r.nextPageToken;
    }while(pageToken);
    return files;
  }
  async function folders(){
    const fs=await list("trashed=false and mimeType='application/vnd.google-apps.folder' and appProperties has { key='app' and value='rozliczenia-veri-v1' }");
    if(fs.length>1)throw Error('Znaleziono kilka folderów Rozliczeń. Wymagana ręczna weryfikacja.');
    if(fs[0]&&(!fs[0].owners?.some(o=>o.me)||fs[0].shared))throw Error('Folder nie jest prywatną własnością zalogowanego użytkownika.');
    return fs[0];
  }
  async function newFolder(){
    const existing=await folders();if(existing)return existing;
    const f=await req(API+'/files?fields=id,name,owners(me),shared',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:'!Rozliczenia',mimeType:'application/vnd.google-apps.folder',appProperties:{app:'rozliczenia-veri-v1'}})});
    if(!f.owners?.some(o=>o.me)||f.shared)throw Error('Nie można potwierdzić prywatności folderu.');
    return f;
  }
  async function getHead(){
    const files=await list("'"+esc(folder.id)+"' in parents and trashed=false");
    const snapshots=files.filter(f=>f.appProperties?.app==='rozliczenia-veri-v1');
    // Do not mistake deleted or manually altered database files for a fresh empty database.
    if(files.some(f=>/^wersja-/.test(f.name)&&!snapshots.includes(f)))throw Error('Nieznany plik wersji.');
    if(snapshots.some(f=>f.shared||!f.owners?.some(o=>o.me)))throw Error('Wykryto udostępniony plik danych.');
    return C.head(snapshots);
  }
  async function readHead(h){
    const s=await req(API+'/files/'+encodeURIComponent(h.id)+'?alt=media');
    if(s.format!=='rozliczenia-drive-v1'||s.revision!==h.appProperties.revision||s.parent!==h.appProperties.parent)throw Error('Uszkodzona wersja bazy.');
    return C.toMap(s.documents);
  }
  async function createSnapshot(s){
    const boundary='r'+crypto.randomUUID();
    const meta={name:'wersja-'+s.createdAt.replace(/[:.]/g,'-')+'-'+s.revision+'.json',mimeType:'application/json',parents:[folder.id],appProperties:{app:'rozliczenia-veri-v1',revision:s.revision,parent:s.parent}};
    const body=new Blob(['--'+boundary+'\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n',JSON.stringify(meta),'\r\n--'+boundary+'\r\nContent-Type: application/json\r\n\r\n',JSON.stringify(s),'\r\n--'+boundary+'--\r\n']);
    // Create only. Never PATCH, delete, trash or overwrite a Drive file.
    return req(UP+'/files?uploadType=multipart&fields=id,appProperties',{method:'POST',headers:{'Content-Type':'multipart/related; boundary='+boundary},body});
  }
  async function confirmHead(s){
    let h;
    for(let i=0;i<5;i++){
      h=await getHead();
      if(h?.appProperties.revision===s.revision) {
        const check=await readHead(h);
        if(JSON.stringify(C.asDocs(check))!==JSON.stringify(s.documents))throw Error('Kontrola odczytu po zapisie niezgodna.');
        return;
      }
      if(h?.appProperties.revision!==s.parent && h)break;
      await new Promise(r=>setTimeout(r,350*(i+1)));
    }
    throw Error('Nie można potwierdzić nowej wersji. Sprawdź kopię na Dysku.');
  }
  async function start(m,r){
    data=m;rev=r;ready=true;blocked=false;candidate=null;generation++;
    if(calendarScopes.every(x=>granted.includes(x))){
      try{
        window.rozliczeniaCalendar=await window.RozliczeniaCalendar.create({request:calendarRequest,guard:calendarGuard});
        calendarError=Object.keys(window.rozliczeniaCalendar.calendars).length?'':'Brak rozpoznanych kalendarzy studia.';
      }catch(e){window.rozliczeniaCalendar=null;calendarError=errText(e);}
    }
    document.getElementById('drive-gate')?.remove();document.getElementById('app').inert=false;
    say('Dysk Google · zapis potwierdzony');window.dispatchEvent(new Event('rozliczenia-ready'));
  }
  async function bootstrap(){
    folder=await folders();
    if(folder){const h=await getHead();if(h){await start(await readHead(h),h.appProperties.revision);return;}}
    const card=panel('Pierwsze uruchomienie','Brak bazy tej aplikacji. Wybierz zweryfikowany plik importu JSON przygotowany z eksportu Claude. Nie tworzymy pustej bazy ani nie nadpisujemy istniejących danych.');
    const input=document.createElement('input');input.type='file';input.accept='.json,application/json';card.append(input);
    input.onchange=async()=>{
      try{
        input.disabled=true;
        const payload=JSON.parse(await input.files[0].text());
        if(payload.format!=='rozliczenia-verified-import-v1'||!Array.isArray(payload.documents)||!payload.documents.length)throw Error('To nie jest przygotowany eksport migracyjny.');
        const m=C.toMap(payload.documents);
        const counts={};for(const d of m.values())counts[d.collection]=(counts[d.collection]||0)+1;
        if(!confirm('Utworzyć nową bazę na Dysku? Klienci: '+(counts.clients||0)+', pozostałe dokumenty: '+(m.size-(counts.clients||0))+'.')){input.disabled=false;return;}
        folder=await newFolder();
        if(await getHead())throw Error('Baza już istnieje. Nie importuję ponownie.');
        candidate=C.snapshot(C.asDocs(m),newRev(),'root');
        say('Importowanie…');await createSnapshot(candidate);await confirmHead(candidate);
        await start(m,candidate.revision);
      }catch(e){block(errText(e));}
    };
  }
  function connect(withCalendar=true){
    try{
      const id=window.ROZLICZENIA_CONFIG?.clientId;
      if(!id||!id.endsWith('.apps.googleusercontent.com'))throw Error('Brak konfiguracji OAuth. Uzupełnij config.js.');
      if(!window.google?.accounts?.oauth2)throw Error('Google jeszcze się ładuje. Spróbuj ponownie.');
      client=google.accounts.oauth2.initTokenClient({client_id:id,scope:withCalendar?[scope,...calendarScopes].join(' '):scope,include_granted_scopes:false,callback:async r=>{
        if(r.error){login(errText(r.error));return;}
        granted=String(r.scope||'').split(/\s+/);
        if(!granted.includes(scope)){login('Nie udzielono dostępu do plików Rozliczeń na Dysku.');return;}
        token=r.access_token;expires=Date.now()+Number(r.expires_in||3600)*1000-30000;
        try{say('Wczytywanie danych…');await bootstrap();}catch(e){block(errText(e));}
      },error_callback:e=>login('Nie udało się otworzyć logowania Google. '+(e.type||''))});
      client.requestAccessToken({prompt:'select_account'});
    }catch(e){login(errText(e));}
  }
  function login(message='Połącz aplikację z własnym Dyskiem Google.'){
    panel('Rozliczenia',message,[{text:'Połącz z Google i Kalendarzem',run:()=>connect(true)},{text:'Tylko Dysk Google',run:()=>connect(false)}]);say('Niepołączony');
  }
  function enqueue(op){
    if(blocked||!ready)return Promise.reject(Error('Zapis niedostępny.'));
    return new Promise((resolve,reject)=>{
      pending.push({op,resolve,reject});say('Zapisywanie…');
      if(!scheduled&&!writing){scheduled=true;queueMicrotask(flush);}
    });
  }
  async function flush(){
    scheduled=false;if(writing||blocked||!pending.length)return;
    const batch=pending.splice(0);writing=true;
    try{
      const next=C.apply(data,batch.map(x=>x.op));
      candidate=C.snapshot(C.asDocs(next),newRev(),rev);
      const h=await getHead();
      if(h?.appProperties.revision!==rev)throw Error('Na innym urządzeniu zapisano nowsze dane. Ta sesja nie nadpisze ich.');
      await createSnapshot(candidate);await confirmHead(candidate);
      rev=candidate.revision;data=next;candidate=null;generation++;
      batch.forEach(x=>x.resolve());say('Dysk Google · zapis potwierdzony');
    }catch(e){
      // Capture later queued operations in recovery export when possible.
      if(pending.length&&candidate){try{candidate=C.snapshot(C.asDocs(C.apply(C.toMap(candidate.documents),pending.map(x=>x.op))),candidate.revision,candidate.parent);}catch{}}
      [...batch,...pending.splice(0)].forEach(x=>x.reject(e));
      block(errText(e));
    }finally{writing=false;if(pending.length&&!blocked){scheduled=true;queueMicrotask(flush);}}
  }
  async function calendarRequest(path,opts={}){
    if(!token||Date.now()>=expires)throw Error('Sesja Google wygasła. Połącz ponownie.');
    if(!path.startsWith('/'))throw Error('Nieprawidłowy adres kalendarza.');
    const res=await fetch('https://www.googleapis.com/calendar/v3'+path,{method:opts.method||'GET',cache:'no-store',signal:AbortSignal.timeout(20000),headers:{Authorization:'Bearer '+token,...(opts.body?{'Content-Type':'application/json'}:{}),...opts.headers},...(opts.body?{body:JSON.stringify(opts.body)}:{})});
    if(!res.ok)throw Error('Google Calendar: HTTP '+res.status+'.');
    return res.status===204?{}:res.json();
  }
  async function calendarGuard(method,p){
    // Calendar mutations only AFTER the corresponding Drive version was confirmed.
    const until=Date.now()+60000;
    while(writing||pending.length||scheduled){
      if(blocked||Date.now()>until)throw Error('Zapis rozliczenia nie został potwierdzony.');
      await new Promise(r=>setTimeout(r,80));
    }
    if(!ready||blocked)throw Error('Zapis rozliczenia nie został potwierdzony.');
    const h=await getHead();
    if(blocked||writing||pending.length||h?.appProperties.revision!==rev)throw Error('Dane na Dysku zmieniły się; nie modyfikuję kalendarza.');
    const active=[],trash=[];
    for(const d of data.values()){
      if(d.collection==='clients')active.push(...d.data.items);
      if(d.collection==='trash'&&d.data.type==='item')trash.push(d.data.data);
    }
    const own=i=>i.id===p.itemId&&(i.producer==null||i.producer==='veri');
    const linked=i=>own(i)&&i.googleCalendarId===p.calendarId&&i.googleEventId===p.eventId;
    if(method==='create_event'){
      if(!active.some(i=>own(i)&&!i.googleEventId))throw Error('Brak zapisanej sesji bez wydarzenia.');
    }else if(method==='delete_event'){
      if(active.some(own)||!trash.some(linked))throw Error('Brak potwierdzonego usunięcia powiązanej sesji do kosza.');
    }else if(!active.some(linked))throw Error('Brak zapisanego powiązania sesji z wydarzeniem.');
  }
  function doc(collection,id){
    return {get:async()=>{const d=data.get(C.key(collection,id));return {id,exists:!!d,data:()=>d?C.clone(d.data):undefined};},
      set:d=>enqueue({kind:'set',collection,id,data:C.clone(d)}),delete:()=>enqueue({kind:'delete',collection,id})};
  }
  window.rozliczeniaDB=Object.freeze({
    collection(c){return {doc:id=>doc(c,id),get:async()=>({docs:[...data.values()].filter(d=>d.collection===c).map(d=>({id:d.id,data:()=>C.clone(d.data)}))})};},
    doc(path){return doc(...path.split('/'));}
  });
  window.driveRozliczenia={block,calendarError:()=>calendarError,download:()=>{if(writing||pending.length){alert('Poczekaj na potwierdzenie zapisu.');return;}if(data)downloadDocs(C.snapshot(C.asDocs(data),rev,'root'));}};
  async function checkRemote(){
    if(!ready||blocked||writing||pending.length||document.hidden)return;
    const version=generation;
    try{
      const h=await getHead();
      if(version!==generation||writing||pending.length||blocked)return;
      if(h?.appProperties.revision!==rev)block('Dane na Dysku uległy zmianie. Odśwież aplikację, aby wczytać aktualną wersję.');
    }catch(e){if(version===generation&&!writing&&!blocked)block(errText(e));}
  }
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)checkRemote();});
  setInterval(checkRemote,30000);
  window.addEventListener('beforeunload',e=>{if(writing||pending.length){e.preventDefault();e.returnValue='';}});
  login();
})();
