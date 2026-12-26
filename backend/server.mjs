import http from 'node:http';
import {randomBytes,createHash,createCipheriv,createDecipheriv,createPublicKey,verify,timingSafeEqual} from 'node:crypto';
import {Firestore} from '@google-cloud/firestore';
import {finalizeOrReadPairingReceipt} from './pairing-core.mjs';
const {GOOGLE_CLIENT_ID,GOOGLE_CLIENT_SECRET,OWNER_EMAIL,PAIRING_CODE,ENCRYPTION_KEY,BASE_URL}=process.env;
const origin='https://svvveri.github.io', app=origin+'/rozliczenia/';
const scopes=['openid','email','https://www.googleapis.com/auth/drive.file','https://www.googleapis.com/auth/calendar.calendarlist.readonly','https://www.googleapis.com/auth/calendar.events.owned','https://www.googleapis.com/auth/calendar.events.readonly'];
const key=Buffer.from(ENCRYPTION_KEY||'','base64');
const b64=b=>Buffer.from(b).toString('base64url');
const rand=()=>b64(randomBytes(32));
const hash=x=>createHash('sha256').update(x).digest('hex');
const OAUTH_ERRORS=new Set(['access_denied','invalid_request','invalid_client','invalid_grant','unauthorized_client','unsupported_grant_type','invalid_scope','server_error','temporarily_unavailable']);
const oauthErrorEnum=x=>typeof x==='string'&&OAUTH_ERRORS.has(x)?x:'unrecognized';
const CALLBACK_DIAGNOSTICS=new Set([...OAUTH_ERRORS,'unrecognized','network_error','userinfo_unavailable']);
const eq=(a,b)=>{const x=Buffer.from(String(a||'')),y=Buffer.from(String(b||''));return x.length===y.length&&timingSafeEqual(x,y);};
if(!GOOGLE_CLIENT_ID||!GOOGLE_CLIENT_SECRET||!OWNER_EMAIL||!PAIRING_CODE||PAIRING_CODE.length<20||key.length!==32||!/^https:\/\/[a-z0-9.-]+\.run\.app$/.test(BASE_URL||''))throw Error('Missing backend configuration');
const db=new Firestore(), col=db.collection('rozliczenia-auth-v1'), owner=col.doc('owner');
const redirect=BASE_URL+'/oauth/callback';
const seal=value=>{const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',key,iv);const body=Buffer.concat([c.update(JSON.stringify(value)),c.final()]);return [iv,c.getAuthTag(),body].map(b64).join('.');};
function unseal(s){const [iv,tag,body]=s.split('.').map(x=>Buffer.from(x,'base64url'));const d=createDecipheriv('aes-256-gcm',key,iv);d.setAuthTag(tag);return JSON.parse(Buffer.concat([d.update(body),d.final()]).toString());}
class Fault extends Error{constructor(status,message,diagnostic){super(message);this.status=status;this.diagnostic=diagnostic;}}
const fail=(s,m,diagnostic)=>{throw new Fault(s,m,diagnostic);};
const noStore={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};
function send(res,status,value,extra={}){res.writeHead(status,{...noStore,'Content-Type':'application/json; charset=utf-8',...extra});res.end(JSON.stringify(value));}
function cors(req){return req.headers.origin===origin?{'Access-Control-Allow-Origin':origin,'Vary':'Origin','Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'Content-Type,X-Device,X-Time,X-Nonce,X-Signature'}:{};}
async function json(req){let bytes=0,parts=[];for await(const chunk of req){bytes+=chunk.length;if(bytes>12*1024*1024)fail(413,'Request too large');parts.push(chunk);}const raw=Buffer.concat(parts);let value;try{value=JSON.parse(raw);}catch{fail(400,'Invalid JSON');}return {raw,value};}
function publicKey(j){if(j?.kty!=='EC'||j.crv!=='P-256'||!/^[-_A-Za-z0-9]{43}$/.test(j.x||'')||!/^[-_A-Za-z0-9]{43}$/.test(j.y||'')||j.d)fail(400,'Invalid key');return {kty:'EC',crv:'P-256',x:j.x,y:j.y};}
function deviceId(j){return hash(JSON.stringify(publicKey(j)));}
function signed(req,path,raw,j){
  const ts=String(req.headers['x-time']||''),nonce=String(req.headers['x-nonce']||''),sig=String(req.headers['x-signature']||'');
  if(!/^\d{13}$/.test(ts)||Math.abs(Date.now()-Number(ts))>90000||!/^[-_A-Za-z0-9]{22}$/.test(nonce)||!/^[-_A-Za-z0-9]{86}$/.test(sig))fail(401,'Expired device proof');
  const msg=['rozliczenia-v1',path,ts,nonce,hash(raw)].join('\n');
  if(!verify('sha256',Buffer.from(msg),{key:createPublicKey({key:publicKey(j),format:'jwk'}),dsaEncoding:'ieee-p1363'},Buffer.from(sig,'base64url')))fail(401,'Invalid device proof');
  return nonce;
}
const pairRef=state=>{if(!/^[-_A-Za-z0-9]{43}$/.test(state||''))fail(400,'Invalid pairing');return col.doc('pair-'+hash(state));};
const devRef=id=>{if(!/^[a-f0-9]{64}$/.test(id||''))fail(401,'Invalid device');return col.doc('device-'+id);};
async function authorize(req,path,raw){
  const id=String(req.headers['x-device']||''),ref=devRef(id);
  await db.runTransaction(async tx=>{const snap=await tx.get(ref);if(!snap.exists)fail(401,'Pair device again');const d=snap.data();if(d.revoked)fail(401,'Device revoked');const nonce=signed(req,path,raw,d.jwk);const now=Date.now(),nonces=(d.nonces||[]).filter(n=>n.t>now-180000);if(nonces.some(n=>n.n===nonce))fail(401,'Repeated device proof');if(nonces.length>=180)fail(429,'Too many requests');nonces.push({n:nonce,t:now});tx.update(ref,{nonces});});
}
async function tokenRequest(params){
  let r;
  try{r=await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:GOOGLE_CLIENT_ID,client_secret:GOOGLE_CLIENT_SECRET,...params}),signal:AbortSignal.timeout(20000)});}
  catch{fail(503,'Google authorization unavailable','network_error');}
  let x;try{x=await r.json();}catch{}
  if(!r.ok||!x?.access_token){const oauthError=oauthErrorEnum(x?.error);fail(oauthError==='invalid_grant'?401:503,'Google authorization unavailable',oauthError);}
  return x;
}
let access=null,refreshFlight=null;
async function accessToken(force=false){
  if(!force&&access&&Date.now()<access.expires)return access.token;
  if(refreshFlight)return refreshFlight;
  refreshFlight=(async()=>{const s=await owner.get();if(!s.exists)fail(401,'Pair Google account');const g=unseal(s.data().grant);const t=await tokenRequest({grant_type:'refresh_token',refresh_token:g.refresh});
    if(t.refresh_token&&t.refresh_token!==g.refresh)await owner.update({grant:seal({...g,refresh:t.refresh_token})});
    access={token:t.access_token,expires:Date.now()+Math.max(1,Number(t.expires_in)-60)*1000};return access.token;
  })();try{return await refreshFlight;}finally{refreshFlight=null;}
}
async function pairStart(req,body,raw){
  const j=publicKey(body.jwk),id=deviceId(j);if(req.headers['x-device']!==id||!eq(body.setupCode,PAIRING_CODE))fail(403,'Invalid pairing setup code');
  signed(req,'/pair/start',raw,j);
  const state=rand(),verifier=rand(),challenge=b64(createHash('sha256').update(verifier).digest());
  await pairRef(state).create({jwk:j,id,verifier,expires:Date.now()+10*60e3,phase:'started'});
  const u=new URL('https://accounts.google.com/o/oauth2/v2/auth');
  u.search=new URLSearchParams({client_id:GOOGLE_CLIENT_ID,redirect_uri:redirect,response_type:'code',scope:scopes.join(' '),access_type:'offline',prompt:'consent',state,code_challenge:challenge,code_challenge_method:'S256',login_hint:OWNER_EMAIL}).toString();
  return {state,url:u.href};
}
async function pairStatus(req,body,raw){
  const ref=pairRef(body.state),id=String(req.headers['x-device']||'');
  const result=await db.runTransaction(async tx=>{
    const snap=await tx.get(ref),d=snap.data();
    if(!d||d.id!==id)fail(403,'Invalid or expired pairing');
    if(d.expires<Date.now())fail(410,'Pairing expired. Start again with the setup code.');
    const nonce=signed(req,'/pair/status',raw,d.jwk),now=Date.now();
    const nonces=(d.statusNonces||[]).filter(n=>n.t>now-180000);
    if(nonces.some(n=>n.n===nonce))fail(401,'Repeated device proof');
    if(nonces.length>=180)fail(429,'Too many pairing checks');
    nonces.push({n:nonce,t:now});
    if(d.phase==='started'||d.phase==='exchanging'){
      tx.update(ref,{statusNonces:nonces});
      return {status:'pending'};
    }
    if(d.phase==='cancelled'){
      tx.delete(ref);
      return {status:'cancelled'};
    }
    if(d.phase==='failed'){
      tx.delete(ref);
      return {status:'failed',reason:d.failure||'oauth_unavailable'};
    }
    return finalizeOrReadPairingReceipt(tx,{pairRef:ref,ownerRef:owner,deviceRef:devRef(id),id,state:body.state,d,now,statusNonces:nonces,hash,deviceId,unseal,fail});
  });
  if(result.status==='paired')access=null;
  return {status:result.status,...(result.reason?{reason:result.reason}:{})};
}
async function oauthCallback(u,res){
  const state=u.searchParams.get('state'),ref=pairRef(state);
  const d=await db.runTransaction(async tx=>{
    const s=await tx.get(ref),p=s.data();if(!p||p.expires<Date.now()||p.phase!=='started')fail(400,'Pairing expired');
    const providerError=u.searchParams.get('error');
    if(providerError){const diagnostic=oauthErrorEnum(providerError),cancelled=diagnostic==='access_denied';tx.update(ref,{phase:cancelled?'cancelled':'failed',failure:diagnostic});return null;}
    if(!u.searchParams.get('code')){tx.update(ref,{phase:'failed',failure:'missing_code'});return null;}
    tx.update(ref,{phase:'exchanging'});return p;
  });
  if(!d){res.writeHead(200,{...noStore,'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'"});return res.end('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Rozliczenia</title><body style="font:18px system-ui;padding:24px"><h1>Połączenie nie zostało zakończone</h1><p>Wróć do aplikacji Rozliczenia. Możesz bezpiecznie spróbować ponownie.</p><p><a href="'+app+'?pair=resume">Wróć do Rozliczeń</a></p></body>');}
  let failure='oauth_unavailable',t,who,code,grant;
  try{
    t=await tokenRequest({grant_type:'authorization_code',code:u.searchParams.get('code'),redirect_uri:redirect,code_verifier:d.verifier});
    if(!t.refresh_token||!scopes.filter(s=>s.startsWith('https://www.googleapis.com/auth/')).every(s=>String(t.scope||'').split(' ').includes(s))){failure='missing_permissions';fail(403,'All permissions and offline authorization required');}
    let r;try{r=await fetch('https://openidconnect.googleapis.com/v1/userinfo',{headers:{Authorization:'Bearer '+t.access_token},signal:AbortSignal.timeout(20000)});}catch{failure='oauth_unavailable';fail(503,'Google authorization unavailable','userinfo_unavailable');}
    if(!r.ok){failure='oauth_unavailable';fail(503,'Google authorization unavailable','userinfo_unavailable');}
    try{who=await r.json();}catch{failure='oauth_unavailable';fail(503,'Google authorization unavailable','userinfo_unavailable');}
    if(who.email_verified!==true||String(who.email).toLowerCase()!==OWNER_EMAIL.toLowerCase()||!who.sub){failure='owner_mismatch';fail(403,'Only the owner may pair');}
    code=b64(randomBytes(18));grant=seal({refresh:t.refresh_token,sub:who.sub});
  }catch(e){
    if(e instanceof Fault&&CALLBACK_DIAGNOSTICS.has(e.diagnostic))failure=e.diagnostic;
    try{const latest=await ref.get();if(latest.data()?.phase==='exchanging')await ref.update({phase:'failed',failure});}catch{}
    throw e;
  }
  try{await ref.update({phase:'complete',codeHash:hash(code),grant,verifier:'',expires:Date.now()+10*60e3});}
  catch(e){
    // A failed acknowledgement may follow a committed write; never overwrite complete.
    try{const latest=await ref.get();if(latest.data()?.phase==='exchanging')await ref.update({phase:'failed',failure:'storage_failure'});}catch{}
    throw e;
  }
  res.writeHead(200,{...noStore,'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'"});
  res.end('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Rozliczenia</title><body style="font:18px system-ui;padding:24px"><h1>Google połączony</h1><p>Wróć do aplikacji Rozliczenia na tym samym urządzeniu. Połączenie dokończy się automatycznie.</p><p><a href="'+app+'?pair=resume">Wróć do Rozliczeń</a></p><details><summary>Stara wersja aplikacji nie aktualizuje się?</summary><p>Ta jednorazowa zgodność jest potrzebna tylko dla wersji, która prosi o kod po zgodzie Google:</p><pre style="font-size:20px;white-space:pre-wrap">'+code+'</pre></details></body>');
}
async function pairFinish(req,body,raw){
  const ref=pairRef(body.state);
  await db.runTransaction(async tx=>{const s=await tx.get(ref),d=s.data();if(!d||d.phase!=='complete'||d.expires<Date.now()||!eq(hash(String(body.code||'')),d.codeHash)||req.headers['x-device']!==d.id)fail(403,'Invalid or expired pairing');
    signed(req,'/pair/finish',raw,d.jwk);const previous=await tx.get(owner);const next=unseal(d.grant);if(previous.exists&&unseal(previous.data().grant).sub!==next.sub)fail(403,'Different Google identity');
    tx.set(owner,{grant:d.grant});tx.set(devRef(d.id),{jwk:d.jwk,nonces:[],revoked:false,pairedAt:Date.now()});tx.delete(ref);
  });access=null;return {ok:true};
}
function allowedTarget(target,method){
  const u=new URL(target);
  if(u.protocol!=='https:'||u.hostname!=='www.googleapis.com'||u.port||u.username||u.password||u.hash)fail(400,'Forbidden Google target');
  const p=u.pathname;
  if(method==='GET'&&(/^\/drive\/v3\/files(?:\/[A-Za-z0-9_-]+)?$/.test(p)||p==='/drive/v3/files/generateIds'))return u;
  if(method==='POST'&&p==='/upload/drive/v3/files'&&u.searchParams.get('uploadType')==='multipart')return u;
  if(method==='GET'&&p==='/calendar/v3/users/me/calendarList')return u;
  if(/^\/calendar\/v3\/calendars\/[^/]+\/events(?:\/[^/]+(?:\/move)?)?$/.test(p)&&['GET','POST','PATCH','DELETE'].includes(method))return u;
  fail(400,'Forbidden Google operation');
}
async function proxy(body){
  const method=String(body.method||'GET'),u=allowedTarget(body.url,method);
  const headers={};if(body.contentType){if(!/^(application\/json|multipart\/related; boundary=[A-Za-z0-9-]+)$/.test(body.contentType))fail(400,'Invalid content type');headers['Content-Type']=body.contentType;}
  if(body.ifMatch)headers['If-Match']=String(body.ifMatch);
  const payload=body.body==null?undefined:Buffer.from(body.body,'base64');
  if(payload?.length>8*1024*1024)fail(413,'Data too large');
  const run=async force=>fetch(u,{method,headers:{...headers,Authorization:'Bearer '+await accessToken(force)},body:payload,redirect:'error',signal:AbortSignal.timeout(25000)});
  let r=await run(false);if(r.status===401)r=await run(true); // Google explicitly rejected the first request
  const txt=await r.text();return {status:r.status,text:txt};
}
http.createServer(async(req,res)=>{
  const u=new URL(req.url,'http://localhost'),path=u.pathname,c=cors(req);
  try{
    if(req.method==='GET'&&path==='/health')return send(res,200,{ok:true});
    if(req.method==='GET'&&path==='/oauth/callback')return await oauthCallback(u,res);
    if(req.headers.origin!==origin)fail(403,'Origin denied');
    if(req.method==='OPTIONS'){res.writeHead(204,{...noStore,...c});return res.end();}
    if(req.method!=='POST')fail(405,'Method denied');
    const {value,raw}=await json(req);
    if(path==='/pair/start')return send(res,200,await pairStart(req,value,raw),c);
    if(path==='/pair/status')return send(res,200,await pairStatus(req,value,raw),c);
    if(path==='/pair/finish')return send(res,200,await pairFinish(req,value,raw),c);
    if(path==='/api'){await authorize(req,path,raw);return send(res,200,await proxy(value),c);}
    fail(404,'Unknown endpoint');
  }catch(e){
    if(!res.headersSent){
      if(e instanceof Fault){const payload={error:e.message};if(e.diagnostic)payload.oauthError=e.diagnostic;send(res,e.status,payload,c);}
      else send(res,503,{error:'Service temporarily unavailable'},c);
    }else res.end();
  }
}).listen(Number(process.env.PORT||8080),'0.0.0.0');
