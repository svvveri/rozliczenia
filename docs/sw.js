const CACHE='rozliczenia-static-v2-1';
const ASSETS=['./','./index.html','./config.js','./backend-config.js','./drive-core.js','./calendar-adapter.js','./session-store.js','./offline-core.js','./drive-adapter.js','./durable-drive.js','./app.js','./register-offline.js','./drive.css','./manifest.webmanifest','./icon-192.png','./icon-512.png'];
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS))));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('rozliczenia-static-')&&k!==CACHE).map(k=>caches.delete(k))))));
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET'||new URL(e.request.url).origin!==self.location.origin)return;
  const u=new URL(e.request.url);if(!u.pathname.startsWith(new URL(self.registration.scope).pathname))return;
  const clean=new URL(u);clean.search='';clean.hash='';
  if(e.request.mode==='navigate'){e.respondWith(fetch(e.request).catch(()=>caches.match('./index.html')));return;}
  if(ASSETS.some(x=>new URL(x,self.registration.scope).href===clean.href))e.respondWith(fetch(e.request).catch(()=>caches.match(clean.href)));
});
