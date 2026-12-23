(function(root,factory){
  const api=factory();
  if (typeof module==='object' && module.exports) module.exports=api;
  else root.RozliczeniaCore=api;
})(globalThis,function(){
  'use strict';
  const collections = new Set(['clients','labels','trash','feedback','settings']);
  const clone = x => JSON.parse(JSON.stringify(x));
  const validId = x => typeof x==='string' && /^[A-Za-z0-9_-]{1,128}$/.test(x);
  const own = i => i && (i.producer==null || i.producer==='veri');
  const obj = x => x && typeof x==='object' && !Array.isArray(x);
  const key=(c,id)=>c+'/'+id;
  function validateRecord(c,id,d){
    if (!collections.has(c)||!validId(id)||!obj(d)) throw Error('Nieprawidłowy dokument.');
    if(c!=='settings'&&d.id!==id) throw Error('Niezgodny identyfikator dokumentu.');
    if(c==='clients'&&(!Array.isArray(d.items)||!d.items.every(own))) throw Error('Nieprawidłowe pozycje klienta lub obcy profil.');
    if(c==='trash'&&(!['item','client','label'].includes(d.type)||!obj(d.data)||(d.type==='item'&&!own(d.data))||(d.type==='client'&&(!Array.isArray(d.data.items)||!d.data.items.every(own))))) throw Error('Nieprawidłowy kosz.');
    if(c==='feedback'&&d.profile!=='veri') throw Error('Obcy profil.');
    if(c==='settings'&&!['rates','night','prefs'].includes(id)) throw Error('Nieznane ustawienie.');
  }
  function toMap(documents){
    if(!Array.isArray(documents)) throw Error('Brak dokumentów.');
    const m=new Map();
    for(const d of documents){
      validateRecord(d.collection,d.id,d.data);
      const k=key(d.collection,d.id);
      if(m.has(k)) throw Error('Powielony dokument.');
      m.set(k,clone(d));
    }
    const ids=new Set();
    for(const {collection,data} of m.values()) if(collection==='clients'){
      if(data.labelId&&!m.has(key('labels',data.labelId))) throw Error('Brak powiązanej wytwórni.');
      for(const i of data.items){
        if(!validId(i.id)||ids.has(i.id)) throw Error('Powielona lub błędna pozycja klienta.');
        ids.add(i.id);
      }
    }
    return m;
  }
  function asDocs(m){return [...m.values()].sort((a,b)=>key(a.collection,a.id).localeCompare(key(b.collection,b.id))).map(clone);}
  function apply(m,ops){
    const c=new Map(m);
    for(const op of ops){
      const k=key(op.collection,op.id);
      if(!collections.has(op.collection)||!validId(op.id)) throw Error('Nieprawidłowy klucz.');
      if(op.kind==='delete') c.delete(k);
      else {validateRecord(op.collection,op.id,op.data); c.set(k,{collection:op.collection,id:op.id,data:clone(op.data)});}
    }
    return toMap(asDocs(c));
  }
  function head(files){
    if(!files.length)return null;
    const revisions=new Map(), parents=new Set();
    for(const f of files){
      const p=f.appProperties||{};
      if(!validId(p.revision)||!(p.parent==='root'||validId(p.parent))||revisions.has(p.revision))throw Error('Nieprawidłowa lub podwójna wersja na Dysku.');
      revisions.set(p.revision,f);
      if(p.parent!=='root')parents.add(p.parent);
    }
    for(const p of parents)if(!revisions.has(p))throw Error('Brak wcześniejszej wersji. Nie zapisuję.');
    const heads=[...revisions.keys()].filter(r=>!parents.has(r));
    if(heads.length!==1)throw Error('Konflikt wersji lub uszkodzona historia. Nie nadpisuję żadnych danych.');
    let current=heads[0],visited=new Set();
    while(current!=='root'){
      if(visited.has(current)||!revisions.has(current))throw Error('Nieprawidłowa historia.');
      visited.add(current);current=revisions.get(current).appProperties.parent;
    }
    if(visited.size!==files.length)throw Error('Rozbieżna historia. Nie nadpisuję danych.');
    return revisions.get(heads[0]);
  }
  function snapshot(documents,revision,parent){
    return {format:'rozliczenia-drive-v1',revision,parent,createdAt:new Date().toISOString(),documents:asDocs(toMap(documents))};
  }
  return {collections,clone,key,validId,toMap,asDocs,apply,head,snapshot};
});
