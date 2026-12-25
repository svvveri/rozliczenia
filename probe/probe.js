(async () => {
  'use strict';
  const el = id => document.getElementById(id);
  const show = text => el('result').textContent = text;
  if (location.href !== 'https://svvveri.github.io/rozliczenia/index.html' ||
      window !== top || navigator.serviceWorker.controller) {
    show('Przerwano. Sprawdź adres i użyj czystego profilu.');
    return;
  }
  const session = window.RozliczeniaSession;
  const nativeFetch = window.fetch.bind(window);
  const query = new URLSearchParams({
    q: "trashed=false and mimeType='application/vnd.google-apps.folder' and appProperties has { key='app' and value='rozliczenia-veri-v1' }",
    fields: 'nextPageToken,files(shared,owners(me))', pageSize: '2'
  });
  const drive = 'https://www.googleapis.com/drive/v3/files?' + query;
  const calendar = 'https://www.googleapis.com/calendar/v3/users/me/calendarList?maxResults=1&fields=kind';
  window.fetch = (url, opts) => {
    const payload = JSON.parse(opts.body);
    const base = window.ROZLICZENIA_BACKEND;
    const read = url === base + '/api' && payload.method === 'GET' &&
      payload.body === null && [drive, calendar].includes(payload.url);
    if (opts.method !== 'POST' || !(read || [base+'/pair/start', base+'/pair/finish'].includes(url)))
      throw Error('Operacja zablokowana');
    return nativeFetch(url, {...opts, redirect:'error', credentials:'omit'});
  };
  function bind(id, action) {
    el(id).onclick = async () => {
      const buttons = document.querySelectorAll('button');
      buttons.forEach(b => b.disabled = true);
      show('Sprawdzanie…');
      try { await action(); }
      catch { show('Przerwano. Sprawdź konfigurację przed dalszą próbą.'); }
      finally { buttons.forEach(b => b.disabled = false); }
    };
  }
  async function check(allowSetup) {
    el('setup').hidden = true;
    let data;
    try { data = await session.request(drive); }
    catch (e) {
      if (!allowSetup || e.status !== 401) throw e;
      el('setup').hidden = false;
      show('Brak autoryzacji. Kontynuuj tylko dla nowego profilu.');
      return;
    }
    if (data.nextPageToken || data.files?.length !== 1 ||
        data.files[0].shared !== false || !data.files[0].owners?.some(o => o.me))
      return show('Nie potwierdzono jednego prywatnego folderu. Przerwano.');
    const list = await session.request(calendar);
    show(list.kind === 'calendar#calendarList' ? 'Dysk i Kalendarz dostępne.' : 'Nie potwierdzono Kalendarza.');
  }
  bind('check', () => check(true));
  bind('start', async () => {
    const value = el('secret').value;
    el('secret').value = '';
    const url = new URL(await session.pairStart(value));
    if (url.origin !== 'https://accounts.google.com' ||
        url.searchParams.get('redirect_uri') !== window.ROZLICZENIA_BACKEND+'/oauth/callback') throw Error();
    el('google').href = url.href;
    el('setup').hidden = el('check').hidden = true;
    el('finish').hidden = false;
    show('Autoryzuj w Google i wróć z kodem w ciągu 10 minut.');
  });
  bind('confirmPair', async () => {
    const value = el('once').value;
    el('once').value = '';
    await session.pairFinish(value);
    el('finish').hidden = true;
    el('check').hidden = false;
    await check(false);
  });
})();
