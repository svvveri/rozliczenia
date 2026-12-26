import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { register } from 'node:module';
import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto';

const docs = new Map();
let tokenResponse, userinfoResponse, tokenBody, failCompleteAck = false;
let server;
const snapshot = id => ({ exists: docs.has(id), data: () => structuredClone(docs.get(id)) });
const mergeUpdate = (id, value) => {
  if (!docs.has(id)) throw Error('Missing test document');
  docs.set(id, { ...docs.get(id), ...structuredClone(value) });
};
globalThis.TestFirestore = class {
  collection() {
    return { doc: id => ({
      id,
      get: async () => snapshot(id),
      create: async value => { if (docs.has(id)) throw Error('Exists'); docs.set(id, structuredClone(value)); },
      update: async value => {
        mergeUpdate(id, value);
        if (id.startsWith('pair-') && value.phase === 'complete' && failCompleteAck) {
          failCompleteAck = false;
          throw Error('Simulated lost Firestore acknowledgement');
        }
      },
    }) };
  }
  async runTransaction(fn) {
    const writes = [];
    const result = await fn({
      get: async ref => snapshot(ref.id),
      update: (ref, value) => writes.push(() => mergeUpdate(ref.id, value)),
      set: (ref, value) => writes.push(() => docs.set(ref.id, structuredClone(value))),
      delete: ref => writes.push(() => docs.delete(ref.id)),
    });
    for (const write of writes) write();
    return result;
  }
};

const firestoreStub = 'data:text/javascript,' + encodeURIComponent('export const Firestore=globalThis.TestFirestore;');
register('data:text/javascript,' + encodeURIComponent(
  `export async function resolve(specifier,context,next){return specifier==='@google-cloud/firestore'?{url:${JSON.stringify(firestoreStub)},shortCircuit:true}:next(specifier,context);}`
));
Object.assign(process.env, {
  GOOGLE_CLIENT_ID: 'test-client', GOOGLE_CLIENT_SECRET: 'SECRET_SENTINEL', OWNER_EMAIL: 'owner@example.test',
  PAIRING_CODE: 'test-only-pairing-code-123456', ENCRYPTION_KEY: randomBytes(32).toString('base64'),
  BASE_URL: 'https://test.run.app', PORT: '0',
});
globalThis.fetch = async (url, options) => {
  if (String(url) === 'https://oauth2.googleapis.com/token') {
    tokenBody = new URLSearchParams(options.body);
    return Response.json(tokenResponse.body, { status: tokenResponse.status });
  }
  if (String(url) === 'https://openidconnect.googleapis.com/v1/userinfo')
    return Response.json(userinfoResponse.body, { status: userinfoResponse.status });
  throw Error('Unexpected outbound request in callback test');
};

const createServer = http.createServer;
http.createServer = handler => (server = createServer(handler));
await import('./server.mjs');
http.createServer = createServer;
if (!server.listening) await once(server, 'listening');
after(() => new Promise(resolve => server.close(resolve)));
beforeEach(() => { docs.clear(); tokenBody = undefined; tokenResponse = undefined; userinfoResponse = undefined; failCompleteAck = false; });

const sha = value => createHash('sha256').update(value).digest('hex');
const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const exported = publicKey.export({ format: 'jwk' });
const jwk = { kty: 'EC', crv: 'P-256', x: exported.x, y: exported.y };
const device = sha(JSON.stringify(jwk));
async function call(method, path, headers = {}, body) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: server.address().port, method, path, headers, agent: false }, async res => {
      let text = '';
      try { for await (const chunk of res) text += chunk; resolve({ status: res.statusCode, text }); }
      catch (error) { reject(error); }
    });
    req.on('error', reject); req.end(body);
  });
}
async function signedPost(path, value) {
  const raw = JSON.stringify(value), timestamp = String(Date.now()), nonce = randomBytes(16).toString('base64url');
  const message = ['rozliczenia-v1', path, timestamp, nonce, sha(raw)].join('\n');
  const signature = sign('sha256', Buffer.from(message), { key: privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url');
  const response = await call('POST', path, {
    Origin: 'https://svvveri.github.io', 'Content-Type': 'application/json', 'X-Device': device,
    'X-Time': timestamp, 'X-Nonce': nonce, 'X-Signature': signature,
  }, raw);
  return { status: response.status, body: JSON.parse(response.text) };
}
async function begin() {
  const started = await signedPost('/pair/start', { jwk, setupCode: process.env.PAIRING_CODE });
  assert.equal(started.status, 200);
  const state = started.body.state, authUrl = new URL(started.body.url), docId = 'pair-' + sha(state);
  return { state, challenge: authUrl.searchParams.get('code_challenge'), doc: () => docs.get(docId), callback: query => call('GET', '/oauth/callback?' + new URLSearchParams({ state, ...query })) };
}
const tokenOk = scope => ({ status: 200, body: { access_token: 'ACCESS_SENTINEL', refresh_token: 'REFRESH_SENTINEL', scope } });
const allScopes = ['https://www.googleapis.com/auth/drive.file', 'https://www.googleapis.com/auth/calendar.calendarlist.readonly', 'https://www.googleapis.com/auth/calendar.events.owned', 'https://www.googleapis.com/auth/calendar.events.readonly'];

test('successful callback renders code inside scope and completes Firestore state', async () => {
  const p = await begin();
  tokenResponse = tokenOk([...allScopes, 'openid', 'email'].join(' '));
  userinfoResponse = { status: 200, body: { sub: 'owner-sub', email: 'owner@example.test', email_verified: true } };
  const response = await p.callback({ code: 'CODE_SENTINEL' });
  assert.equal(response.status, 200);
  assert.match(response.text, /Google połączony/);
  assert.equal(p.doc().phase, 'complete');
  const code = response.text.match(/<pre[^>]*>([^<]+)<\/pre>/)?.[1];
  assert.ok(code);
  assert.equal(sha(code), p.doc().codeHash);
  const verifier = tokenBody.get('code_verifier');
  assert.equal(createHash('sha256').update(verifier).digest('base64url'), p.challenge);
  assert.equal((await p.callback({ code: 'CODE_SENTINEL' })).status, 400);
  assert.equal(p.doc().phase, 'complete');
});

for (const [provided, expected] of [['invalid_client', 'invalid_client'], ['UNRECOGNIZED_SENTINEL', 'unrecognized']]) {
  test(`token failure exposes only allowlisted diagnostic ${expected}`, async () => {
    const p = await begin();
    tokenResponse = { status: 401, body: { error: provided, error_description: 'DESCRIPTION_SENTINEL' } };
    const response = await p.callback({ code: 'CODE_SENTINEL' });
    assert.equal(response.status, 503);
    assert.deepEqual(JSON.parse(response.text), { error: 'Google authorization unavailable', oauthError: expected });
    assert.equal(p.doc().phase, 'failed');
    assert.equal(p.doc().failure, expected);
    for (const secret of ['DESCRIPTION_SENTINEL', 'UNRECOGNIZED_SENTINEL', 'CODE_SENTINEL', 'SECRET_SENTINEL', 'ACCESS_SENTINEL', 'REFRESH_SENTINEL', p.state, tokenBody.get('code_verifier')])
      assert.ok(!response.text.includes(secret));
    assert.deepEqual((await signedPost('/pair/status', { state: p.state })).body, { status: 'failed', reason: expected });
  });
}

test('userinfo outage is not diagnosed as owner mismatch', async () => {
  const p = await begin();
  tokenResponse = tokenOk([...allScopes, 'openid', 'email'].join(' '));
  userinfoResponse = { status: 500, body: { error: 'server_error' } };
  const response = await p.callback({ code: 'CODE_SENTINEL' });
  assert.deepEqual(JSON.parse(response.text), { error: 'Google authorization unavailable', oauthError: 'userinfo_unavailable' });
  assert.equal(p.doc().failure, 'userinfo_unavailable');
});

test('missing auth code is rejected before token exchange', async () => {
  const p = await begin();
  tokenResponse = { status: 200, body: {} };
  const response = await p.callback({});
  assert.equal(response.status, 200);
  assert.equal(p.doc().phase, 'failed');
  assert.equal(p.doc().failure, 'missing_code');
  assert.equal(tokenBody, undefined);
});

test('ambiguous Firestore completion acknowledgement never downgrades complete', async () => {
  const p = await begin();
  tokenResponse = tokenOk([...allScopes, 'openid', 'email'].join(' '));
  userinfoResponse = { status: 200, body: { sub: 'owner-sub', email: 'owner@example.test', email_verified: true } };
  failCompleteAck = true;
  const response = await p.callback({ code: 'CODE_SENTINEL' });
  assert.equal(response.status, 503);
  assert.equal(p.doc().phase, 'complete');
  assert.deepEqual((await signedPost('/pair/status', { state: p.state })).body, { status: 'paired' });
});
