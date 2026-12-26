const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.join(__dirname, 'docs');
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webmanifest': 'application/manifest+json', '.png': 'image/png' };
const staticServer = http.createServer((req, res) => {
  const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  if (!pathname.startsWith('/rozliczenia/')) { res.writeHead(404).end(); return; }
  const file = path.resolve(root, '.' + pathname.slice('/rozliczenia'.length));
  if (!file.startsWith(root + path.sep) && file !== root) { res.writeHead(403).end(); return; }
  const target = pathname.endsWith('/') ? path.join(file, 'index.html') : file;
  fs.readFile(target, (error, body) => {
    if (error) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'Content-Type': mime[path.extname(target)] || 'application/octet-stream' }); res.end(body);
  });
});

async function runScenario(mode) {
  const server = await new Promise(resolve => { staticServer.listen(0, '127.0.0.1', () => resolve(staticServer)); });
  const port = server.address().port;
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium', args: ['--no-sandbox'] });
  const context = await browser.newContext({ serviceWorkers: 'block' });
  let paired = false, starts = 0, checks = 0, apiBeforePair = 0, deviceAtStart, stateAtStart, priorNonce, finalizeCount = 0;
  const requests = [];
  const page = await context.newPage();
  const json = (route, options = {}) => route.fulfill({ ...options, headers: { 'Access-Control-Allow-Origin': `http://127.0.0.1:${port}`, 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type,X-Device,X-Time,X-Nonce,X-Signature', ...options.headers } });
  await page.route(/\.run\.app\//, async route => {
    const request = route.request(), url = new URL(request.url()), body = request.postDataJSON?.() || {};
    if (request.method() === 'OPTIONS') return json(route, { status: 204 });
    if (url.pathname === '/pair/start') {
      starts++; deviceAtStart = request.headers()['x-device']; stateAtStart = body.state;
      const state = starts.toString(36).toUpperCase() + 'A'.repeat(42); stateAtStart = state;
      return json(route, { json: { state, url: 'https://accounts.google.com/o/oauth2/v2/auth?state=' + state } });
    }
    if (url.pathname === '/pair/status') {
      checks++;
      assert.equal(body.state, stateAtStart, 'status check must use the saved attempt');
      assert.equal(request.headers()['x-device'], deviceAtStart, 'same signed device must resume pairing');
      assert.notEqual(request.headers()['x-nonce'], priorNonce, 'each retry must use a fresh nonce');
      priorNonce = request.headers()['x-nonce'];
      if (mode === 'foreign') return json(route, { status: 403, json: { error: 'Invalid or expired pairing' } });
      if (mode === 'expired') return json(route, { status: 410, json: { error: 'Pairing expired. Start again with the setup code.' } });
      if (mode === 'oauthFailure') return json(route, { json: { status: 'failed', reason: 'invalid_client' } });
      if (mode === 'resume' && checks === 1) return json(route, { json: { status: 'pending' } });
      if (mode === 'restart' && starts === 1) return json(route, { json: { status: 'pending' } });
      if (checks === 1 && mode === 'success') return json(route, { json: { status: 'pending' } });
      if (!paired) { paired = true; finalizeCount++; }
      if (mode === 'lostResponse' && checks === 1) return route.abort('connectionreset');
      return json(route, { json: { status: 'paired' } });
    }
    if (url.pathname === '/api') {
      requests.push(body.url);
      if (!paired) { apiBeforePair++; return json(route, { status: 401, json: { error: 'Pair device again' } }); }
      const target = new URL(body.url);
      const proxy = value => json(route, { json: { status: 200, text: JSON.stringify(value) } });
      if (target.pathname === '/drive/v3/files' && target.searchParams.get('q')?.includes('mimeType='))
        return proxy({ files: [{ id: 'folder1', shared: false, owners: [{ me: true }] }] });
      if (target.pathname === '/drive/v3/files')
        return proxy({ files: [{ id: 'version1', name: 'wersja-test.json', appProperties: { app: 'rozliczenia-veri-v1', revision: 'rev1', parent: 'root' }, owners: [{ me: true }] }] });
      if (target.pathname === '/drive/v3/files/version1')
        return proxy({ format: 'rozliczenia-drive-v1', revision: 'rev1', parent: 'root', documents: [] });
      if (target.pathname === '/calendar/v3/users/me/calendarList') return proxy({ items: [] });
      return json(route, { status: 404, json: { error: 'unexpected simulated request' } });
    }
    return json(route, { status: 404, json: { error: 'unexpected endpoint' } });
  });
  await page.route('https://accounts.google.com/**', route => route.fulfill({ status: 200, contentType: 'text/html', body: '<title>Symulowana zgoda Google</title>' }));
  await page.goto(`http://127.0.0.1:${port}/rozliczenia/`);
  await page.getByRole('heading', { name: 'Połącz urządzenie' }).waitFor();
  assert.equal(starts, 0, 'opening the pairing panel must not start a pairing');
  assert.equal(await page.getByRole('button', { name: 'Mam kod z Google' }).count(), 0, 'there must be no second-code trap');
  await page.getByLabel('Prywatny kod konfiguracji').fill('private-configuration-code-long-enough');
  await page.getByRole('button', { name: 'Połącz z Google' }).click();
  await page.getByText(/Wybierz konto właściciela/).waitFor();
  assert.equal(starts, 1, 'one click starts one attempt');
  if (mode === 'resume') {
    await page.reload();
    await page.getByText(/Wróć z Google do Rozliczeń/).waitFor();
  }
  if (mode === 'restart') {
    await page.getByRole('button', { name: /Zgubiło się okno Google/ }).click();
    await page.getByLabel('Prywatny kod konfiguracji').waitFor();
    await page.getByLabel('Prywatny kod konfiguracji').fill('private-configuration-code-long-enough');
    await page.getByRole('button', { name: 'Połącz z Google' }).click();
    await page.getByText(/Wybierz konto właściciela/).waitFor();
    await page.getByText(/Dysk Google · zapis potwierdzony/).waitFor({ timeout: 15000 });
    assert.equal(starts, 2, 'the user can start a replacement attempt before expiry');
    assert.equal(finalizeCount, 1);
  } else if (mode === 'oauthFailure') {
    await page.getByText(/Google zwrócił kod invalid_client/).waitFor();
    assert.equal(paired, false);
  } else if (mode === 'foreign') {
    await page.getByText(/Nie można potwierdzić urządzenia/).waitFor();
    assert.equal(paired, false);
  } else if (mode === 'expired') {
    await page.getByText(/To połączenie wygasło/).waitFor();
    assert.equal(paired, false);
  } else {
    try { await page.getByText(/Dysk Google · zapis potwierdzony/).waitFor({ timeout: 15000 }); }
    catch (error) { console.error(mode, await page.locator('#drive-gate').innerText().catch(() => '(no gate)'), await page.locator('#drive-status').innerText().catch(() => '(no status)'), requests); throw error; }
    assert.equal(paired, true);
    assert.ok(apiBeforePair >= 1, 'an unpaired device is sent to pairing');
    if (mode === 'resume') assert.ok(checks >= 2, 'the saved pairing resumed after reload');
    if (mode === 'lostResponse') { assert.ok(checks >= 2, 'a lost response was retried with the same state'); assert.equal(finalizeCount, 1, 'retry must read the receipt without finalizing twice'); }
  }
  await context.close(); await browser.close();
  await new Promise(resolve => server.close(resolve));
}

(async () => {
  for (const mode of ['success', 'foreign', 'expired', 'resume', 'lostResponse', 'restart', 'oauthFailure']) await runScenario(mode);
  console.log('PASS pairing UI: happy path, unpaired device, foreign device, expiry, interrupted resume, lost response retry, early restart, sanitized OAuth diagnostic');
})().catch(error => { console.error(error); process.exitCode = 1; });
