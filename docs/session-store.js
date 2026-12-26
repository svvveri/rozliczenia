(() => {
  'use strict';
  const enc=new TextEncoder(),dec=new TextDecoder();
  const b64=bytes=>{let s='';const a=new Uint8Array(bytes);for(let i=0;i<a.length;i+=8192)s+=String.fromCharCode(...a.subarray(i,i+8192));return btoa(s);};
  const url64=a=>b64(a).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
  const bytes=s=>Uint8Array.from(atob(s),x=>x.charCodeAt(0));
  const hex=a=>Array.from(new Uint8Array(a),x=>x.toString(16).padStart(2,'0')).join('');
  const hash=async b=>hex(await crypto.subtle.digest('SHA-256',b));
  let db,identity;
  async function open(){
    if(db)return db;
    db=await new Promise((resolve,reject)=>{const r=indexedDB.open('rozliczenia-private-v2',1);r.onupgradeneeded=()=>r.result.createObjectStore('state');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.onblocked=()=>reject(Error('Zamknij drugą kartę Rozliczeń.'));});
    return db;
  }
  async function read(k){const d=await open();return new Promise((resolve,reject)=>{const r=d.transaction('state').objectStore('state').get(k);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});}
  async function write(k,v){const d=await open();return new Promise((resolve,reject)=>{const tx=d.transaction('state','readwrite');tx.objectStore('state').put(v,k);tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error||Error('Zapis lokalny przerwany.'));});}
  async function getIdentity(){
    if(identity)return identity;
    identity=await read('identity');
    if(!identity){
      const pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},false,['sign','verify']);
      const j=await crypto.subtle.exportKey('jwk',pair.publicKey);
      const jwk={kty:'EC',crv:'P-256',x:j.x,y:j.y};
      const cipher=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
      identity={jwk,id:await hash(enc.encode(JSON.stringify(jwk))),privateKey:pair.privateKey,cipher};
      await write('identity',identity);
    }
    return identity;
  }
  async function load(){
    const x=await read('journal');if(!x)return null;
    const i=await getIdentity();const clear=await crypto.subtle.decrypt({name:'AES-GCM',iv:x.iv},i.cipher,x.data);
    return JSON.parse(dec.decode(clear));
  }
  async function save(value){
    const i=await getIdentity(),iv=crypto.getRandomValues(new Uint8Array(12));
    const data=await crypto.subtle.encrypt({name:'AES-GCM',iv},i.cipher,enc.encode(JSON.stringify(value)));
    await write('journal',{iv,data});
  }
  const backend=()=>{const u=window.ROZLICZENIA_BACKEND;if(!/^https:\/\/[a-z0-9.-]+\.run\.app$/.test(u||''))throw Error('Backend nie został skonfigurowany.');return u;};
  async function signed(path,value){
    const i=await getIdentity(),raw=JSON.stringify(value),ts=String(Date.now()),nonce=url64(crypto.getRandomValues(new Uint8Array(16)));
    const msg=['rozliczenia-v1',path,ts,nonce,await hash(enc.encode(raw))].join('\n');
    const sig=url64(await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},i.privateKey,enc.encode(msg)));
    let r;try{r=await fetch(backend()+path,{method:'POST',headers:{'Content-Type':'application/json','X-Device':i.id,'X-Time':ts,'X-Nonce':nonce,'X-Signature':sig},body:raw,cache:'no-store',signal:AbortSignal.timeout(35000)});}catch(e){const x=Error('Brak połączenia z backendem.');x.transient=true;throw x;}
    const v=await r.json();if(!r.ok){const e=Error(v.error||'Błąd backendu');e.status=r.status;e.transient=r.status>=500||r.status===429;e.reauth=r.status===401;throw e;}return v;
  }
  async function request(url,opts={}){
    const headers=new Headers(opts.headers||{});
    const body=opts.body==null?null:b64(await new Blob([opts.body]).arrayBuffer());
    const r=await signed('/api',{url,method:opts.method||'GET',contentType:headers.get('Content-Type'),ifMatch:headers.get('If-Match'),body});
    if(r.status<200||r.status>=300){const e=Error('Google API: HTTP '+r.status);e.status=r.status;e.transient=r.status>=500||r.status===429;e.reauth=r.status===401;throw e;}
    return r.status===204?{}:JSON.parse(r.text);
  }
  async function pairStart(setupCode){const i=await getIdentity();const p=await signed('/pair/start',{jwk:i.jwk,setupCode});await write('pairState',{state:p.state,startedAt:Date.now()});return p.url;}
  async function pairStatus(){const saved=await read('pairState'),state=typeof saved==='string'?saved:saved?.state;if(!state)throw Error('Nie ma oczekującego parowania.');if(saved?.startedAt&&Date.now()-saved.startedAt>=10*60e3){const latest=await read('pairState'),latestState=typeof latest==='string'?latest:latest?.state;if(latestState===state)await write('pairState',null);const e=Error('Czas parowania minął.');e.status=410;throw e;}const p=await signed('/pair/status',{state});if(p.status==='paired'||p.status==='failed'||p.status==='cancelled'){const latest=await read('pairState'),latestState=typeof latest==='string'?latest:latest?.state;if(latestState===state)await write('pairState',null);}return p;}
  async function clearPair(){await write('pairState',null);}
  async function pairFinish(code){const saved=await read('pairState'),state=typeof saved==='string'?saved:saved?.state;if(!state)throw Error('Najpierw rozpocznij parowanie.');await signed('/pair/finish',{state,code:code.trim()});await write('pairState',null);}
  window.RozliczeniaSession={load,save,request,pairStart,pairStatus,clearPair,pairFinish,read,write,getIdentity};
})();
