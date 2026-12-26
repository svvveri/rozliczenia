const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');

const state = 'attempt-state-with-enough-entropy';
const pairRef = 'pair-' + createHash('sha256').update(state).digest('hex');
const ownerRef = 'owner', deviceRef = 'device-device1';
const hash = value => createHash('sha256').update(value).digest('hex');
const deviceId = jwk => jwk.id;
const fail = (status, message) => { const error = new Error(message); error.status = status; throw error; };

function fakeTransaction(seed = []) {
  const docs = new Map(seed), writes = [];
  return {
    docs, writes,
    async get(ref) { const value = docs.get(ref); return { exists: value !== undefined, data: () => value }; },
    set(ref, value) { docs.set(ref, value); writes.push(['set', ref, value]); },
    update(ref, value) { docs.set(ref, { ...docs.get(ref), ...value }); writes.push(['update', ref, value]); },
  };
}
const args = (tx, d, statusNonces, override = {}) => ({
  tx, pairRef, ownerRef, deviceRef, id: 'device1', state, d, now: 1000, statusNonces,
  hash, deviceId, fail, unseal: value => JSON.parse(value), ...override,
});

async function run() {
  const { finalizeOrReadPairingReceipt } = await import('./backend/pairing-core.mjs');
  const tx = fakeTransaction();
  const grant = JSON.stringify({ sub: 'owner-sub', refresh: 'never-store-in-receipt' });
  const first = await finalizeOrReadPairingReceipt(tx, args(tx, { phase: 'complete', id: 'device1', jwk: { id: 'device1' }, grant }, [{ n: 'first-nonce', t: 1000 }]));
  assert.equal(first.finalized, true);
  assert.equal(tx.docs.get(ownerRef).grant, grant);
  const receipt = tx.docs.get(pairRef);
  assert.equal(receipt.phase, 'paired');
  assert.equal(receipt.stateHash, hash(state));
  assert.equal(receipt.expires, 601000);
  assert.equal(JSON.stringify(receipt).includes('never-store-in-receipt'), false, 'receipt must not contain grant material');
  assert.equal(tx.writes.filter(([kind, ref]) => kind === 'set' && ref === ownerRef).length, 1);

  const retry = await finalizeOrReadPairingReceipt(tx, args(tx, tx.docs.get(pairRef), [{ n: 'fresh-retry-nonce', t: 2000 }]));
  assert.equal(retry.finalized, false, 'retry must read receipt, not finalize again');
  assert.deepEqual(tx.docs.get(pairRef).statusNonces, [{ n: 'fresh-retry-nonce', t: 2000 }]);
  assert.equal(tx.writes.filter(([kind, ref]) => kind === 'set' && ref === ownerRef).length, 1, 'retry must not rewrite owner grant');
  assert.equal(tx.writes.filter(([kind, ref]) => kind === 'set' && ref === deviceRef).length, 1, 'retry must not re-register device');

  await assert.rejects(finalizeOrReadPairingReceipt(tx, args(tx, tx.docs.get(pairRef), [{ n: 'other-state-nonce', t: 3000 }], { state: state + '-tampered' })), e => e.status === 403);
  tx.docs.set(deviceRef, { ...tx.docs.get(deviceRef), revoked: true });
  await assert.rejects(finalizeOrReadPairingReceipt(tx, args(tx, tx.docs.get(pairRef), [{ n: 'revoked-device-nonce', t: 4000 }])), e => e.status === 403);
  console.log('PASS pairing receipt: lost response retry, no grant rewrite, state binding, revoked device');
}

run().catch(error => { console.error(error); process.exitCode = 1; });
