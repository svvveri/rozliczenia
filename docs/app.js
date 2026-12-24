(function() {
  var errorBanner = null;
  function showFatalError(msg) {
    if (!errorBanner) {
      errorBanner = document.createElement('div');
      errorBanner.style.cssText = 'position:fixed; left:0; right:0; bottom:0; z-index:9999; background:#3a1010; color:#ffb4a8; font-size:11px; font-family:monospace; padding:10px 12px; max-height:35vh; overflow:auto; white-space:pre-wrap; border-top:2px solid #b93f36; -webkit-user-select:text; user-select:text;';
      document.body.appendChild(errorBanner);
    }
    var line = document.createElement('div');
    line.style.marginBottom = '6px';
    line.textContent = new Date().toLocaleTimeString('pl-PL') + ' — ' + msg;
    errorBanner.appendChild(line);
  }
  window.addEventListener('error', function(e) {
    var detail = (e.error && (e.error.stack || e.error.message)) || e.message || 'nieznany błąd';
    showFatalError(detail + (e.filename ? ' (' + e.filename.split('/').pop() + ':' + e.lineno + ':' + e.colno + ')' : ''));
  });
  window.addEventListener('unhandledrejection', function(e) {
    showFatalError('Promise error: ' + (e.reason && (e.reason.stack || e.reason.message || e.reason)));
  });

  var CATEGORIES = ['Bity', 'Mixy', 'Sesje', 'Teksty', 'Podcasty'];
  var CATEGORY_KEY = { 'Bity': 'bit', 'Mixy': 'mix', 'Teksty': 'tekst', 'Podcasty': 'podcast' };
  var RATE_KEYS = ['bit', 'mix', 'tekst', 'podcast', 'sesjaDzien', 'sesjaH'];
  var RATE_LABELS = { bit: 'Bit', mix: 'Mix', tekst: 'Tekst', podcast: 'Podcast (kompleksowo)', sesjaDzien: 'Sesja (dzień)', sesjaH: 'Sesja (godzina)' };
  var FALLBACK_RATES = { bit: 1000, mix: 2000, tekst: 1000, podcast: 1000, sesjaDzien: 1000, sesjaH: 150 };
  var MONTH_NAMES = ['Styczeń', 'Luty', 'Marzec', 'Kwiecień', 'Maj', 'Czerwiec', 'Lipiec', 'Sierpień', 'Wrzesień', 'Październik', 'Listopad', 'Grudzień'];
  var MONTH_SHORT = ['Sty', 'Lut', 'Mar', 'Kwi', 'Maj', 'Cze', 'Lip', 'Sie', 'Wrz', 'Paź', 'Lis', 'Gru'];
  var WEEKDAY_LABELS = ['Pn', 'Wt', 'Śr', 'Cz', 'Pt', 'So', 'Nd'];
  var DAILY_THRESHOLD_HOURS = 8;
  var PROFILES = [{ key: 'veri', label: 'Veri' }];
  function profileByKey(key) { return PROFILES.find(function(p) { return p.key === key; }) || PROFILES[0]; }
  function itemProducer(it) { return it.producer || 'veri'; }
  function loadCurrentProfile() {
    try {
      var saved = localStorage.getItem('rozliczenia-profile');
      if (saved && PROFILES.some(function(p) { return p.key === saved; })) return saved;
    } catch (e) {}
    return 'veri';
  }
  function saveCurrentProfile(key) {
    try { localStorage.setItem('rozliczenia-profile', key); } catch (e) {}
  }
  function maybePromptProfile() { state.currentProfile = 'veri'; }
  var STUDIO_OPTIONS = [
    { key: 'zewnetrzna', label: 'Sesja zewnętrzna', calendarId: null, color: '#7bc96f' },
    { key: 'scbd', label: 'SCBD Studio', calendarId: null, color: '#6fa8dc' },
    { key: 'inspiracja', label: 'Inspiracja/SCBD Studio', calendarId: null, color: '#8e7cc3' }
  ];
  // Read-only — shown in the calendar for awareness only. Never offered as a booking target:
  // events here belong to the Inspiracja studio owner and this app must never write to it.
  var READONLY_CALENDARS = [
    { key: 'inspiracja22', label: 'Inspiracja (właściciel, tylko podgląd)', calendarId: null, color: '#e07b9c' }
  ];
  var ALL_DISPLAY_CALENDARS = STUDIO_OPTIONS.concat(READONLY_CALENDARS);
  function studioByKey(key) { return STUDIO_OPTIONS.find(function(s) { return s.key === key; }); }

  var state = {
    clients: [],
    labels: [],
    defaultRates: Object.assign({}, FALLBACK_RATES),
    nightHours: { start: '22:00', end: '06:00' },
    showHints: true,
    trash: [],
    statsTarget: null,
    currentProfile: loadCurrentProfile(),
    feedback: [],
    view: 'list',
    activeClientId: null,
    activeLabelId: null,
    addingClient: false,
    addingLabel: false,
    modal: null,
    clientRatesOpen: false,
    labelRatesOpen: false,
    sesjaSelection: {},
    catOpen: {},
    catSelectMode: {},
    clientContactOpen: {},
    labelCompanyOpen: {},
    storageOk: true
  };

  // ---------- utils ----------
  function fmt(n) { return Number(n || 0).toLocaleString('pl-PL') + ' zł'; }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function escapeHtml(s) { var d = document.createElement('div'); d.textContent = s; return d.innerHTML; }
  function escapeAttr(s) { return escapeHtml(s).replace(/"/g, '&quot;'); }
  function hint(text, style) {
    if (!state.showHints) return '';
    return '<div class="rates-hint"' + (style ? ' style="' + style + '"' : '') + '>' + text + '</div>';
  }
  function fmtDate(ts) {
    if (!ts) return '';
    var d = new Date(ts);
    return d.toLocaleDateString('pl-PL') + ', ' + d.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' });
  }
  function todayIsoLocal() {
    var d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function addDaysIso(iso, n) {
    var p = iso.split('-').map(Number);
    var d = new Date(p[0], p[1] - 1, p[2]);
    d.setDate(d.getDate() + n);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function formatIsoDateDisplay(iso) {
    var p = iso.split('-');
    return p[2] + '.' + p[1] + '.' + p[0];
  }
  function timeToMinutes(hhmm) { var p = hhmm.split(':').map(Number); return p[0] * 60 + p[1]; }
  function durationHours(startTime, endTime) {
    var mins = timeToMinutes(endTime) - timeToMinutes(startTime);
    if (mins <= 0) mins += 24 * 60;
    return mins / 60;
  }
  function crossesMidnight(startTime, endTime) { return timeToMinutes(endTime) <= timeToMinutes(startTime); }
  function fmtHours(h) {
    var r = Math.round(h * 100) / 100;
    return (r % 1 === 0 ? r : r.toFixed(2).replace(/0$/, '')) + ' godz.';
  }
  function spanHours(startDateIso, startTime, endDateIso, endTime) {
    var sp = startDateIso.split('-').map(Number), ep = endDateIso.split('-').map(Number);
    var st = startTime.split(':').map(Number), et = endTime.split(':').map(Number);
    var a = new Date(sp[0], sp[1] - 1, sp[2], st[0], st[1]);
    var b = new Date(ep[0], ep[1] - 1, ep[2], et[0], et[1]);
    return (b - a) / 3600000;
  }
  function addHoursToTime(timeStr, hours) {
    var mins = timeToMinutes(timeStr) + Math.round(hours * 60);
    mins = ((mins % 1440) + 1440) % 1440;
    return String(Math.floor(mins / 60)).padStart(2, '0') + ':' + String(mins % 60).padStart(2, '0');
  }
  function dateFromParts(dateIso, timeStr) {
    var p = dateIso.split('-').map(Number), t = timeStr.split(':').map(Number);
    return new Date(p[0], p[1] - 1, p[2], t[0], t[1]);
  }
  // Robust for arbitrarily long sessions: never loops per-minute, and short-circuits
  // once the session is long enough (>=24h) to guarantee it crosses a full night cycle.
  function overlapsNight(startDateIso, startTime, endDateIso, endTime) {
    var nh = state.nightHours || { start: '22:00', end: '06:00' };
    var S = dateFromParts(startDateIso, startTime);
    var E = dateFromParts(endDateIso, endTime);
    if (E <= S) E = new Date(E.getTime() + 24 * 3600000);
    var durationMs = E - S;
    if (durationMs <= 0) return false;
    if (durationMs >= 24 * 3600000) return true;

    var nStartMin = timeToMinutes(nh.start), nEndMin = timeToMinutes(nh.end);
    var nightLenMin = nEndMin > nStartMin ? (nEndMin - nStartMin) : (1440 - nStartMin + nEndMin);
    if (nightLenMin <= 0 || nightLenMin >= 1440) return durationMs > 0;

    var cursor = new Date(S.getFullYear(), S.getMonth(), S.getDate() - 1);
    var guard = 0;
    while (cursor < E && guard < 40) {
      var nightStartDT = new Date(cursor.getTime() + nStartMin * 60000);
      var nightEndDT = new Date(nightStartDT.getTime() + nightLenMin * 60000);
      if (S < nightEndDT && E > nightStartDT) return true;
      cursor = new Date(cursor.getTime() + 24 * 3600000);
      guard++;
    }
    return false;
  }

  // ---------- storage (real persistent database, tied to this published page) ----------
  var dbNS = null;
  var mcpNS = null;
  var toastTimer = null;

  function showToast(msg, isError) {
    var el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.className = 'toast' + (isError ? ' error' : '');
    if (toastTimer) { clearTimeout(toastTimer); toastTimer = null; }
    if (!isError) {
      toastTimer = setTimeout(function() {
        if (document.getElementById('toast') === el) el.textContent = '';
        toastTimer = null;
      }, 1600);
    }
  }

  function normalizeClient(c, id) {
    if (!c) return null;
    c.id = id || c.id;
    if (!c.rates) c.rates = { bit: null, mix: null, tekst: null, sesjaDzien: null, sesjaH: null };
    if (c.labelId === undefined) c.labelId = null;
    if (!c.contact) c.contact = { phone: '', email: '' };
    if (!Array.isArray(c.items)) c.items = [];
    return c;
  }
  function normalizeLabel(l, id) {
    if (!l) return null;
    l.id = id || l.id;
    if (!l.rates) l.rates = { bit: null, mix: null, tekst: null, sesjaDzien: null, sesjaH: null };
    if (!l.company) l.company = { nip: '', name: '', address: '', regon: '', krs: '' };
    return l;
  }

  async function loadAll() {
    try {
      dbNS = window.rozliczeniaDB;
    } catch (e) {
      dbNS = null;
    }
    try {
      mcpNS = window.rozliczeniaCalendar || null;
      ALL_DISPLAY_CALENDARS.forEach(function(s) { s.calendarId = mcpNS && mcpNS.calendars[s.key] ? mcpNS.calendars[s.key].id : null; });
    } catch (e) {
      mcpNS = null;
    }
    if (!dbNS) {
      state.storageOk = false;
      state.clients = []; state.labels = [];
      render();
      maybePromptProfile();
      return;
    }
    try {
      // db.data() returns a frozen snapshot — deep-clone it into a plain, fully
      // mutable object before storing it, or every later in-place edit
      // (client.items.push, item.paid = ..., etc.) throws on the frozen source.
      function unfreeze(obj) { return obj === undefined ? undefined : JSON.parse(JSON.stringify(obj)); }

      var clientsSnap = await dbNS.collection('clients').get();
      state.clients = clientsSnap.docs.map(function(d) { return normalizeClient(unfreeze(d.data()), d.id); }).filter(Boolean);

      var labelsSnap = await dbNS.collection('labels').get();
      state.labels = labelsSnap.docs.map(function(d) { return normalizeLabel(unfreeze(d.data()), d.id); }).filter(Boolean);

      var ratesSnap = await dbNS.doc('settings/rates').get();
      if (ratesSnap.exists) state.defaultRates = Object.assign({}, FALLBACK_RATES, unfreeze(ratesSnap.data()));

      var nightSnap = await dbNS.doc('settings/night').get();
      if (nightSnap.exists) {
        var nh = unfreeze(nightSnap.data());
        if (nh && nh.start && nh.end) state.nightHours = nh;
      }

      var prefsSnap = await dbNS.doc('settings/prefs').get();
      if (prefsSnap.exists) {
        var prefs = unfreeze(prefsSnap.data());
        if (prefs && typeof prefs.showHints === 'boolean') state.showHints = prefs.showHints;
      }

      var trashSnap = await dbNS.collection('trash').get();
      state.trash = trashSnap.docs.map(function(d) { return unfreeze(d.data()); }).filter(Boolean)
        .sort(function(a, b) { return b.deletedAt - a.deletedAt; });

      var feedbackSnap = await dbNS.collection('feedback').get();
      state.feedback = feedbackSnap.docs.map(function(d) { return unfreeze(d.data()); }).filter(Boolean)
        .sort(function(a, b) { return b.createdAt - a.createdAt; });
      state.storageOk = true;
    } catch (e) {
      state.storageOk = false;
      showToast('Nie udało się wczytać danych z bazy (' + (e && e.message ? e.message : 'nieznany błąd') + ').', true);
    }

    if (state.storageOk) render();
    else window.driveRozliczenia.block("Nie udało się odczytać całej bazy. Odśwież aplikację.");
    maybePromptProfile();
  }

  function dbSet(collectionName, id, data, label) {
    if (!dbNS) { showToast('Brak połączenia z bazą — zmiana NIE została zapisana.', true); return; }
    dbNS.collection(collectionName).doc(id).set(data).then(function() {
      showToast('Zapisano');
    }).catch(function(err) {
      showToast('Błąd zapisu' + (label ? ' (' + label + ')' : '') + ': ' + (err && err.message ? err.message : 'nieznany błąd'), true);
    });
  }
  function dbDelete(collectionName, id) {
    if (!dbNS) { showToast('Brak połączenia z bazą — usunięcie NIE zostało zapisane.', true); return; }
    dbNS.collection(collectionName).doc(id).delete().catch(function(err) {
      showToast('Błąd usuwania: ' + (err && err.message ? err.message : 'nieznany błąd'), true);
    });
  }

  function saveClient(client) { dbSet('clients', client.id, client, 'klient'); }
  function deleteClientStorage(id) { dbDelete('clients', id); }
  function saveLabel(label) { dbSet('labels', label.id, label, 'wytwórnia'); }
  function deleteLabelStorage(id) { dbDelete('labels', id); }
  function saveDefaultRates() {
    if (!dbNS) { showToast('Brak połączenia z bazą — stawki NIE zostały zapisane.', true); return; }
    dbNS.doc('settings/rates').set(state.defaultRates).then(function() { showToast('Zapisano'); })
      .catch(function(err) { showToast('Błąd zapisu stawek: ' + (err && err.message ? err.message : 'nieznany błąd'), true); });
  }
  function saveNightHours() {
    if (!dbNS) { showToast('Brak połączenia z bazą — pora nocna NIE została zapisana.', true); return; }
    dbNS.doc('settings/night').set(state.nightHours).then(function() { showToast('Zapisano'); })
      .catch(function(err) { showToast('Błąd zapisu: ' + (err && err.message ? err.message : 'nieznany błąd'), true); });
  }
  function saveHintsPref() {
    if (!dbNS) { showToast('Brak połączenia z bazą — ustawienie NIE zostało zapisane.', true); return; }
    dbNS.doc('settings/prefs').set({ showHints: state.showHints }).then(function() { showToast('Zapisano'); })
      .catch(function(err) { showToast('Błąd zapisu: ' + (err && err.message ? err.message : 'nieznany błąd'), true); });
  }

  // ---------- trash (soft delete — nothing is ever gone for good until purged here) ----------
  function moveToTrash(type, data, label, clientId, clientName) {
    var entry = { id: uid(), type: type, deletedAt: Date.now(), data: data, label: label || '', clientId: clientId || null, clientName: clientName || '' };
    state.trash.unshift(entry);
    dbSet('trash', entry.id, entry, 'kosz');
  }
  function purgeTrashEntry(id) {
    state.trash = state.trash.filter(function(t) { return t.id !== id; });
    dbDelete('trash', id);
  }
  function restoreTrashEntry(id) {
    var entry = state.trash.find(function(t) { return t.id === id; });
    if (!entry) return;
    if (entry.type === 'client') {
      state.clients.unshift(entry.data);
      saveClient(entry.data);
    } else if (entry.type === 'label') {
      state.labels.unshift(entry.data);
      saveLabel(entry.data);
    } else if (entry.type === 'item') {
      var client = state.clients.find(function(c) { return c.id === entry.clientId; });
      if (!client) { showToast('Nie mogę przywrócić — klient „' + entry.clientName + '" też jest w koszu. Przywróć najpierw jego.', true); return; }
      var recreateEvent = !!entry.data.calendarEventDeleted;
      delete entry.data.calendarEventDeleted;
      client.items.push(entry.data);
      saveClient(client);
      if (recreateEvent) recreateCalendarEvent(client, entry.data);
    }
    purgeTrashEntry(id);
    showToast('Przywrócono');
    render();
  }

  // ---------- computed ----------
  function labelById(id) { return state.labels.find(function(l) { return l.id === id; }); }
  function buildReminderText(client) {
    var unpaid = visibleItems(client).filter(function(i) { return !i.paid && !i.held; });
    var total = unpaid.reduce(function(s, i) { return s + (Number(i.price) || 0); }, 0);
    var lines = unpaid.map(function(i) { return '- ' + i.name + ': ' + fmt(i.price); }).join('\n');
    return 'Cześć! Przypominam o rozliczeniu za:\n' + lines + '\n\nRazem: ' + fmt(total);
  }
  function sendReminder(client, method) {
    var text = buildReminderText(client);
    var url, linkLabel;
    if (method === 'sms') {
      var phone = client.contact.phone.replace(/[^0-9+]/g, '');
      url = 'sms:' + phone + '&body=' + encodeURIComponent(text);
      linkLabel = 'Spróbuj otworzyć Wiadomości';
    } else {
      url = 'mailto:' + encodeURIComponent(client.contact.email) + '?subject=' + encodeURIComponent('Rozliczenie — ' + client.name) + '&body=' + encodeURIComponent(text);
      linkLabel = 'Spróbuj otworzyć Mail';
    }
    var overlay = document.createElement('div'); overlay.className = 'modal-overlay';
    overlay.innerHTML = '<div class="modal-box"><div class="modal-title">Przypomnienie — ' + escapeHtml(client.name) + '</div>' +
      '<div class="modal-sub">Najpewniej zadziała „Skopiuj treść" — potem sam otwórz ' + (method === 'sms' ? 'Wiadomości' : 'Mail') + ' i wklej. Link poniżej czasem też działa, zależnie skąd akurat otwierasz appkę, ale bywa blokowany.</div>' +
      '<textarea id="reminderPreview" readonly style="width:100%; height:110px; background:#161613; border:1px solid #262620; border-radius:10px; color:#f2f1ec; font-size:12px; padding:10px; margin-bottom:10px;">' + text.replace(/</g, '&lt;') + '</textarea>' +
      '<button class="modal-confirm" id="reminderCopyBtn" style="width:100%; margin-bottom:8px;">📋 Skopiuj treść</button>' +
      '<div id="reminderCopyMsg" style="display:none; font-size:12px; color:#6a9c5a; text-align:center; margin-bottom:8px;"></div>' +
      '<a href="' + url.replace(/"/g, '&quot;') + '" target="_blank" rel="noopener" class="modal-cancel reminder-link-btn">' + linkLabel + '</a>' +
      '<button class="modal-cancel" id="reminderCloseBtn" style="width:100%;">Zamknij</button></div>';
    document.body.appendChild(overlay);
    document.getElementById('reminderCloseBtn').onclick = function() { overlay.remove(); };
    document.getElementById('reminderCopyBtn').onclick = function() {
      var msg = document.getElementById('reminderCopyMsg');
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function() { msg.textContent = 'Skopiowano — wklej w Wiadomościach albo Mailu.'; msg.style.display = 'block'; })
          .catch(function() { var ta = document.getElementById('reminderPreview'); ta.focus(); ta.select(); msg.textContent = 'Zaznaczono tekst — użyj Kopiuj z menu.'; msg.style.display = 'block'; });
      } else {
        var ta = document.getElementById('reminderPreview'); ta.focus(); ta.select();
        try { document.execCommand('copy'); msg.textContent = 'Skopiowano — wklej w Wiadomościach albo Mailu.'; } catch (e) { msg.textContent = 'Zaznaczono tekst — użyj Kopiuj z menu.'; }
        msg.style.display = 'block';
      }
    };
  }
  function rateOverride(ratesObj, key) {
    var v = (ratesObj || {})[key];
    return (v !== null && v !== undefined && v !== '' && !isNaN(Number(v))) ? Number(v) : null;
  }
  function effectiveRate(client, key) {
    if (client.labelId) {
      var label = labelById(client.labelId);
      if (label) {
        var lv = rateOverride(label.rates, key);
        if (lv !== null) return lv;
        return Number(state.defaultRates[key]);
      }
    }
    var v = rateOverride(client.rates, key);
    if (v !== null) return v;
    return Number(state.defaultRates[key]);
  }
  function computeStats(itemsList) {
    var s = { paid: 0, pending: 0, held: 0, count: itemsList.length, byCategory: {}, thisMonthPaid: 0, thisYearPaid: 0 };
    ['Bity', 'Mixy', 'Teksty', 'Podcasty', 'Sesje'].forEach(function(c) { s.byCategory[c] = { count: 0, paid: 0, pending: 0, held: 0 }; });
    var now = new Date();
    itemsList.forEach(function(it) {
      var p = Number(it.price) || 0;
      if (!s.byCategory[it.category]) s.byCategory[it.category] = { count: 0, paid: 0, pending: 0, held: 0 };
      var cat = s.byCategory[it.category];
      cat.count++;
      if (it.paid) {
        s.paid += p; cat.paid += p;
        if (it.paidAt) {
          var d = new Date(it.paidAt);
          if (d.getFullYear() === now.getFullYear()) {
            s.thisYearPaid += p;
            if (d.getMonth() === now.getMonth()) s.thisMonthPaid += p;
          }
        }
      } else if (it.held) { s.held += p; cat.held += p; }
      else { s.pending += p; cat.pending += p; }
    });
    return s;
  }
  function visibleItems(client) {
    if (state.currentProfile === 'scbd') return client.items;
    return client.items.filter(function(it) { return itemProducer(it) === state.currentProfile; });
  }
  function clientTotals(client) {
    var paid = 0, pending = 0, held = 0;
    visibleItems(client).forEach(function(it) {
      var p = Number(it.price) || 0;
      if (it.paid) paid += p;
      else if (it.held) held += p;
      else pending += p;
    });
    return { paid: paid, pending: pending, held: held };
  }
  function grandTotals() {
    var paid = 0, pending = 0, held = 0;
    state.clients.forEach(function(c) { var t = clientTotals(c); paid += t.paid; pending += t.pending; held += t.held; });
    return { paid: paid, pending: pending, held: held };
  }
  function labelTotals(labelId) {
    var paid = 0, pending = 0, held = 0;
    state.clients.filter(function(c) { return c.labelId === labelId; }).forEach(function(c) {
      var t = clientTotals(c); paid += t.paid; pending += t.pending; held += t.held;
    });
    return { paid: paid, pending: pending, held: held };
  }

  // ---------- CRUD: clients / labels ----------
  function addClient(name, labelId, phone, email) {
    name = name.trim(); if (!name) return;
    var client = {
      id: uid(), name: name, labelId: labelId || null, items: [], createdAt: Date.now(),
      rates: { bit: null, mix: null, tekst: null, sesjaDzien: null, sesjaH: null },
      contact: { phone: (phone || '').trim(), email: (email || '').trim() }
    };
    state.clients.unshift(client);
    state.addingClient = false;
    saveClient(client);
    render();
  }
  function deleteClientConfirmed(id) {
    var client = state.clients.find(function(c) { return c.id === id; });
    if (client) moveToTrash('client', client, client.name);
    state.clients = state.clients.filter(function(c) { return c.id !== id; });
    if (state.activeClientId === id) { state.view = 'list'; state.activeClientId = null; }
    deleteClientStorage(id);
    showToast('Usunięto klienta — możesz go przywrócić w Koszu (Ustawienia)');
    render();
  }
  function addLabel(name, nip) {
    name = name.trim(); if (!name) return;
    var cleanNip = (nip || '').replace(/[^0-9]/g, '');
    var label = {
      id: uid(), name: name, createdAt: Date.now(),
      rates: { bit: null, mix: null, tekst: null, sesjaDzien: null, sesjaH: null },
      company: { nip: cleanNip, name: '', address: '', regon: '', krs: '' }
    };
    state.labels.unshift(label);
    state.addingLabel = false;
    saveLabel(label);
    render();
    if (cleanNip.length === 10) {
      fetchCompanyByNip(cleanNip, function(res) {
        if (res.ok) {
          label.company.name = res.name;
          label.company.address = res.address;
          label.company.regon = res.regon;
          saveLabel(label);
          showToast('Pobrano dane firmy dla „' + name + '".');
        } else {
          showToast('Nie udało się pobrać danych firmy — możesz wpisać je ręcznie w widoku wytwórni. (' + res.error + ')', true);
        }
        render();
      });
    }
  }

  // Free, keyless lookup via the Polish Ministry of Finance "Biała lista VAT" registry.
  // Returns official name + address by NIP. Full KRS data needs a registered API key,
  // so the KRS number field stays manual-entry only.
  function fetchCompanyByNip(nip, onDone) {
    var clean = (nip || '').replace(/[^0-9]/g, '');
    if (clean.length !== 10) { onDone({ ok: false, error: 'NIP musi mieć dokładnie 10 cyfr.' }); return; }
    var url = 'https://wl-api.mf.gov.pl/api/search/nip/' + clean + '?date=' + todayIsoLocal();
    fetch(url).then(function(res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    }).then(function(data) {
      var subject = data && data.result && data.result.subject;
      if (!subject) { onDone({ ok: false, error: 'Nie znaleziono podmiotu o tym NIP w rejestrze.' }); return; }
      var addr = subject.workingAddress || subject.residenceAddress || '';
      onDone({ ok: true, name: subject.name || '', address: addr, regon: subject.regon || '' });
    }).catch(function(err) {
      onDone({ ok: false, error: (err && err.message) ? err.message : 'błąd sieci' });
    });
  }
  function renameLabel(id, name) {
    name = name.trim(); if (!name) return;
    var label = state.labels.find(function(l) { return l.id === id; });
    if (!label) return;
    label.name = name;
    saveLabel(label);
  }
  function deleteLabelConfirmed(id) {
    var label = state.labels.find(function(l) { return l.id === id; });
    if (label) moveToTrash('label', label, label.name);
    state.clients.forEach(function(c) { if (c.labelId === id) { c.labelId = null; saveClient(c); } });
    state.labels = state.labels.filter(function(l) { return l.id !== id; });
    if (state.activeLabelId === id) { state.view = 'list'; state.activeLabelId = null; }
    deleteLabelStorage(id);
    showToast('Usunięto wytwórnię — możesz ją przywrócić w Koszu (Ustawienia)');
    render();
  }
  function setClientLabel(clientId, labelId) {
    var client = state.clients.find(function(c) { return c.id === clientId; });
    if (!client) return;
    client.labelId = labelId || null;
    saveClient(client);
    render();
  }

  // ---------- CRUD: items ----------
  function addItem(clientId, category, name, price, paidNow) {
    var client = state.clients.find(function(c) { return c.id === clientId; });
    if (!client) return null;
    var item = { id: uid(), category: category, name: name, price: Number(price), paid: !!paidNow, createdAt: Date.now(), paidAt: paidNow ? Date.now() : null, producer: state.currentProfile === 'scbd' ? 'veri' : state.currentProfile };
    client.items.push(item);
    saveClient(client);
    render();
    return item;
  }
  function toggleItemConfirmed(clientId, itemId) {
    var client = state.clients.find(function(c) { return c.id === clientId; });
    if (!client) return;
    var item = client.items.find(function(i) { return i.id === itemId; });
    if (!item) return;
    item.paid = !item.paid;
    item.paidAt = item.paid ? Date.now() : null;
    if (item.paid) item.held = false;
    saveClient(client);
    render();
  }
  function deleteItemConfirmed(clientId, itemId) {
    var client = state.clients.find(function(c) { return c.id === clientId; });
    if (!client) return;
    var item = client.items.find(function(i) { return i.id === itemId; });
    if (item) moveToTrash('item', item, item.name, clientId, client.name);
    client.items = client.items.filter(function(i) { return i.id !== itemId; });
    saveClient(client);
    showToast('Usunięto — możesz przywrócić w Koszu (Ustawienia)');
    render();
    if (item) removeCalendarEventsFor([item]);
  }
  function updateClientRate(client, key, rawVal) {
    if (!client.rates) client.rates = { bit: null, mix: null, tekst: null, sesjaDzien: null, sesjaH: null };
    if (rawVal === '' || rawVal === null || rawVal === undefined) client.rates[key] = null;
    else { var n = Number(rawVal); client.rates[key] = isNaN(n) || n < 0 ? null : n; }
    saveClient(client);
  }
  function updateClientContact(client, key, rawVal) {
    if (!client.contact) client.contact = { phone: '', email: '' };
    client.contact[key] = (rawVal || '').trim();
    saveClient(client);
  }
  function updateLabelRate(label, key, rawVal) {
    if (!label.rates) label.rates = { bit: null, mix: null, tekst: null, sesjaDzien: null, sesjaH: null };
    if (rawVal === '' || rawVal === null || rawVal === undefined) label.rates[key] = null;
    else { var n = Number(rawVal); label.rates[key] = isNaN(n) || n < 0 ? null : n; }
    saveLabel(label);
  }

  // Session-specific item creators
  function formatSessionLabel(dateIso, note, startTime, endTime) {
    var label = formatIsoDateDisplay(dateIso) + ', ' + startTime + '–';
    label += crossesMidnight(startTime, endTime) ? formatIsoDateDisplay(addDaysIso(dateIso, 1)) + ' ' + endTime : endTime;
    if (note) label += ' — ' + note;
    return label;
  }
  function formatContinuousLabel(startDate, startTime, endDate, endTime, note) {
    return formatIsoDateDisplay(startDate) + ' ' + startTime + ' → ' + formatIsoDateDisplay(endDate) + ' ' + endTime + (note ? ' — ' + note : '');
  }
  function addPerDaySessions(clientId, opts) {
    var client = state.clients.find(function(c) { return c.id === clientId; });
    if (!client) return [];
    var created = [];
    opts.perDay.forEach(function(e) {
      var label = formatSessionLabel(e.date, opts.note, e.startTime, e.endTime);
      var item = { id: uid(), category: 'Sesje', name: label, price: Number(e.price), paid: false, createdAt: Date.now(), paidAt: null, sessionDate: e.date, sessionStartTime: e.startTime, sessionEndTime: e.endTime, sessionHours: e.hours, sessionMode: e.mode || opts.mode, sessionModeForced: !!e.forced, sessionNote: opts.note || '', producer: state.currentProfile === 'scbd' ? 'veri' : state.currentProfile };
      client.items.push(item);
      created.push(item);
    });
    saveClient(client);
    render();
    return created;
  }
  function addContinuousSession(clientId, opts) {
    var client = state.clients.find(function(c) { return c.id === clientId; });
    if (!client) return null;
    var label = formatContinuousLabel(opts.startDate, opts.startTime, opts.endDate, opts.endTime, opts.note);
    var item = { id: uid(), category: 'Sesje', name: label, price: Number(opts.price), paid: false, createdAt: Date.now(), paidAt: null, sessionDate: opts.startDate, sessionEndDate: opts.endDate, sessionStartTime: opts.startTime, sessionEndTime: opts.endTime, sessionHours: opts.hours, sessionMode: opts.mode, sessionModeForced: !!opts.forced, sessionContinuous: true, sessionNote: opts.note || '', producer: state.currentProfile === 'scbd' ? 'veri' : state.currentProfile };
    client.items.push(item);
    saveClient(client);
    render();
    return item;
  }

  // Best-effort calendar sync: creating the event NEVER blocks or undoes the
  // session save above — this only runs after the session already exists.
  // On success, the created event's id is stashed on the item so a later edit
  // can move the SAME calendar event instead of creating a duplicate.
  function syncSessionToCalendar(client, item, studioKey, startDateIso, startTime, endDateIso, endTime, note) {
    if (!mcpNS) { showToast('Google Calendar nie jest jeszcze połączony. Zapis rozliczenia jest niezależny.', true); return; }
    var studio = studioByKey(studioKey);
    if (!studio || !studio.calendarId || !item) { showToast('Sesja zapisana, ale wybrane studio nie jest połączone z kalendarzem.', true); return; }
    var producerLabel = profileByKey(itemProducer(item || {})).label;
    var summary = producerLabel + ' + ' + client.name + (note ? ' (' + note + ')' : '');
    mcpNS.callTool('Google Calendar', 'create_event', {
      calendarId: studio.calendarId,
      itemId: item.id,
      summary: summary,
      startTime: startDateIso + 'T' + startTime + ':00',
      endTime: endDateIso + 'T' + endTime + ':00',
      timeZone: 'Europe/Warsaw',
      description: 'Dodano automatycznie z appki Rozliczenia.' + (note ? '\nNotatka: ' + note : '')
    }).then(function(res) {
      showToast('Dodano do kalendarza: ' + studio.label);
      var eventId = res && res.payload && res.payload.id;
      if (eventId && item && !res.durable) {
        item.googleEventId = eventId;
        item.googleCalendarId = studio.calendarId;
        saveClient(client);
      }
    }).catch(function(err) {
      var code = err && err.code;
      var msg = 'Sesja zapisana, ale NIE dodano do kalendarza';
      if (code === 'needs_reauth') msg += ' — połącz ponownie Google Calendar (Ustawienia → Google Calendar).';
      else if (code === 'server_not_connected' || code === 'selection_required') msg += ' — dodaj/wybierz Google Calendar w Ustawieniach → Konektory.';
      else if (code === 'consent_required' || code === 'not_in_manifest') msg += ' — zezwól tej stronie na dostęp do Google Calendar.';
      else if (code === 'tool_error') msg += ': ' + (err.message || 'narzędzie zgłosiło błąd.');
      else msg += (err && err.message ? ' (' + err.message + ')' : '.');
      showToast(msg, true);
    });
  }

  // ---------- generic modal ----------
  function openModal(opts) { state.modal = opts; renderModal(); }
  function closeModal() { state.modal = null; var e = document.getElementById('modalRoot'); if (e) e.remove(); }
  function renderModal() {
    var existing = document.getElementById('modalRoot'); if (existing) existing.remove();
    if (!state.modal) return;
    var m = state.modal;
    var wrap = document.createElement('div');
    wrap.id = 'modalRoot'; wrap.className = 'modal-overlay';
    wrap.innerHTML = '<div class="modal-box"><div class="modal-title">' + escapeHtml(m.title) + '</div><div class="modal-sub">' + m.sub + '</div><div class="modal-actions"><button class="modal-cancel" id="modalCancelBtn">Anuluj</button><button class="modal-confirm' + (m.danger ? ' danger' : '') + '" id="modalConfirmBtn">' + escapeHtml(m.confirmLabel) + '</button></div></div>';
    document.body.appendChild(wrap);
    document.getElementById('modalCancelBtn').onclick = closeModal;
    document.getElementById('modalConfirmBtn').onclick = function() { closeModal(); m.onConfirm(); };
  }
  function openChoiceModal(title, subtitle, options, onPick, onCancel) {
    var overlay = document.createElement('div'); overlay.className = 'modal-overlay';
    var btns = options.map(function(o, i) { return '<button class="choice-btn" data-idx="' + i + '"><span class="choice-label">' + escapeHtml(o.label) + '</span><span class="choice-desc">' + escapeHtml(o.desc) + '</span></button>'; }).join('');
    overlay.innerHTML = '<div class="modal-box"><div class="modal-title">' + escapeHtml(title) + '</div><div class="modal-sub">' + escapeHtml(subtitle) + '</div>' + btns + '<button class="modal-cancel" id="choiceCancelBtn" style="width:100%; margin-top:6px; border:none; border-radius:10px; padding:12px; font-size:14px; font-weight:600;">Anuluj</button></div>';
    document.body.appendChild(overlay);
    overlay.querySelectorAll('.choice-btn').forEach(function(b) { b.onclick = function() { var idx = Number(b.getAttribute('data-idx')); overlay.remove(); onPick(options[idx].value); }; });
    document.getElementById('choiceCancelBtn').onclick = function() { overlay.remove(); if (onCancel) onCancel(); };
  }
  function openPromptModal(title, subtitle, placeholder, defaultVal, confirmLabel, onConfirm) {
    var overlay = document.createElement('div'); overlay.className = 'modal-overlay';
    overlay.innerHTML = '<div class="modal-box"><div class="modal-title">' + escapeHtml(title) + '</div><div class="modal-sub">' + escapeHtml(subtitle) + '</div><input type="text" class="modal-input" id="promptInput" placeholder="' + escapeHtml(placeholder) + '" value="' + escapeHtml(defaultVal || '') + '"><div class="modal-actions"><button class="modal-cancel" id="promptCancelBtn">Anuluj</button><button class="modal-confirm" id="promptConfirmBtn">' + escapeHtml(confirmLabel) + '</button></div></div>';
    document.body.appendChild(overlay);
    var inp = document.getElementById('promptInput');
    setTimeout(function() { inp.focus(); }, 50);
    document.getElementById('promptCancelBtn').onclick = function() { overlay.remove(); };
    document.getElementById('promptConfirmBtn').onclick = function() { var v = inp.value.trim(); overlay.remove(); if (v) onConfirm(v); };
    inp.onkeydown = function(e) { if (e.key === 'Enter') document.getElementById('promptConfirmBtn').click(); };
  }
  function openItemFormModal(title, defaultPrice, onConfirm) {
    var overlay = document.createElement('div'); overlay.className = 'modal-overlay';
    overlay.innerHTML = '<div class="modal-box"><div class="modal-title">' + escapeHtml(title) + '</div><div class="modal-sub">Nazwa i cena (netto).</div>' +
      '<input type="text" class="modal-input" id="itemNameInput" placeholder="Nazwa">' +
      '<input type="number" class="modal-input" id="itemPriceInput" placeholder="PLN" value="' + Number(defaultPrice) + '">' +
      '<div class="modal-actions"><button class="modal-cancel" id="itemCancelBtn">Pomiń</button><button class="modal-confirm" id="itemConfirmBtn">Dalej</button></div></div>';
    document.body.appendChild(overlay);
    var nameInp = document.getElementById('itemNameInput'), priceInp = document.getElementById('itemPriceInput');
    setTimeout(function() { nameInp.focus(); }, 50);
    document.getElementById('itemCancelBtn').onclick = function() { overlay.remove(); };
    document.getElementById('itemConfirmBtn').onclick = function() {
      var name = nameInp.value.trim(); var price = priceInp.value;
      if (!name || price === '' || isNaN(Number(price))) return;
      overlay.remove();
      onConfirm(name, price);
    };
  }
  function openPaidChoiceModal(itemName, onDone) {
    openChoiceModal('Zapłacone?', '"' + itemName + '" — zaznacz status.', [
      { value: true, label: 'Tak, zapłacone', desc: 'Od razu oznaczę jako opłacone.' },
      { value: false, label: 'Jeszcze nie', desc: 'Zostanie w „do zapłaty".' }
    ], onDone, function() { onDone(false); });
  }
  function openNumberPromptModal(title, subtitle, defaultVal, confirmLabel, onConfirm) {
    var overlay = document.createElement('div'); overlay.className = 'modal-overlay';
    overlay.innerHTML = '<div class="modal-box"><div class="modal-title">' + escapeHtml(title) + '</div><div class="modal-sub">' + subtitle + '</div><input type="number" min="0" step="1" class="modal-input" id="numPromptInput" value="' + Number(defaultVal) + '"><div class="modal-actions"><button class="modal-cancel" id="numPromptCancelBtn">Anuluj</button><button class="modal-confirm" id="numPromptConfirmBtn">' + escapeHtml(confirmLabel) + '</button></div></div>';
    document.body.appendChild(overlay);
    var inp = document.getElementById('numPromptInput');
    setTimeout(function() { inp.focus(); inp.select(); }, 50);
    document.getElementById('numPromptCancelBtn').onclick = function() { overlay.remove(); };
    document.getElementById('numPromptConfirmBtn').onclick = function() {
      var v = Number(inp.value);
      if (inp.value === '' || isNaN(v) || v < 0) { inp.style.borderColor = '#d4685f'; return; }
      overlay.remove(); onConfirm(v);
    };
    inp.onkeydown = function(e) { if (e.key === 'Enter') document.getElementById('numPromptConfirmBtn').click(); };
  }

  // ---------- calendar helpers for edit / delete ----------
  function plWydarzen(n) {
    if (n === 1) return 'wydarzenie';
    var last = n % 10, tens = n % 100;
    return (last >= 2 && last <= 4 && (tens < 10 || tens >= 20)) ? 'wydarzenia' : 'wydarzeń';
  }
  function studioKeyForItem(item) {
    var s = item.googleCalendarId && STUDIO_OPTIONS.find(function(o) { return o.calendarId === item.googleCalendarId; });
    return s ? s.key : '';
  }
  function itemCalendarTimes(item) {
    var endDate = (item.sessionContinuous && item.sessionEndDate)
      ? item.sessionEndDate
      : (crossesMidnight(item.sessionStartTime, item.sessionEndTime) ? addDaysIso(item.sessionDate, 1) : item.sessionDate);
    return { startDate: item.sessionDate, startTime: item.sessionStartTime, endDate: endDate, endTime: item.sessionEndTime };
  }
  function calendarSummary(client, item, note) {
    return profileByKey(itemProducer(item)).label + ' + ' + client.name + (note ? ' (' + note + ')' : '');
  }
  function calendarDescription(note) {
    return 'Dodano automatycznie z appki Rozliczenia.' + (note ? '\nNotatka: ' + note : '');
  }

  // Removing a session from the app also removes its calendar event. Only events the app
  // created itself (we hold their id) in one of OUR studio calendars are ever deleted —
  // never the read-only Inspiracja owner calendar. The item is already in the Trash by now;
  // on success the trash copy is flagged so a later "Przywróć" can put the event back.
  function removeCalendarEventsFor(items) {
    var withEvents = items.filter(function(i) { return i && i.googleEventId; });
    if (!withEvents.length) return;
    if (!mcpNS) {
      showToast('Usunięto z appki, ale NIE połączono z Google Calendar — usuń ' + (withEvents.length === 1 ? 'wydarzenie' : withEvents.length + ' ' + plWydarzen(withEvents.length)) + ' z kalendarza ręcznie.', true);
      return;
    }
    Promise.all(withEvents.map(function(i) {
      if (!STUDIO_OPTIONS.some(function(o) { return o.calendarId === i.googleCalendarId; })) return Promise.resolve(false);
      return mcpNS.callTool('Google Calendar', 'delete_event', { calendarId: i.googleCalendarId, eventId: i.googleEventId, itemId: i.id })
        .then(function() { return true; }, function() { return false; });
    })).then(function(results) {
      var ok = 0;
      results.forEach(function(done, idx) {
        if (!done) return;
        ok++;
        var it = withEvents[idx];
        it.googleEventId = null;
        it.calendarEventDeleted = true;
        var entry = state.trash.find(function(tr) { return tr.data === it; });
        if (entry && dbNS && !mcpNS.durable) dbNS.collection('trash').doc(entry.id).set(entry).catch(function() {});
      });
      var failed = withEvents.length - ok;
      if (failed) showToast('Usunięto z appki, ale NIE udało się usunąć z kalendarza ' + failed + ' z ' + withEvents.length + ' ' + plWydarzen(withEvents.length) + ' — usuń je ręcznie.', true);
      else showToast(ok === 1 ? 'Usunięto też wydarzenie z kalendarza' : 'Usunięto też ' + ok + ' ' + plWydarzen(ok) + ' z kalendarza');
    });
  }
  function recreateCalendarEvent(client, item) {
    var studio = STUDIO_OPTIONS.find(function(o) { return o.calendarId === item.googleCalendarId; });
    if (!studio || !item.sessionDate || !item.sessionStartTime || !item.sessionEndTime) return;
    var t = itemCalendarTimes(item);
    syncSessionToCalendar(client, item, studio.key, t.startDate, t.startTime, t.endDate, t.endTime, item.sessionNote || '');
  }
  // Move the existing event using Google Calendar's native events.move method.
  function moveEventToStudio(client, item, newStudioKey, t, note) {
    var studio = studioByKey(newStudioKey);
    if (!studio || !studio.calendarId) { showToast('Wybrane studio nie jest połączone. Wydarzenie pozostało bez zmian.', true); return; }
    mcpNS.callTool('Google Calendar', 'move_event', {
      calendarId: item.googleCalendarId, eventId: item.googleEventId, itemId: item.id, destination: studio.calendarId,
      details: {summary: calendarSummary(client,item,note),description: calendarDescription(note),
      startTime: t.startDate+'T'+t.startTime+':00',endTime:t.endDate+'T'+t.endTime+':00',timeZone:'Europe/Warsaw'}
    }).then(function(res) {
      var newId = res && res.payload && res.payload.id;
      if (!newId) throw new Error('brak id przeniesionego wydarzenia');
      if(res.durable){showToast('Przeniesiono wydarzenie; aktualizacja godzin w kolejce.');return;}
      item.googleEventId = newId;
      item.googleCalendarId = studio.calendarId;
      saveClient(client);
      return mcpNS.callTool('Google Calendar', 'update_event', {
        calendarId: studio.calendarId, eventId: newId, itemId: item.id,
        summary: calendarSummary(client, item, note), description: calendarDescription(note),
        startTime: t.startDate + 'T' + t.startTime + ':00', endTime: t.endDate + 'T' + t.endTime + ':00', timeZone: 'Europe/Warsaw'
      }).then(function(){ showToast('Przeniesiono wydarzenie do: ' + studio.label); },function(err){showToast('Przeniesiono wydarzenie, ale sprawdź jego godziny w Google Calendar: '+err.message,true);});
    }).catch(function(err) {
      showToast('Zapisano w appce, ale nie potwierdzono przeniesienia wydarzenia. Sprawdź Google Calendar: ' + err.message, true);
    });
  }

  // Edit for non-session items (Bity, Mixy, Teksty, Podcasty): name and price.
  function openEditItemModal(client, item) {
    var overlay = document.createElement('div'); overlay.className = 'modal-overlay';
    overlay.innerHTML = '<div class="modal-box"><div class="modal-title">Edytuj pozycję</div><div class="modal-sub">' + escapeHtml(item.category) + ' · ' + escapeHtml(client.name) + '</div>' +
      '<label class="edit-label">Nazwa</label><input type="text" class="modal-input" id="eiName" value="' + escapeAttr(item.name) + '">' +
      '<label class="edit-label">Cena (zł)</label><input type="number" min="0" step="1" class="modal-input" id="eiPrice" value="' + Number(item.price) + '">' +
      '<div class="field-error" id="eiErr"></div>' +
      '<div class="modal-actions"><button class="modal-cancel" id="eiCancel">Anuluj</button><button class="modal-confirm" id="eiSave">Zapisz</button></div></div>';
    document.body.appendChild(overlay);
    document.getElementById('eiCancel').onclick = function() { overlay.remove(); };
    document.getElementById('eiSave').onclick = function() {
      var name = document.getElementById('eiName').value.trim();
      var priceRaw = document.getElementById('eiPrice').value;
      var price = Number(priceRaw);
      var err = document.getElementById('eiErr');
      if (!name) { err.textContent = 'Podaj nazwę pozycji.'; err.classList.add('show'); return; }
      if (priceRaw === '' || isNaN(price) || price < 0) { err.textContent = 'Podaj poprawną cenę (liczba, min. 0).'; err.classList.add('show'); return; }
      overlay.remove();
      item.name = name;
      item.price = price;
      saveClient(client);
      showToast('Zaktualizowano pozycję');
      render();
    };
  }

  // Full edit of an already-booked session: date(s), hours, studio, note and price —
  // everything that can be typed when adding one. The calendar event follows.
  function openEditSessionFlow(client, item) {
    if (!item.sessionDate || !item.sessionStartTime || !item.sessionEndTime) {
      showToast('Ta sesja nie ma zapisanych dat i godzin, więc nie da się jej edytować. Usuń ją i dodaj od nowa.', true);
      return;
    }
    var isCont = !!item.sessionContinuous;
    var hadEvent = !!item.googleEventId;
    var origStudio = studioKeyForItem(item);
    var origNote = item.sessionNote || '';
    var studioLocked = hadEvent && !origStudio;
    var origEndDate = item.sessionEndDate || item.sessionDate;
    var studioOpts = studioLocked
      ? '<option value="">Bez zmiany (wydarzenie w innym kalendarzu)</option>'
      : (hadEvent ? '' : '<option value="">Nie dodawaj do kalendarza</option>') + STUDIO_OPTIONS.map(function(o) {
          return '<option value="' + o.key + '"' + (o.key === origStudio ? ' selected' : '') + '>' + escapeHtml(o.label) + '</option>';
        }).join('');
    var overlay = document.createElement('div'); overlay.className = 'modal-overlay';
    overlay.innerHTML = '<div class="modal-box"><div class="modal-title">Edytuj sesję</div><div class="modal-sub">' + escapeHtml(client.name) + '</div>' +
      '<label class="edit-label">' + (isCont ? 'Data startu' : 'Data') + '</label><input type="date" class="modal-input" id="esDate" value="' + item.sessionDate + '">' +
      (isCont ? '<label class="edit-label">Data końca</label><input type="date" class="modal-input" id="esEndDate" value="' + origEndDate + '">' : '') +
      '<div class="edit-row"><div><label class="edit-label">Start</label><input type="time" class="modal-input" id="esStart" value="' + item.sessionStartTime + '"></div>' +
      '<div><label class="edit-label">Koniec</label><input type="time" class="modal-input" id="esEnd" value="' + item.sessionEndTime + '"></div></div>' +
      '<label class="edit-label">Rozliczenie</label><select class="modal-input" id="esMode"><option value="">Automatycznie (wg godzin i pory nocnej)</option><option value="dzien">Dzienne (stawka za dzień)</option><option value="godzina">Godzinowe (stawka za godzinę)</option></select>' +
      '<label class="edit-label">Studio (kalendarz)</label><select class="modal-input" id="esStudio"' + (studioLocked ? ' disabled' : '') + '>' + studioOpts + '</select>' +
      '<label class="edit-label">Notatka</label><input type="text" class="modal-input" id="esNote" placeholder="opcjonalnie" value="' + escapeAttr(origNote) + '">' +
      '<div class="sesja-summary" id="esInfo" style="margin:0 0 12px;"></div>' +
      '<label class="edit-label">Cena (zł)</label><input type="number" min="0" step="1" class="modal-input" id="esPrice" style="margin-bottom:8px;" value="' + Number(item.price) + '">' +
      '<label class="free-toggle" style="margin:0 0 12px;"><input type="checkbox" id="esFree">Sesja gratis (0 zł)</label>' +
      '<div class="field-error" id="esErr"></div>' +
      '<div class="modal-actions"><button class="modal-cancel" id="esCancel">Anuluj</button><button class="modal-confirm" id="esSave">Zapisz</button></div></div>';
    document.body.appendChild(overlay);
    function q(id) { return document.getElementById(id); }
    var dateInp = q('esDate'), endDateInp = q('esEndDate'), startInp = q('esStart'), endInp = q('esEnd');
    var priceInp = q('esPrice'), freeInp = q('esFree'), infoEl = q('esInfo'), errEl = q('esErr');
    var priceEdited = false;
    var modeInp = q('esMode');
    modeInp.value = (item.sessionModeForced && (item.sessionMode === 'dzien' || item.sessionMode === 'godzina')) ? item.sessionMode : '';
    freeInp.checked = Number(item.price) === 0;
    priceInp.readOnly = freeInp.checked;

    function calc() {
      var d = dateInp.value, st = startInp.value, en = endInp.value;
      if (!d || !st || !en) return { ok: false, error: 'Uzupełnij datę i godziny.' };
      var endDate;
      if (isCont) {
        endDate = endDateInp.value;
        if (!endDate) return { ok: false, error: 'Uzupełnij datę końca.' };
        if (endDate < d) return { ok: false, error: 'Data końca jest przed datą startu.' };
      } else {
        endDate = crossesMidnight(st, en) ? addDaysIso(d, 1) : d;
      }
      var hours = spanHours(d, st, endDate, en);
      if (hours <= 0) return { ok: false, error: 'Koniec musi być po starcie.' };
      var days = isCont ? Math.round((new Date(endDate) - new Date(d)) / 86400000) + 1 : 1;
      var isNight = overlapsNight(d, st, endDate, en);
      var autoMode = isNight ? 'godzina' : ((hours / days) >= DAILY_THRESHOLD_HOURS ? 'dzien' : 'godzina');
      var forcedMode = modeInp.value;
      var mode = forcedMode || autoMode;
      var suggested = mode === 'dzien' ? effectiveRate(client, 'sesjaDzien') * days : effectiveRate(client, 'sesjaH') * hours;
      return { ok: true, startDate: d, endDate: endDate, start: st, end: en, hours: hours, days: days, isNight: isNight, mode: mode, forced: !!forcedMode, suggested: suggested };
    }
    function updateInfo() {
      var c = calc();
      if (!c.ok) { infoEl.textContent = c.error; return; }
      infoEl.innerHTML = escapeHtml(fmtHours(c.hours)) + (c.forced ? (c.mode === 'dzien' ? ' — stawka dzienna (wybrana ręcznie)' : ' — stawka godzinowa (wybrana ręcznie)') : (c.isNight ? ' 🌙 pora nocna — stawka godzinowa' : (c.mode === 'dzien' ? ' — stawka dzienna' : ' — stawka godzinowa'))) +
        '<br>Cena ze stawki: ' + escapeHtml(fmt(Math.round(c.suggested))) + ' (było: ' + escapeHtml(fmt(item.price)) + ')';
    }
    // Changing the term re-suggests the price from the rates, unless the price was typed by hand.
    function onTermChange() {
      var c = calc();
      if (c.ok && !priceEdited && !freeInp.checked) priceInp.value = Math.round(c.suggested);
      updateInfo();
    }
    [dateInp, endDateInp, startInp, endInp].forEach(function(el) { if (el) el.onchange = onTermChange; });
    // Zmiana trybu rozliczenia podstawia cenę ze stawki od nowa (potem można ją nadpisać ręcznie).
    modeInp.onchange = function() { priceEdited = false; onTermChange(); };
    priceInp.oninput = function() { priceEdited = true; };
    freeInp.onchange = function() {
      priceInp.readOnly = freeInp.checked;
      if (freeInp.checked) { priceInp.value = 0; return; }
      priceEdited = false;
      var c = calc();
      priceInp.value = c.ok ? Math.round(c.suggested) : Number(item.price);
    };
    updateInfo();

    q('esCancel').onclick = function() { overlay.remove(); };
    q('esSave').onclick = function() {
      var c = calc();
      if (!c.ok) { errEl.textContent = c.error; errEl.classList.add('show'); return; }
      var price = freeInp.checked ? 0 : Number(priceInp.value);
      if (priceInp.value === '' || isNaN(price) || price < 0) { errEl.textContent = 'Podaj poprawną cenę (liczba, min. 0).'; errEl.classList.add('show'); return; }
      var note = q('esNote').value.trim();
      var newStudioKey = studioLocked ? '' : q('esStudio').value;
      overlay.remove();

      item.sessionDate = c.startDate;
      item.sessionStartTime = c.start;
      item.sessionEndTime = c.end;
      if (isCont) item.sessionEndDate = c.endDate;
      item.sessionHours = c.hours;
      item.sessionMode = c.mode;
      if (c.forced) item.sessionModeForced = true; else delete item.sessionModeForced;
      item.sessionNote = note;
      item.price = price;
      item.name = isCont ? formatContinuousLabel(c.startDate, c.start, c.endDate, c.end, note) : formatSessionLabel(c.startDate, note, c.start, c.end);
      saveClient(client);
      showToast('Zaktualizowano sesję');
      render();

      var t = itemCalendarTimes(item);
      if (!mcpNS) {
        if (hadEvent || newStudioKey) showToast('Zapisano w appce, ale NIE połączono z Google Calendar — kalendarza nie ruszyłem.', true);
        return;
      }
      if (!hadEvent) {
        if (newStudioKey) syncSessionToCalendar(client, item, newStudioKey, t.startDate, t.startTime, t.endDate, t.endTime, note);
        else showToast('Zapisano. Ta sesja nie miała powiązanego wydarzenia w kalendarzu, więc nic tam nie zmieniłem.');
        return;
      }
      if (newStudioKey && newStudioKey !== origStudio) { moveEventToStudio(client, item, newStudioKey, t, note); return; }
      var payload = {
        eventId: item.googleEventId,
        itemId: item.id,
        calendarId: item.googleCalendarId,
        startTime: t.startDate + 'T' + t.startTime + ':00',
        endTime: t.endDate + 'T' + t.endTime + ':00',
        timeZone: 'Europe/Warsaw'
      };
      // Title and description are touched only when the note changed, so manual edits made in the calendar survive.
      if (note !== origNote) { payload.summary = calendarSummary(client, item, note); payload.description = calendarDescription(note); }
      mcpNS.callTool('Google Calendar', 'update_event', payload).then(function() {
        showToast('Zmieniono też wydarzenie w kalendarzu');
      }).catch(function(err) {
        showToast('Zapisano w appce, ale NIE udało się zmienić wydarzenia w kalendarzu' + (err && err.message ? ': ' + err.message : '.'), true);
      });
    };
  }

  function offerFollowupItems(clientId) {
    openChoiceModal('Dodać coś jeszcze z tej sesji?', 'Możesz od razu dopisać usługi sprzedane przy okazji.', [
      { value: 'Bity', label: '+ Bit', desc: 'Dodaj pozycję w kategorii Bity.' },
      { value: 'Mixy', label: '+ Mix', desc: 'Dodaj pozycję w kategorii Mixy.' },
      { value: 'Teksty', label: '+ Tekst', desc: 'Dodaj pozycję w kategorii Teksty.' },
      { value: 'Podcasty', label: '+ Podcast', desc: 'Dodaj pozycję w kategorii Podcasty.' }
    ], function(cat) {
      var client = state.clients.find(function(c) { return c.id === clientId; });
      var rateKey = CATEGORY_KEY[cat];
      openItemFormModal('Nowa pozycja: ' + cat, effectiveRate(client, rateKey), function(name, price) {
        openPaidChoiceModal(name, function(paidNow) {
          addItem(clientId, cat, name, price, paidNow);
          offerFollowupItems(clientId);
        });
      });
    }, function() {});
  }

  // ---------- calendar & time pickers ----------
  function openCalendarPicker(initialDates, onDone) {
    var initialIso = initialDates && initialDates[0] ? initialDates[0] : todayIsoLocal();
    var parts = initialIso.split('-').map(Number);
    var viewYear = parts[0], viewMonth = parts[1] - 1;
    var todayIso = todayIsoLocal();
    var anchorIso = null, hoverIso = null, pressTimer = null, dragging = false, pressedIso = null, closed = false, startX = 0, startY = 0;

    var overlay = document.createElement('div'); overlay.className = 'modal-overlay calendar-sheet-overlay';
    overlay.innerHTML = '<div class="calendar-box"><div class="sheet-grabber"></div><div class="calendar-header"><button class="calendar-nav-btn" id="calPrev">‹</button><div class="cal-title" id="calTitle"></div><button class="calendar-nav-btn" id="calNext">›</button></div><div class="cal-view-toggle" id="calViewToggle"><button type="button" class="active" data-view="month">Miesiąc</button><button type="button" data-view="week">Tydzień</button><button type="button" data-view="day">Dzień</button></div>' + hint('Stuknij, żeby zaznaczyć dzień (zobaczysz poniżej co tam już jest). Przytrzymaj i przeciągnij po kilku dniach naraz, albo przesuń w lewo/prawo, żeby zmienić miesiąc. Podwójnie stuknij dzień (albo użyj przełącznika powyżej), żeby zobaczyć siatkę godzin z blokami wydarzeń — tam też można uszczypnąć dwoma palcami, żeby przybliżyć/oddalić. Na koniec dotknij „Dodaj".', 'margin-bottom:10px;') + '<div class="calendar-legend">' + ALL_DISPLAY_CALENDARS.map(function(s) { return '<span><span class="dot" style="background:' + s.color + '"></span>' + s.label + '</span>'; }).join('') + '</div><div id="calBody"></div><div class="calendar-agenda" id="calAgenda"></div><div class="calendar-actions"><button class="calendar-cancel-btn" id="calCancel">Anuluj</button><button class="calendar-confirm-btn" id="calConfirm" disabled>Dodaj</button></div></div>';
    document.body.appendChild(overlay);

    // Pinch with two fingers anywhere on the sheet to zoom between month → week → day,
    // same direction as Apple Calendar (spread apart = zoom in to more detail).
    var pinchStartDist = 0, pinching = false;
    function touchDist(touches) {
      var dx = touches[0].clientX - touches[1].clientX, dy = touches[0].clientY - touches[1].clientY;
      return Math.sqrt(dx * dx + dy * dy);
    }
    function onPinchStart(e) {
      if (e.touches.length === 2) {
        pinching = true; pinchStartDist = touchDist(e.touches);
        dragging = false; pressedIso = null; clearTimeout(pressTimer);
      }
    }
    function onPinchMove(e) {
      if (!pinching || e.touches.length !== 2) return;
      e.preventDefault();
      var ratio = touchDist(e.touches) / pinchStartDist;
      if (ratio > 1.3) {
        pinching = false;
        if (calView === 'month') { calView = 'week'; if (!dayViewIso) dayViewIso = todayIso; buildGrid(); }
        else if (calView === 'week') { calView = 'day'; buildGrid(); }
        if (navigator.vibrate) navigator.vibrate(10);
      } else if (ratio < 0.75) {
        pinching = false;
        if (calView === 'day') { calView = 'week'; buildGrid(); }
        else if (calView === 'week') { calView = 'month'; buildGrid(); }
        if (navigator.vibrate) navigator.vibrate(10);
      }
    }
    function onPinchEnd(e) { if (e.touches.length < 2) pinching = false; }
    var pinchTarget = overlay.querySelector('.calendar-box');
    pinchTarget.addEventListener('touchstart', onPinchStart, { passive: true });
    pinchTarget.addEventListener('touchmove', onPinchMove, { passive: false });
    pinchTarget.addEventListener('touchend', onPinchEnd, { passive: true });
    pinchTarget.addEventListener('touchcancel', onPinchEnd, { passive: true });

    function rangeBetween(a, b) {
      var lo = a < b ? a : b, hi = a < b ? b : a, out = [], cur = lo, guard = 0;
      while (cur <= hi && guard < 400) { out.push(cur); cur = addDaysIso(cur, 1); guard++; }
      return out;
    }
    function currentSelection() {
      if (anchorIso && hoverIso) return rangeBetween(anchorIso, hoverIso);
      if (anchorIso) return [anchorIso];
      return initialDates || [];
    }
    var dayViewIso = null, lastTapIso = null, lastTapTime = 0;
    var calView = 'month'; // 'month' | 'week' | 'day'
    var GRID_START_HOUR = 6, GRID_END_HOUR = 24, HOUR_HEIGHT = 52;
    function weekStartIso(iso) {
      var d = new Date(iso + 'T00:00:00');
      var dow = (d.getDay() + 6) % 7; // 0 = Monday
      d.setDate(d.getDate() - dow);
      return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    }
    function buildGrid() {
      var toggleWrap = document.getElementById('calViewToggle');
      if (toggleWrap) toggleWrap.querySelectorAll('button').forEach(function(b) { b.classList.toggle('active', b.getAttribute('data-view') === calView); });
      if (calView === 'week') {
        var anchor = dayViewIso || todayIso;
        var wStart = weekStartIso(anchor);
        var days = []; for (var wi = 0; wi < 7; wi++) days.push(addDaysIso(wStart, wi));
        document.getElementById('calTitle').textContent = formatIsoDateDisplay(days[0]).slice(0, -5) + '–' + formatIsoDateDisplay(days[6]);
        var bodyElW = document.getElementById('calBody');
        cleanup();
        bodyElW.innerHTML = timeGridHtml(days);
        wireTimeGridTaps();
        updateAddButtonState();
        renderAgendaForSelection();
        fetchMonthEvents(Number(wStart.slice(0, 4)), Number(wStart.slice(5, 7)) - 1);
        var nextM = Number(days[6].slice(5, 7)) - 1;
        if (nextM !== Number(wStart.slice(5, 7)) - 1) fetchMonthEvents(Number(days[6].slice(0, 4)), nextM);
        return;
      }
      if (calView === 'day') {
        document.getElementById('calTitle').textContent = formatIsoDateDisplay(dayViewIso || todayIso);
        var bodyElD = document.getElementById('calBody');
        cleanup();
        bodyElD.innerHTML = timeGridHtml([dayViewIso || todayIso]);
        wireTimeGridTaps();
        updateAddButtonState();
        renderAgendaForSelection();
        var dayAnchor=dayViewIso || todayIso;
        fetchMonthEvents(Number(dayAnchor.slice(0,4)),Number(dayAnchor.slice(5,7))-1);
        return;
      }
      document.getElementById('calTitle').textContent = MONTH_NAMES[viewMonth] + ' ' + viewYear;
      var bodyEl = document.getElementById('calBody');
      var firstIdx = (new Date(viewYear, viewMonth, 1).getDay() + 6) % 7;
      var totalDays = new Date(viewYear, viewMonth + 1, 0).getDate();
      var prevY = viewMonth === 0 ? viewYear - 1 : viewYear, prevM = viewMonth === 0 ? 11 : viewMonth - 1;
      var prevTotal = new Date(prevY, prevM + 1, 0).getDate();
      var nextY = viewMonth === 11 ? viewYear + 1 : viewYear, nextM = viewMonth === 11 ? 0 : viewMonth + 1;
      function iso(y, m, d) { return y + '-' + String(m + 1).padStart(2, '0') + '-' + String(d).padStart(2, '0'); }
      var cells = [];
      for (var i = 0; i < firstIdx; i++) { var pd = prevTotal - firstIdx + 1 + i; cells.push({ iso: iso(prevY, prevM, pd), label: pd, other: true }); }
      for (var d = 1; d <= totalDays; d++) cells.push({ iso: iso(viewYear, viewMonth, d), label: d, other: false });
      var remaining = 42 - cells.length;
      for (var n = 1; n <= remaining; n++) cells.push({ iso: iso(nextY, nextM, n), label: n, other: true });
      bodyEl.innerHTML = '<div class="calendar-weekdays">' + WEEKDAY_LABELS.map(function(w) { return '<span>' + w + '</span>'; }).join('') + '</div><div class="calendar-grid" id="calGrid"></div>';
      document.getElementById('calGrid').innerHTML = cells.map(function(c) {
        var cls = 'calendar-day' + (c.other ? ' other-month' : '') + (c.iso === todayIso ? ' today' : '');
        return '<button type="button" class="' + cls + '" data-iso="' + c.iso + '">' + c.label + '</button>';
      }).join('');
      attachGridListeners();
      updateHighlight();
      updateAddButtonState();
      renderAgendaForSelection();
      fetchMonthEvents(viewYear, viewMonth);
    }
    function timeGridHtml(days) {
      var totalHours = GRID_END_HOUR - GRID_START_HOUR;
      var gridHeight = totalHours * HOUR_HEIGHT;
      var hourLabels = '', hourLines = '';
      for (var h = GRID_START_HOUR; h <= GRID_END_HOUR; h++) {
        var top = (h - GRID_START_HOUR) * HOUR_HEIGHT;
        hourLabels += '<div class="tg-hour-label" style="top:' + (top - 6) + 'px;">' + String(h).padStart(2, '0') + ':00</div>';
        hourLines += '<div class="tg-hour-line" style="top:' + top + 'px;"></div>';
      }
      var isWeek = days.length > 1;
      var headerHtml = isWeek ? '<div class="tg-header"><div class="tg-header-spacer"></div>' + days.map(function(d) {
        var dt = new Date(d + 'T00:00:00');
        var wd = WEEKDAY_LABELS[(dt.getDay() + 6) % 7];
        return '<div class="tg-header-col' + (d === todayIso ? ' today' : '') + '" data-iso="' + d + '">' + wd + '<br><strong>' + Number(d.slice(8, 10)) + '</strong></div>';
      }).join('') + '</div>' : '';
      var columns = days.map(function(dayIso) {
        var dayEvs = allCachedEvents().filter(function(ev) {
          var raw = (ev.start && (ev.start.date || ev.start.dateTime)) || '';
          return raw.slice(0, 10) === dayIso;
        });
        var timedEvs = dayEvs.filter(function(ev) { return ev.start.dateTime; });
        var allDayEvs = dayEvs.filter(function(ev) { return ev.start.date && !ev.start.dateTime; });
        var gridStartMin = GRID_START_HOUR * 60;
        var withTimes = timedEvs.map(function(ev) {
          var startMin = timeToMinutes(ev.start.dateTime.slice(11, 16));
          var endStr = ev.end && ev.end.dateTime ? ev.end.dateTime.slice(11, 16) : ev.start.dateTime.slice(11, 16);
          var endMin = timeToMinutes(endStr);
          if (endMin <= startMin) endMin = GRID_END_HOUR * 60;
          return { ev: ev, startMin: startMin, endMin: endMin, endStr: endStr };
        }).sort(function(a, b) { return a.startMin - b.startMin; });
        // Simple greedy column-packing so overlapping events sit side by side
        // instead of hiding behind each other — same idea as Apple Calendar.
        var packCols = [];
        withTimes.forEach(function(item) {
          var placed = false;
          for (var ci = 0; ci < packCols.length; ci++) {
            if (packCols[ci] <= item.startMin) { packCols[ci] = item.endMin; item._col = ci; placed = true; break; }
          }
          if (!placed) { item._col = packCols.length; packCols.push(item.endMin); }
        });
        var totalCols = Math.max(packCols.length, 1);
        var blocksHtml = withTimes.map(function(item) {
          var ev = item.ev;
          var top = Math.max(0, ((item.startMin - gridStartMin) / 60) * HOUR_HEIGHT);
          var bottom = Math.min(gridHeight, ((item.endMin - gridStartMin) / 60) * HOUR_HEIGHT);
          var minHeight = Math.max(bottom - top, 18);
          var leftPct = (item._col / totalCols) * 100;
          var widthPct = (1 / totalCols) * 100;
          return '<div class="tg-block' + (isWeek ? ' tg-block-week' : '') + '" style="top:' + top.toFixed(0) + 'px; min-height:' + minHeight.toFixed(0) + 'px; left:calc(' + leftPct.toFixed(2) + '% + 1px); width:calc(' + widthPct.toFixed(2) + '% - 2px); background:' + ev._studio.color + ';"><div class="tg-block-title">' + escapeHtml(ev.summary || '(bez tytułu)') + '</div>' + (!isWeek ? '<div class="tg-block-time">' + ev.start.dateTime.slice(11, 16) + '–' + item.endStr + '</div>' : '') + '</div>';
        }).join('');
        var allDayHtml = allDayEvs.map(function(ev) { return '<div class="tg-allday" style="background:' + ev._studio.color + ';">' + escapeHtml(ev.summary || '') + '</div>'; }).join('');
        return '<div class="tg-col" data-iso="' + dayIso + '">' + allDayHtml + '<div class="tg-col-body" style="height:' + gridHeight + 'px;">' + blocksHtml + '</div></div>';
      }).join('');
      return '<div class="time-grid-wrap">' + headerHtml + '<div class="tg-body"><div class="tg-hours" style="height:' + gridHeight + 'px;">' + hourLabels + '</div><div class="tg-lines-wrap" style="height:' + gridHeight + 'px;">' + hourLines + '<div class="tg-cols">' + columns + '</div></div></div></div>';
    }
    function wireTimeGridTaps() {
      document.querySelectorAll('.tg-col, .tg-header-col').forEach(function(el) {
        el.onclick = function() {
          var iso = el.getAttribute('data-iso');
          anchorIso = iso; hoverIso = null; dayViewIso = iso;
          selectDates(currentSelection());
        };
      });
      var wrap = document.querySelector('.tg-lines-wrap');
      if (wrap) {
        var nowMin = new Date().getHours() * 60 + new Date().getMinutes();
        var gridStartMin = GRID_START_HOUR * 60, gridEndMin = GRID_END_HOUR * 60;
        if (nowMin >= gridStartMin && nowMin <= gridEndMin && days_includes_today()) {
          var lineTop = ((nowMin - gridStartMin) / 60) * HOUR_HEIGHT;
          var nowLine = document.createElement('div');
          nowLine.className = 'tg-now-line';
          nowLine.style.top = lineTop + 'px';
          wrap.querySelector('.tg-cols').appendChild(nowLine);
        }
        setTimeout(function() { wrap.scrollTop = Math.max(0, ((nowMin - gridStartMin) / 60) * HOUR_HEIGHT - 100); }, 0);
      }
      function days_includes_today() {
        return !!document.querySelector('.tg-col[data-iso="' + todayIso + '"]');
      }
    }
    var eventCache = {}, eventLoadOk = {};
    function fetchMonthEvents(year, month) {
      if (!mcpNS) { renderAgendaForSelection(); return; }
      var monthKey = year + '-' + String(month + 1).padStart(2, '0');
      if (eventCache[monthKey]) { renderDots(eventCache[monthKey]); renderAgendaForSelection(); return; }
      var nextMonth = month === 11 ? 0 : month + 1, nextYear = month === 11 ? year + 1 : year;
      var startTime = year + '-' + String(month + 1).padStart(2, '0') + '-01T00:00:00';
      var endTime = nextYear + '-' + String(nextMonth + 1).padStart(2, '0') + '-01T00:00:00';
      var available = ALL_DISPLAY_CALENDARS.filter(function(s) { return !!s.calendarId; });
      var failed = false;
      var calls = available.map(function(s) {
        return mcpNS.callTool('Google Calendar', 'list_events', {
          calendarId: s.calendarId, startTime: startTime, endTime: endTime, timeZone: 'Europe/Warsaw', pageSize: 250
        }).then(function(res) {
          var events = (res.payload && res.payload.events) || [];
          return events.map(function(ev) { ev._studio = s; return ev; });
        }).catch(function() { failed = true; return []; });
      });
      Promise.all(calls).then(function(results) {
        var merged = [].concat.apply([], results);
        eventCache[monthKey] = merged;
        eventLoadOk[monthKey] = !failed && available.length === ALL_DISPLAY_CALENDARS.length;
        if (!closed) {
          if (calView !== 'month') buildGrid();
          else if (viewYear === year && viewMonth === month) { renderDots(merged); renderAgendaForSelection(); }
        }
      });
    }
    function allCachedEvents() {
      var merged = [];
      Object.keys(eventCache).forEach(function(k) { merged = merged.concat(eventCache[k]); });
      return merged;
    }
    function renderDots(events) {
      var byDate = {};
      events.forEach(function(ev) {
        var raw = (ev.start && (ev.start.date || ev.start.dateTime)) || '';
        var dateIso = raw.slice(0, 10);
        if (!dateIso) return;
        (byDate[dateIso] = byDate[dateIso] || []).push(ev);
      });
      document.querySelectorAll('#calGrid .calendar-day').forEach(function(btn) {
        var old = btn.querySelector('.cal-dots'); if (old) old.remove();
        var evs = byDate[btn.getAttribute('data-iso')];
        if (!evs || !evs.length) return;
        var seen = {}; var dotsHtml = '';
        evs.forEach(function(ev) { if (!seen[ev._studio.key]) { seen[ev._studio.key] = true; dotsHtml += '<span class="cal-dot" style="background:' + ev._studio.color + '"></span>'; } });
        var dotsEl = document.createElement('div');
        dotsEl.className = 'cal-dots';
        dotsEl.innerHTML = dotsHtml;
        btn.appendChild(dotsEl);
      });
    }
    function renderAgendaForSelection() {
      var agendaEl = document.getElementById('calAgenda');
      if (!agendaEl) return;
      var selectedDates = currentSelection();
      if (!mcpNS) { agendaEl.innerHTML = '<div class="cal-agenda-empty">Google Calendar niepołączony. Dostępność terminów nie jest potwierdzona.</div>'; return; }
      if (selectedDates.length === 0) { agendaEl.innerHTML = '<div class="cal-agenda-empty">Wybierz dzień (albo kilka), żeby zobaczyć co już tam jest.</div>'; return; }
      var byDate = {};
      allCachedEvents().forEach(function(ev) {
        var raw = (ev.start && (ev.start.date || ev.start.dateTime)) || '';
        var dateIso = raw.slice(0, 10);
        if (selectedDates.indexOf(dateIso) === -1) return;
        (byDate[dateIso] = byDate[dateIso] || []).push(ev);
      });
      agendaEl.innerHTML = (selectedDates.some(function(d){return !eventLoadOk[d.slice(0,7)];}) ? '<div class="cal-agenda-empty">Dostępność może być niepełna — nie wszystkie kalendarze zostały odczytane.</div>' : '') + selectedDates.map(function(d) {
        var items = (byDate[d] || []).slice().sort(function(a, b) {
          return (a.start.dateTime || a.start.date || '').localeCompare(b.start.dateTime || b.start.date || '');
        });
        var rows = items.length
          ? items.map(function(ev) {
              var timeLabel = ev.start.dateTime ? (ev.start.dateTime.slice(11, 16) + '–' + (ev.end && ev.end.dateTime ? ev.end.dateTime.slice(11, 16) : '?')) : 'cały dzień';
              return '<div class="cal-agenda-row"><span class="cal-dot" style="background:' + ev._studio.color + '"></span><span class="cal-agenda-time">' + timeLabel + '</span><span class="cal-agenda-title">' + escapeHtml(ev.summary || '(bez tytułu)') + '</span></div>';
            }).join('')
          : '<div class="cal-agenda-row"><span class="cal-agenda-title">' + (eventLoadOk[d.slice(0,7)] ? 'Brak wydarzeń w podłączonych kalendarzach.' : 'Nie potwierdzono dostępności — sprawdź Google Calendar.') + '</span></div>';
        return '<div class="cal-agenda-day"><div class="cal-agenda-date">' + formatIsoDateDisplay(d) + '</div>' + rows + '</div>';
      }).join('');
    }
    function updateHighlight() {
      var sel = currentSelection();
      document.querySelectorAll('#calGrid .calendar-day').forEach(function(btn) {
        btn.classList.toggle('selected', sel.indexOf(btn.getAttribute('data-iso')) !== -1);
      });
    }
    function isoFromPoint(x, y) {
      var el = document.elementFromPoint(x, y);
      var btn = el && el.closest ? el.closest('.calendar-day') : null;
      return btn ? btn.getAttribute('data-iso') : null;
    }
    function onTouchStart(e) {
      if (closed) return;
      var t = e.touches[0]; var iso = isoFromPoint(t.clientX, t.clientY);
      if (!iso) return;
      pressedIso = iso; startX = t.clientX; startY = t.clientY; dragging = false;
      clearTimeout(pressTimer);
      pressTimer = setTimeout(function() {
        if (closed || pressedIso === null) return;
        dragging = true; anchorIso = pressedIso; hoverIso = pressedIso;
        updateHighlight();
        if (navigator.vibrate) navigator.vibrate(15);
      }, 300);
    }
    function onTouchMove(e) {
      if (closed || pressedIso === null) return;
      var t = e.touches[0];
      if (!dragging) {
        if (Math.abs(t.clientX - startX) > 12 || Math.abs(t.clientY - startY) > 12) { clearTimeout(pressTimer); pressedIso = null; }
        return;
      }
      e.preventDefault();
      var iso = isoFromPoint(t.clientX, t.clientY);
      if (iso && iso !== hoverIso) { hoverIso = iso; updateHighlight(); }
    }
    function onTouchEnd(e) {
      if (closed) return;
      clearTimeout(pressTimer);
      if (dragging) {
        dragging = false;
        selectDates(currentSelection());
      } else if (pressedIso !== null) {
        var now = Date.now();
        var isDoubleTap = lastTapIso === pressedIso && (now - lastTapTime) < 350;
        anchorIso = pressedIso; hoverIso = null;
        if (isDoubleTap) {
          lastTapIso = null; lastTapTime = 0;
          dayViewIso = pressedIso;
          calView = 'day';
          buildGrid();
        } else {
          lastTapIso = pressedIso; lastTapTime = now;
          selectDates(currentSelection());
        }
      } else if (e && e.changedTouches && e.changedTouches[0]) {
        // pressedIso was already cleared (see onTouchMove) because the finger moved
        // before the long-press timer fired — a quick horizontal flick like this is
        // the natural "swipe to change month" gesture, same as Apple's Calendar.
        var t2 = e.changedTouches[0];
        var dx = t2.clientX - startX, dy = Math.abs(t2.clientY - startY);
        if (Math.abs(dx) > 60 && dy < 50) {
          dayViewIso = null;
          if (dx < 0) { viewMonth += 1; if (viewMonth > 11) { viewMonth = 0; viewYear += 1; } }
          else { viewMonth -= 1; if (viewMonth < 0) { viewMonth = 11; viewYear -= 1; } }
          buildGrid();
        }
      }
      pressedIso = null;
    }
    function onClickFallback(e) {
      if (closed || ('ontouchstart' in window)) return;
      var el = e.target.closest ? e.target.closest('.calendar-day') : null;
      if (!el) return;
      var iso = el.getAttribute('data-iso');
      var now = Date.now();
      var isDoubleTap = lastTapIso === iso && (now - lastTapTime) < 350;
      anchorIso = iso; hoverIso = null;
      if (isDoubleTap) {
        lastTapIso = null; lastTapTime = 0;
        dayViewIso = iso;
        calView = 'day';
        buildGrid();
      } else {
        lastTapIso = iso; lastTapTime = now;
        selectDates(currentSelection());
      }
    }
    function selectDates(dates) {
      updateHighlight();
      updateAddButtonState();
      renderAgendaForSelection();
    }
    function finish(dates) { closed = true; cleanup(); overlay.remove(); onDone(dates); }
    function updateAddButtonState() {
      var btn = document.getElementById('calConfirm');
      if (btn) btn.disabled = currentSelection().length === 0;
    }
    function cleanup() {
      var g = document.getElementById('calGrid');
      if (g) { g.removeEventListener('touchstart', onTouchStart); g.removeEventListener('touchmove', onTouchMove); g.removeEventListener('touchend', onTouchEnd); g.removeEventListener('touchcancel', onTouchEnd); g.removeEventListener('click', onClickFallback); }
      clearTimeout(pressTimer);
    }
    function attachGridListeners() {
      var gridEl = document.getElementById('calGrid');
      if (!gridEl) return;
      gridEl.addEventListener('touchstart', onTouchStart, { passive: false });
      gridEl.addEventListener('touchmove', onTouchMove, { passive: false });
      gridEl.addEventListener('touchend', onTouchEnd);
      gridEl.addEventListener('touchcancel', onTouchEnd);
      gridEl.addEventListener('click', onClickFallback);
    }
    document.getElementById('calPrev').onclick = function() { navRelative(-1); };
    document.getElementById('calNext').onclick = function() { navRelative(1); };
    function navRelative(dir) {
      dragging = false; pressedIso = null;
      if (calView === 'day') { dayViewIso = addDaysIso(dayViewIso || todayIso, dir); }
      else if (calView === 'week') { dayViewIso = addDaysIso(dayViewIso || todayIso, dir * 7); }
      else { dayViewIso = null; viewMonth += dir; if (viewMonth > 11) { viewMonth = 0; viewYear += 1; } else if (viewMonth < 0) { viewMonth = 11; viewYear -= 1; } }
      buildGrid();
    }
    document.getElementById('calViewToggle').querySelectorAll('button').forEach(function(btn) {
      btn.onclick = function() {
        var v = btn.getAttribute('data-view');
        if (v === calView) return;
        calView = v;
        if ((v === 'day' || v === 'week') && !dayViewIso) dayViewIso = todayIso;
        document.getElementById('calViewToggle').querySelectorAll('button').forEach(function(b) { b.classList.toggle('active', b === btn); });
        buildGrid();
      };
    });
    document.getElementById('calCancel').onclick = function() { closed = true; cleanup(); overlay.remove(); };
    document.getElementById('calConfirm').onclick = function() {
      var dates = currentSelection();
      if (dates.length === 0) return;
      finish(dates);
    };
    buildGrid();
  }

  function openTimePicker(initialTime, title, subtitle, onConfirm) {
    var overlay = document.createElement('div'); overlay.className = 'modal-overlay';
    overlay.innerHTML = '<div class="modal-box"><div class="modal-title">' + escapeHtml(title) + '</div><div class="modal-sub">' + escapeHtml(subtitle) + '</div><input type="time" id="timePickInput" value="' + initialTime + '" style="width:100%; background:#0a0a0a; border:1px solid #333228; border-radius:12px; padding:16px; color:#f2f1ec; font-size:24px; text-align:center; color-scheme: dark; margin-bottom:16px;"><div class="modal-actions"><button class="modal-cancel" id="timeCancelBtn">Anuluj</button><button class="modal-confirm" id="timeConfirmBtn">Dalej</button></div></div>';
    document.body.appendChild(overlay);
    document.getElementById('timeCancelBtn').onclick = function() { overlay.remove(); };
    document.getElementById('timeConfirmBtn').onclick = function() { var val = document.getElementById('timePickInput').value || initialTime; overlay.remove(); onConfirm(val); };
  }

  // ---------- rendering ----------
  function renderList() {
    var g = grandTotals();
    var html = '';
    html += '<div class="top"><h1>Rozliczenia</h1><div class="top-actions"><button class="ghost-btn" id="toggleAddClient">' + (state.addingClient ? 'Anuluj' : '+ Klient') + '</button><button class="ghost-btn" id="toggleAddLabel">' + (state.addingLabel ? 'Anuluj' : '+ Wytwórnia') + '</button><button class="ghost-btn" id="openLabelsBtn">Wytwórnie</button><button class="ghost-btn" id="openBackupBtn">Kopia zapasowa</button></div></div>';
    html += '<div class="stats-profile-tag">Profil: ' + escapeHtml(profileByKey(state.currentProfile).label) + ' <span style="color:var(--text-faint); font-weight:400;">— Dysk Google</span></div>';
    html += '<div class="toast" id="toast"></div>';
    if (!state.storageOk) html += '<div class="toast error" style="margin-bottom:12px;">Brak połączenia z bazą danych tej strony — dane mogą się nie zapisać. Sprawdź internet i odśwież stronę.</div>';
    html += '<div class="summary-row"><div class="summary-card paid"><div class="label">Zapłacone łącznie</div><div class="value">' + fmt(g.paid) + '</div></div><div class="summary-card pending"><div class="label">Do zapłaty łącznie</div><div class="value">' + fmt(g.pending) + '</div></div>' + (g.held ? '<div class="summary-card held"><div class="label">W zawieszeniu</div><div class="value">' + fmt(g.held) + '</div></div>' : '') + '</div>';
    html += hint('Na górze masz sumę ze wszystkich klientów: ile już wpłynęło i ile jeszcze wiszą Ci pieniędzy. „+ Klient" i „+ Wytwórnia" dodają nowych, „Wytwórnie" otwiera ich osobną listę. Na każdym innym ekranie: przesunięcie palca w prawo (zaczynając gdziekolwiek w lewej połowie ekranu, nie musi być od samej krawędzi) cofa — jak w typowej appce na iPhonie, bez szukania przycisku.');

    html += '<div class="inline-form' + (state.addingClient ? ' open' : '') + '">';
    html += hint('Wpisz nazwę artysty (np. ksywkę). Jeśli jest pod wytwórnią — wybierz ją z listy, wtedy będą go obowiązywać jej stawki. Telefon i e-mail możesz dodać teraz albo później.', 'margin:0;');
    html += '<input type="text" id="newClientName" placeholder="Nazwa klienta">';
    html += '<select id="newClientLabel"><option value="">Artysta (bez wytwórni)</option>' + state.labels.map(function(l) { return '<option value="' + l.id + '">' + escapeHtml(l.name) + '</option>'; }).join('') + '</select>';
    html += '<input type="tel" id="newClientPhone" placeholder="Telefon (opcjonalnie)">';
    html += '<input type="email" id="newClientEmail" placeholder="E-mail (opcjonalnie)">';
    html += '<div class="inline-form-actions"><button class="cancel" id="cancelAddClient">Anuluj</button><button class="go" id="submitNewClient">Dodaj</button></div></div>';

    html += '<div class="inline-form' + (state.addingLabel ? ' open' : '') + '">';
    html += hint('Wpisz nazwę wytwórni. Jeśli podasz NIP (10 cyfr), appka spróbuje sama pobrać oficjalną nazwę i adres firmy.', 'margin:0;');
    html += '<input type="text" id="newLabelName" placeholder="Nazwa wytwórni">';
    html += '<input type="text" id="newLabelNip" placeholder="NIP (opcjonalnie — pobierze dane firmy)" inputmode="numeric">';
    html += '<div class="inline-form-actions"><button class="cancel" id="cancelAddLabel">Anuluj</button><button class="go" id="submitNewLabel">Dodaj</button></div></div>';

    html += '<div class="section-title" style="margin-top:20px;">Klienci</div>';
    if (state.clients.length === 0) {
      html += '<div class="empty-state">Brak klientów. Dodaj pierwszego, żeby zacząć rozliczenia.</div>';
    } else {
      html += '<input type="text" id="clientSearchInp" class="cat-search" placeholder="🔍 Szukaj klienta…">';
      html += hint('Lista klientów jest wspólna dla wszystkich profili — widzisz tych samych, co Szymon i Paweł. Liczby przy nich (i w środku) są już tylko Twoje. Szukaj po nazwie albo zawęź chipsami poniżej do artystów z wytwórnią lub bez.', 'margin:6px 0 0;');
      html += '<div class="filter-chips" id="clientFilterChips" style="margin:8px 0 12px;">';
      html += '<button class="filter-chip active" data-owner="all">Wszyscy</button>';
      html += '<button class="filter-chip" data-owner="label">Z wytwórnią</button>';
      html += '<button class="filter-chip" data-owner="none">Bez wytwórni</button>';
      html += '</div>';
      var sorted = state.clients.slice().sort(function(a, b) {
        return (b.lastOpenedAt || b.createdAt || 0) - (a.lastOpenedAt || a.createdAt || 0);
      });
      html += '<div class="client-list" id="clientListEl">' + sorted.map(renderClientRow).join('') + '</div>';
      html += '<div class="empty-state" id="clientListEmpty" style="display:none;">Brak pasujących klientów.</div>';
    }

    document.getElementById('app').innerHTML = html;

    document.getElementById('openLabelsBtn').onclick = function() { state.view = 'labels'; render(); };
    document.getElementById('openBackupBtn').onclick = function() { state.view = 'backup'; render(); };
    document.getElementById('toggleAddClient').onclick = function() { state.addingClient = !state.addingClient; state.addingLabel = false; render(); if (state.addingClient) setTimeout(function() { var i = document.getElementById('newClientName'); if (i) i.focus(); }, 50); };
    document.getElementById('cancelAddClient').onclick = function() { state.addingClient = false; render(); };
    document.getElementById('submitNewClient').onclick = function() { addClient(document.getElementById('newClientName').value, document.getElementById('newClientLabel').value, document.getElementById('newClientPhone').value, document.getElementById('newClientEmail').value); };
    document.getElementById('toggleAddLabel').onclick = function() { state.addingLabel = !state.addingLabel; state.addingClient = false; render(); if (state.addingLabel) setTimeout(function() { var i = document.getElementById('newLabelName'); if (i) i.focus(); }, 50); };
    document.getElementById('cancelAddLabel').onclick = function() { state.addingLabel = false; render(); };
    document.getElementById('submitNewLabel').onclick = function() { addLabel(document.getElementById('newLabelName').value, document.getElementById('newLabelNip').value); };

    var clientSearchInp = document.getElementById('clientSearchInp');
    if (clientSearchInp) {
      var clientChipsWrap = document.getElementById('clientFilterChips');
      var clientListEl = document.getElementById('clientListEl');
      var clientEmptyEl = document.getElementById('clientListEmpty');
      function applyClientFilter() {
        var q = clientSearchInp.value.trim().toLowerCase();
        var owner = clientChipsWrap.querySelector('.filter-chip.active').getAttribute('data-owner');
        var visible = 0;
        clientListEl.querySelectorAll('.client-card').forEach(function(card) {
          var matchesText = !q || card.getAttribute('data-client-name').indexOf(q) !== -1;
          var hasLabel = card.getAttribute('data-has-label') === '1';
          var matchesOwner = owner === 'all' || (owner === 'label' && hasLabel) || (owner === 'none' && !hasLabel);
          var show = matchesText && matchesOwner;
          card.classList.toggle('hidden-by-filter', !show);
          if (show) visible++;
        });
        clientEmptyEl.style.display = visible === 0 ? 'block' : 'none';
      }
      clientSearchInp.oninput = applyClientFilter;
      clientChipsWrap.querySelectorAll('.filter-chip').forEach(function(chip) {
        chip.onclick = function() {
          clientChipsWrap.querySelectorAll('.filter-chip').forEach(function(c) { c.classList.remove('active'); });
          chip.classList.add('active');
          applyClientFilter();
        };
      });
    }

    document.querySelectorAll('.client-card').forEach(function(el) {
      el.onclick = function() {
        var id = el.getAttribute('data-client-id');
        var c = state.clients.find(function(x) { return x.id === id; });
        if (c) { c.lastOpenedAt = Date.now(); saveClient(c); }
        state.activeClientId = id; state.view = 'detail'; state.clientRatesOpen = false; render();
      };
    });
    document.querySelectorAll('.label-manage-btn').forEach(function(el) {
      el.onclick = function(e) { e.stopPropagation(); state.activeLabelId = el.getAttribute('data-label-id'); state.labelRatesOpen = false; state.view = 'labelDetail'; render(); };
    });
  }

  function renderClientRow(c) {
    var items = visibleItems(c);
    var t = clientTotals(c);
    var doneCount = items.filter(function(i) { return i.paid; }).length;
    var pendingHtml, pendingCls;
    if (t.pending > 0) { pendingHtml = fmt(t.pending); pendingCls = ''; }
    else if (t.held > 0) { pendingHtml = 'w zawieszeniu: ' + fmt(t.held); pendingCls = ' held'; }
    else if (items.length === 0) { pendingHtml = '— brak pozycji'; pendingCls = ' zero'; }
    else { pendingHtml = 'Rozliczone ✓'; pendingCls = ' zero'; }
    var labelName = c.labelId ? (labelById(c.labelId) || {}).name : null;
    return '<div class="client-card" data-client-id="' + c.id + '" data-client-name="' + escapeHtml(c.name.toLowerCase()) + '" data-has-label="' + (c.labelId ? '1' : '0') + '"><div class="client-card-main"><div class="client-name">' + escapeHtml(c.name) + '</div>' + (labelName ? '<div class="client-label-chip">' + escapeHtml(labelName) + '</div>' : '') + '<div class="client-meta">' + items.length + ' pozycji · ' + doneCount + ' zapłacone</div></div><div class="client-pending' + pendingCls + '">' + pendingHtml + '</div></div>';
  }

  function renderLabelsList() {
    var html = '';
    html += '<div class="top"><button class="back-btn" id="backBtn">‹ Rozliczenia</button></div>';
    html += '<h1 style="margin-bottom:6px;">Wytwórnie</h1>';
    html += hint('Każda wytwórnia to firma/label, pod który podpinasz artystów — wtedy stawki ustawiasz raz dla całej wytwórni. „Zarządzaj ›" otwiera jej stawki, dane firmy i listę artystów.');
    if (state.labels.length === 0) {
      html += '<div class="empty-state">Nie masz jeszcze żadnej wytwórni. Dodaj ją z listy głównej („+ Wytwórnia").</div>';
    } else {
      html += '<div class="client-list">';
      state.labels.forEach(function(l) {
        var members = state.clients.filter(function(c) { return c.labelId === l.id; });
        var t = labelTotals(l.id);
        html += '<div class="label-block"><div class="label-header"><div><div class="label-header-name">' + escapeHtml(l.name) + '</div><div class="label-header-nums">' + members.length + ' artyst' + (members.length === 1 ? 'a' : 'ów') + ' · do zapłaty ' + fmt(t.pending) + (t.held ? ' · w zawieszeniu ' + fmt(t.held) : '') + '</div></div><button class="label-manage-btn" data-label-id="' + l.id + '">Zarządzaj ›</button></div></div>';
      });
      html += '</div>';
    }
    document.getElementById('app').innerHTML = html;
    document.getElementById('backBtn').onclick = function() { state.view = 'list'; render(); };
    document.querySelectorAll('.label-manage-btn').forEach(function(el) {
      el.onclick = function() { state.activeLabelId = el.getAttribute('data-label-id'); state.labelRatesOpen = false; state.view = 'labelDetail'; render(); };
    });
  }

  function renderLabelDetail() {
    var label = state.labels.find(function(l) { return l.id === state.activeLabelId; });
    if (!label) { state.view = 'list'; render(); return; }
    var members = state.clients.filter(function(c) { return c.labelId === label.id; });
    var freelancers = state.clients.filter(function(c) { return !c.labelId; });
    var t = labelTotals(label.id);
    var html = '';
    html += '<div class="top"><button class="back-btn" id="backBtn">‹ Wytwórnie</button></div>';
    html += '<h1 style="margin-bottom:6px;">' + escapeHtml(label.name) + '</h1>';
    html += '<button class="ghost-btn" id="renameLabelBtn" style="margin-bottom:16px;">Zmień nazwę</button>';
    html += '<div class="summary-row"><div class="summary-card paid"><div class="label">Zapłacone</div><div class="value">' + fmt(t.paid) + '</div></div><div class="summary-card pending"><div class="label">Do zapłaty</div><div class="value">' + fmt(t.pending) + '</div></div>' + (t.held ? '<div class="summary-card held"><div class="label">W zawieszeniu</div><div class="value">' + fmt(t.held) + '</div></div>' : '') + '</div>';
    html += '<button class="stats-btn" id="openStatsBtn" style="margin-bottom:16px;">📊 Statystyki</button>';

    if (!label.rates) label.rates = { bit: null, mix: null, tekst: null, sesjaDzien: null, sesjaH: null };
    if (!label.company) label.company = { nip: '', name: '', address: '', regon: '', krs: '' };

    html += '<button class="rates-toggle-btn" id="labelRatesToggleBtn">' + (state.labelRatesOpen ? '▲ Ukryj stawki wytwórni' : '▼ Stawki wytwórni (wynegocjowana cena)') + '</button>';
    if (state.labelRatesOpen) {
      html += '<div class="rates-panel">';
      RATE_KEYS.forEach(function(key) {
        var override = label.rates[key]; var placeholder = 'domyśl. ' + Number(state.defaultRates[key]);
        html += '<div class="rates-field"><label>' + RATE_LABELS[key] + '</label><input type="number" min="0" step="1" data-label-rate-key="' + key + '" placeholder="' + placeholder + '" value="' + (override !== null && override !== undefined ? override : '') + '"></div>';
      });
      html += hint('Te stawki obowiązują wszystkich artystów w tej wytwórni. Puste pole = stawka domyślna z „Ustawienia".', 'margin:8px 0 0;');
      html += '</div>';
    }

    html += '<button class="rates-toggle-btn" id="labelCompanyToggleBtn">' + (state.labelCompanyOpen[label.id] ? '▲ Ukryj dane firmy' : '▼ Dane firmy (NIP, KRS…)') + '</button>';
    if (state.labelCompanyOpen[label.id]) {
      html += '<div class="rates-panel">';
      html += '<div class="rates-field"><label>NIP</label><input type="text" inputmode="numeric" id="companyNip" placeholder="10 cyfr" value="' + escapeHtml(label.company.nip || '') + '" style="width:150px; text-align:left;"></div>';
      html += '<div class="rates-field"><label>Nazwa oficjalna</label><input type="text" data-company-key="name" placeholder="np. z rejestru" value="' + escapeHtml(label.company.name || '') + '" style="width:150px; text-align:left;"></div>';
      html += '<div class="rates-field"><label>Adres</label><input type="text" data-company-key="address" placeholder="ulica, miasto" value="' + escapeHtml(label.company.address || '') + '" style="width:150px; text-align:left;"></div>';
      html += '<div class="rates-field"><label>REGON</label><input type="text" data-company-key="regon" placeholder="opcjonalnie" value="' + escapeHtml(label.company.regon || '') + '" style="width:150px; text-align:left;"></div>';
      html += '<div class="rates-field"><label>Numer KRS</label><input type="text" inputmode="numeric" data-company-key="krs" placeholder="wpisz ręcznie" value="' + escapeHtml(label.company.krs || '') + '" style="width:150px; text-align:left;"></div>';
      html += '<button class="secondary-btn" id="fetchCompanyBtn" style="margin-top:10px;">Pobierz dane po NIP</button>';
      html += '<div class="field-error" id="companyFetchErr"></div>';
      html += hint('Nazwa, adres i REGON pobierane są z Białej Listy VAT (Ministerstwo Finansów). Numer KRS trzeba wpisać ręcznie — to osobny rejestr. W tej hostowanej wersji pobieranie po NIP może być zablokowane przez zasady bezpieczeństwa strony — jeśli nie zadziała, wpisz dane ręcznie.', 'margin:8px 0 0;');
      html += '</div>';
    }

    html += '<div class="section-title">Artyści w wytwórni</div>';
    html += hint('Lista artystów podpiętych pod tę wytwórnię. „Usuń z wytwórni" nie kasuje artysty ani jego rozliczeń — tylko robi go niezależnym na liście klientów.');
    if (members.length === 0) html += '<div class="empty-state">Brak artystów.</div>';
    else html += '<div class="client-list">' + members.map(function(c) { return '<div class="client-card" data-client-id="' + c.id + '"><div class="client-name">' + escapeHtml(c.name) + '</div><button class="ghost-btn" data-remove-id="' + c.id + '">Usuń z wytwórni</button></div>'; }).join('') + '</div>';
    if (freelancers.length > 0) {
      html += '<div class="section-title">Dodaj artystę do wytwórni</div>';
      html += hint('Wybierz z listy artystę, który teraz nie ma wytwórni, i dodaj go tutaj. Od tej chwili liczą mu się stawki tej wytwórni.');
      html += '<div class="inline-form open"><select id="addMemberSelect"><option value="">Wybierz artystę…</option>' + freelancers.map(function(c) { return '<option value="' + c.id + '">' + escapeHtml(c.name) + '</option>'; }).join('') + '</select><button class="secondary-btn" id="addMemberBtn">Dodaj do wytwórni</button></div>';
    }
    html += hint('Usunięcie wytwórni nie kasuje artystów ani pieniędzy — artyści wrócą do listy klientów jako niezależni. Appka i tak zapyta o potwierdzenie.', 'margin-top:20px;');
    html += '<button class="delete-btn" id="deleteLabelBtn">Usuń wytwórnię</button>';
    document.getElementById('app').innerHTML = html;
    document.getElementById('backBtn').onclick = function() { state.view = 'labels'; render(); };
    document.getElementById('openStatsBtn').onclick = function() { state.statsTarget = { type: 'label', id: label.id }; state.view = 'stats'; render(); };
    document.getElementById('renameLabelBtn').onclick = function() {
      openPromptModal('Zmień nazwę wytwórni', '', 'Nazwa', label.name, 'Zapisz', function(v) { renameLabel(label.id, v); render(); });
    };
    document.getElementById('labelRatesToggleBtn').onclick = function() { state.labelRatesOpen = !state.labelRatesOpen; render(); };
    document.querySelectorAll('[data-label-rate-key]').forEach(function(el) {
      el.onblur = function() { updateLabelRate(label, el.getAttribute('data-label-rate-key'), el.value); };
    });
    document.getElementById('labelCompanyToggleBtn').onclick = function() {
      state.labelCompanyOpen[label.id] = !state.labelCompanyOpen[label.id];
      render();
    };
    document.querySelectorAll('[data-company-key]').forEach(function(el) {
      el.onblur = function() {
        if (!label.company) label.company = { nip: '', name: '', address: '', regon: '', krs: '' };
        label.company[el.getAttribute('data-company-key')] = el.value.trim();
        saveLabel(label);
      };
    });
    var nipInp = document.getElementById('companyNip');
    if (nipInp) {
      nipInp.onblur = function() {
        if (!label.company) label.company = { nip: '', name: '', address: '', regon: '', krs: '' };
        label.company.nip = nipInp.value.replace(/[^0-9]/g, '');
        saveLabel(label);
      };
    }
    var fetchCompanyBtn = document.getElementById('fetchCompanyBtn');
    if (fetchCompanyBtn) {
      fetchCompanyBtn.onclick = function() {
        var errEl = document.getElementById('companyFetchErr');
        errEl.classList.remove('show');
        var nip = nipInp.value.replace(/[^0-9]/g, '');
        if (nip.length !== 10) {
          errEl.textContent = 'NIP musi mieć dokładnie 10 cyfr.';
          errEl.classList.add('show');
          return;
        }
        fetchCompanyBtn.disabled = true;
        fetchCompanyBtn.textContent = 'Pobieranie…';
        fetchCompanyByNip(nip, function(res) {
          fetchCompanyBtn.disabled = false;
          fetchCompanyBtn.textContent = 'Pobierz dane po NIP';
          if (res.ok) {
            label.company.nip = nip;
            label.company.name = res.name;
            label.company.address = res.address;
            label.company.regon = res.regon;
            saveLabel(label);
            showToast('Pobrano dane firmy.');
            render();
          } else {
            errEl.textContent = res.error + ' Możesz wpisać dane ręcznie poniżej.';
            errEl.classList.add('show');
          }
        });
      };
    }
    document.querySelectorAll('[data-remove-id]').forEach(function(btn) {
      btn.onclick = function(e) {
        e.stopPropagation();
        var id = btn.getAttribute('data-remove-id');
        var c = state.clients.find(function(x) { return x.id === id; });
        openModal({
          title: 'Usunąć z wytwórni?',
          sub: '"' + escapeHtml(c ? c.name : '') + '" stanie się niezależny (bez wytwórni) na liście klientów. Nic z jego rozliczeń nie zostanie usunięte.',
          confirmLabel: 'Usuń z wytwórni',
          danger: true,
          onConfirm: function() { setClientLabel(id, null); }
        });
      };
    });
    var addMemberBtn = document.getElementById('addMemberBtn');
    if (addMemberBtn) addMemberBtn.onclick = function() {
      var id = document.getElementById('addMemberSelect').value;
      if (id) setClientLabel(id, label.id);
    };
    document.getElementById('deleteLabelBtn').onclick = function() {
      openModal({ title: 'Usunąć wytwórnię?', sub: 'Artyści (' + members.length + ') zostaną niezależni (bez wytwórni) na liście klientów. Sama wytwórnia zniknie.', confirmLabel: 'Usuń wytwórnię', danger: true, onConfirm: function() { deleteLabelConfirmed(label.id); } });
    };
  }

  function renderSettings() {
    var html = '';
    html += '<div class="top"><button class="back-btn" id="backBtn">‹ Rozliczenia</button></div>';
    html += '<div class="toast" id="toast"></div>';
    html += '<h1 style="margin-bottom:6px;">Ustawienia</h1>';

    html += '<div class="section-title" style="margin-top:0;">Google Calendar</div>';
    html += '<div class="hint-toggle-row"><div><div class="hint-toggle-label">' + (mcpNS ? 'Połączony' : 'Niepołączony') + '</div><div class="hint-toggle-desc">' + (mcpNS ? ALL_DISPLAY_CALENDARS.filter(function(s){return !!s.calendarId;}).map(function(s){return escapeHtml(s.label);}).join(' · ') || 'Brak rozpoznanych kalendarzy' : escapeHtml(window.driveRozliczenia.calendarError())) + '</div></div></div>';
    html += '<button class="secondary-btn" id="calendarReconnectBtn">Połącz ponownie z Google</button>';
    html += '<div class="section-title">Podpowiedzi</div>';
    html += '<div class="hint-toggle-row"><div><div class="hint-toggle-label">Wyjaśnienia w appce</div><div class="hint-toggle-desc">Gdy włączone, przy różnych opcjach appka dopisuje krótkie wyjaśnienie, co dana rzecz robi.</div></div><button type="button" class="switch' + (state.showHints ? ' on' : '') + '" id="hintToggleBtn"></button></div>';

    html += '<div class="section-title">Moja stawka</div>';
    html += hint('Stawki domyślne (kwoty netto). Używane, jeśli dla klienta nie ustawiono ceny wynegocjowanej.');
    html += '<div class="rates-panel" style="margin-top:0;">';
    RATE_KEYS.forEach(function(key) { html += '<div class="rates-field"><label>' + RATE_LABELS[key] + '</label><input type="number" min="0" step="1" id="rate-' + key + '" value="' + Number(state.defaultRates[key]) + '"></div>'; });
    html += '</div><div class="field-error" id="settingsErr"></div><button class="settings-save-btn" id="saveRatesBtn">Zapisz stawki</button>';

    html += '<div class="section-title">Pora nocna</div>';
    html += hint('Sesja, która choćby częściowo mieści się w tym przedziale, domyślnie liczy się stawką godzinową — niezależnie od tego, ile trwa łącznie. W konkretnej sesji możesz to ręcznie zmienić na dzienną.');
    html += '<div class="rates-panel" style="margin-top:0;">';
    html += '<div class="rates-field"><label>Początek nocki</label><input type="time" id="night-start" value="' + state.nightHours.start + '" style="color-scheme: dark;"></div>';
    html += '<div class="rates-field"><label>Koniec nocki</label><input type="time" id="night-end" value="' + state.nightHours.end + '" style="color-scheme: dark;"></div>';
    html += '</div><div class="field-error" id="nightErr"></div><button class="settings-save-btn" id="saveNightBtn">Zapisz porę nocną</button>';

    html += '<div class="section-title">Kosz</div>';
    html += hint('Wszystko, co usuniesz w appce (klienci, wytwórnie, pozycje), trafia tutaj i można to przywrócić.');
    html += '<button class="secondary-btn" id="openTrashBtn">Otwórz kosz' + (state.trash.length ? ' (' + state.trash.length + ')' : '') + '</button>';

    html += '<div class="section-title">Zgłoszenia (tryb testów)</div>';
    html += hint('Lista uwag wysłanych przyciskiem 💬 przez Ciebie, Szymona i Pawła podczas testowania appki.');
    html += '<button class="secondary-btn" id="openFeedbackBtn">Otwórz zgłoszenia' + (state.feedback.length ? ' (' + state.feedback.length + ')' : '') + '</button>';

    html += '<div class="section-title">Kopia zapasowa</div>';
    html += '<button class="secondary-btn" id="openBackupBtn2">Eksport / import danych</button>';

    document.getElementById('app').innerHTML = html;
    document.getElementById('backBtn').onclick = function() { state.view = 'list'; render(); };
    document.getElementById('openTrashBtn').onclick = function() { state.view = 'trash'; render(); };
    document.getElementById('openFeedbackBtn').onclick = function() { state.view = 'feedback'; render(); };
    document.getElementById('openBackupBtn2').onclick = function() { state.view = 'backup'; render(); };
    document.getElementById('calendarReconnectBtn').onclick = function() { if(window.driveRozliczenia.reauth){window.driveRozliczenia.reauth();return;} if (confirm('Połącz ponownie Google. Upewnij się, że zapis na Dysku został zakończony.')) location.reload(); };
    document.getElementById('hintToggleBtn').onclick = function() {
      state.showHints = !state.showHints;
      saveHintsPref();
      render();
    };
    document.getElementById('saveRatesBtn').onclick = function() {
      var errEl = document.getElementById('settingsErr'); var vals = {}, ok = true;
      RATE_KEYS.forEach(function(key) {
        var v = document.getElementById('rate-' + key).value; var n = Number(v);
        if (v === '' || isNaN(n) || n < 0) ok = false; vals[key] = n;
      });
      if (!ok) { errEl.textContent = 'Wszystkie stawki muszą być liczbami, min. 0.'; errEl.classList.add('show'); return; }
      errEl.classList.remove('show'); state.defaultRates = vals; saveDefaultRates(); render();
    };
    document.getElementById('saveNightBtn').onclick = function() {
      var s = document.getElementById('night-start').value;
      var e = document.getElementById('night-end').value;
      var errEl = document.getElementById('nightErr');
      if (!s || !e) { errEl.textContent = 'Podaj obie godziny.'; errEl.classList.add('show'); return; }
      if (s === e) { errEl.textContent = 'Początek i koniec nocki nie mogą być takie same (to byłaby cała doba).'; errEl.classList.add('show'); return; }
      errEl.classList.remove('show');
      state.nightHours = { start: s, end: e };
      saveNightHours();
      render();
    };
  }

  function computeMonthlyRevenue(itemsList, monthsBack) {
    var now = new Date();
    var buckets = [];
    for (var i = monthsBack - 1; i >= 0; i--) {
      var d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      buckets.push({ year: d.getFullYear(), month: d.getMonth(), total: 0 });
    }
    itemsList.forEach(function(it) {
      if (!it.paid || !it.paidAt) return;
      var d = new Date(it.paidAt);
      for (var j = 0; j < buckets.length; j++) {
        if (buckets[j].year === d.getFullYear() && buckets[j].month === d.getMonth()) { buckets[j].total += Number(it.price) || 0; break; }
      }
    });
    return buckets.map(function(b) { return { label: MONTH_SHORT[b.month] + " '" + String(b.year).slice(2), value: b.total }; });
  }
  function barChartSvg(data) {
    var w = 320, h = 130, padBottom = 22, padTop = 14;
    var max = Math.max.apply(null, data.map(function(d) { return d.value; }).concat([1]));
    var barW = w / data.length;
    var bars = data.map(function(d, i) {
      var barH = max > 0 ? (d.value / max) * (h - padBottom - padTop) : 0;
      var x = i * barW + barW * 0.18;
      var bw = barW * 0.64;
      var y = h - padBottom - barH;
      var valueLabel = d.value > 0 ? (d.value >= 1000 ? Math.round(d.value / 100) / 10 + 'k' : String(Math.round(d.value))) : '';
      return '<rect x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + Math.max(barH, 1).toFixed(1) + '" rx="3" fill="var(--gold)" opacity="' + (d.value > 0 ? '1' : '0.15') + '"></rect>' +
        (valueLabel ? '<text x="' + (x + bw / 2).toFixed(1) + '" y="' + (y - 4).toFixed(1) + '" text-anchor="middle" font-size="9" fill="var(--text-dim)">' + valueLabel + '</text>' : '') +
        '<text x="' + (x + bw / 2).toFixed(1) + '" y="' + (h - 6) + '" text-anchor="middle" font-size="9" fill="var(--text-faint)">' + escapeHtml(d.label) + '</text>';
    }).join('');
    return '<svg viewBox="0 0 ' + w + ' ' + h + '" width="100%" height="' + h + '" preserveAspectRatio="xMidYMid meet">' + bars + '</svg>';
  }
  function donutChartSvg(segments, centerLabel, centerValue) {
    var total = segments.reduce(function(s, seg) { return s + seg.value; }, 0);
    var r = 54, cx = 70, cy = 70, sw = 22;
    var circumference = 2 * Math.PI * r;
    var offset = 0;
    var circles = total > 0 ? segments.filter(function(s) { return s.value > 0; }).map(function(seg) {
      var frac = seg.value / total;
      var len = frac * circumference;
      var dash = len + ' ' + (circumference - len);
      var el = '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="none" stroke="' + seg.color + '" stroke-width="' + sw + '" stroke-dasharray="' + dash + '" stroke-dashoffset="' + (-offset) + '" transform="rotate(-90 ' + cx + ' ' + cy + ')"></circle>';
      offset += len;
      return el;
    }).join('') : '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="none" stroke="#232219" stroke-width="' + sw + '"></circle>';
    return '<svg viewBox="0 0 140 140" width="140" height="140">' + circles +
      '<text x="70" y="66" text-anchor="middle" font-size="11" fill="#8f8d84">' + escapeHtml(centerLabel) + '</text>' +
      '<text x="70" y="84" text-anchor="middle" font-size="15" font-weight="700" fill="#f2f1ec">' + escapeHtml(centerValue) + '</text></svg>';
  }
  function renderStats() {
    var target = state.statsTarget;
    if (!target) { state.view = 'list'; render(); return; }
    var items, title, backView, members;
    if (target.type === 'client') {
      var client = state.clients.find(function(c) { return c.id === target.id; });
      if (!client) { state.view = 'list'; render(); return; }
      items = visibleItems(client); title = client.name; backView = 'detail';
    } else {
      var label = state.labels.find(function(l) { return l.id === target.id; });
      if (!label) { state.view = 'list'; render(); return; }
      members = state.clients.filter(function(c) { return c.labelId === label.id; });
      items = [].concat.apply([], members.map(function(c) { return visibleItems(c); }));
      title = label.name; backView = 'labelDetail';
    }
    var s = computeStats(items);
    var generated = s.paid + s.pending + s.held;
    var html = '';
    html += '<div class="top"><button class="back-btn" id="backBtn">‹ ' + escapeHtml(title) + '</button></div>';
    html += '<h1 style="margin-bottom:2px;">Statystyki — ' + escapeHtml(title) + '</h1>';
    html += '<div class="stats-profile-tag">Profil: ' + escapeHtml(profileByKey(state.currentProfile).label) + '</div>';
    html += hint('Liczone od początku współpracy — każda pozycja, jaką kiedykolwiek dodałeś, poza usuniętymi (te są w Koszu).');
    html += '<div class="stats-generated">Łączny obrót (zapłacone + do zapłaty + w zawieszeniu, razem): <strong>' + fmt(generated) + '</strong></div>';
    html += '<div class="summary-row">';
    html += '<div class="summary-card paid"><div class="label">Zapłacone łącznie</div><div class="value">' + fmt(s.paid) + '</div></div>';
    html += '<div class="summary-card pending"><div class="label">Do zapłaty</div><div class="value">' + fmt(s.pending) + '</div></div>';
    if (s.held) html += '<div class="summary-card held"><div class="label">W zawieszeniu</div><div class="value">' + fmt(s.held) + '</div></div>';
    html += '</div>';
    if (generated > 0) {
      var donutSegs = [
        { label: 'Zapłacone', value: s.paid, color: '#6a9c5a' },
        { label: 'Do zapłaty', value: s.pending, color: '#e0b400' },
        { label: 'W zawieszeniu', value: s.held, color: '#8e7cc3' }
      ];
      html += '<div class="stats-chart-row">';
      html += donutChartSvg(donutSegs, 'razem', fmt(generated).replace(' zł', ''));
      html += '<div class="stats-legend">' + donutSegs.filter(function(d) { return d.value > 0; }).map(function(d) {
        var pct = Math.round(d.value / generated * 100);
        return '<div class="stats-legend-row"><span class="stats-legend-dot" style="background:' + d.color + '"></span>' + d.label + ' — ' + fmt(d.value) + ' <span class="stats-legend-pct">(' + pct + '%)</span></div>';
      }).join('') + '</div>';
      html += '</div>';
    }
    html += '<div class="stats-extra-row">W tym miesiącu wpłynęło: <strong>' + fmt(s.thisMonthPaid) + '</strong> · w tym roku: <strong>' + fmt(s.thisYearPaid) + '</strong> · pozycji łącznie: <strong>' + s.count + '</strong>' + (s.count ? ' · średnio ' + fmt(Math.round(generated / s.count)) + '/pozycję' : '') + '</div>';
    html += '<div class="section-title">Wpływy miesiąc po miesiącu</div>';
    html += hint('Ostatnie 6 miesięcy — liczy się tylko to, co zostało oznaczone jako zapłacone, wg daty zapłaty.', 'margin-top:-4px;');
    html += '<div class="stats-chart-row" style="display:block;">' + barChartSvg(computeMonthlyRevenue(items, 6)) + '</div>';
    html += '<div class="section-title">Wg kategorii</div>';
    var anyCat = false;
    ['Bity', 'Mixy', 'Teksty', 'Podcasty', 'Sesje'].forEach(function(cat) {
      var c = s.byCategory[cat];
      if (!c || c.count === 0) return;
      anyCat = true;
      var catGenerated = c.paid + c.pending + c.held;
      var share = generated > 0 ? Math.round(catGenerated / generated * 100) : 0;
      html += '<div class="stats-row"><div class="stats-row-name">' + cat + ' <span class="stats-row-count">(' + c.count + ' · ' + share + '% obrotu)</span></div><div class="stats-row-nums">zapłacone ' + fmt(c.paid) + (c.pending ? ' · do zapłaty ' + fmt(c.pending) : '') + (c.held ? ' · w zawieszeniu ' + fmt(c.held) : '') + '</div></div>';
    });
    if (!anyCat) html += '<div class="empty-state">Brak pozycji.</div>';
    if (target.type === 'label' && members.length) {
      html += '<div class="section-title">Wg artysty</div>';
      members.slice().sort(function(a, b) { return clientTotals(b).paid - clientTotals(a).paid; }).forEach(function(c) {
        var ct = clientTotals(c);
        html += '<div class="stats-row"><div class="stats-row-name">' + escapeHtml(c.name) + '</div><div class="stats-row-nums">zapłacone ' + fmt(ct.paid) + (ct.pending ? ' · do zapłaty ' + fmt(ct.pending) : '') + (ct.held ? ' · w zawieszeniu ' + fmt(ct.held) : '') + '</div></div>';
      });
    }
    document.getElementById('app').innerHTML = html;
    document.getElementById('backBtn').onclick = function() { state.view = backView; render(); };
  }

  function renderFeedbackList() {
    var html = '';
    html += '<div class="top"><button class="back-btn" id="backBtn">‹ Ustawienia</button></div>';
    html += '<div class="toast" id="toast"></div>';
    html += '<h1 style="margin-bottom:6px;">Zgłoszenia (tryb testów)</h1>';
    html += hint('Tu lądują wszystkie zgłoszenia wysłane przyciskiem 💬 — od Ciebie, Szymona i Pawła. To tymczasowa funkcja na czas testowania appki — jak skończycie, można ją stąd usunąć albo po prostu przestać używać.');
    if (state.feedback.length === 0) {
      html += '<div class="empty-state">Brak zgłoszeń. Jak ktoś stuknie 💬 gdziekolwiek w appce, pojawi się tutaj.</div>';
    } else {
      html += '<div class="client-list">';
      state.feedback.forEach(function(f) {
        html += '<div class="client-card" style="cursor:default; align-items:flex-start;"><div style="flex:1;"><div class="client-meta">' + escapeHtml(profileByKey(f.profile).label) + ' · ' + escapeHtml(f.context || '') + ' · ' + fmtDate(f.createdAt) + '</div><div class="client-name" style="font-weight:400; font-size:14px; white-space:pre-wrap;">' + escapeHtml(f.text) + '</div></div><button class="ghost-btn" data-del-feedback-id="' + f.id + '">Usuń</button></div>';
      });
      html += '</div>';
      html += '<button class="delete-btn" id="clearFeedbackBtn" style="margin-top:20px;">Usuń wszystkie zgłoszenia</button>';
    }
    document.getElementById('app').innerHTML = html;
    document.getElementById('backBtn').onclick = function() { state.view = 'settings'; render(); };
    document.querySelectorAll('[data-del-feedback-id]').forEach(function(btn) {
      btn.onclick = function() {
        var id = btn.getAttribute('data-del-feedback-id');
        state.feedback = state.feedback.filter(function(f) { return f.id !== id; });
        dbDelete('feedback', id);
        render();
      };
    });
    var clearBtn = document.getElementById('clearFeedbackBtn');
    if (clearBtn) clearBtn.onclick = function() {
      openModal({
        title: 'Usunąć wszystkie zgłoszenia?', sub: 'Usuniesz na zawsze ' + state.feedback.length + ' zgłoszeń. Tej operacji nie można cofnąć.', confirmLabel: 'Usuń wszystkie', danger: true,
        onConfirm: function() {
          state.feedback.slice().forEach(function(f) { dbDelete('feedback', f.id); });
          state.feedback = [];
          render();
        }
      });
    };
  }

  function renderTrash() {
    var html = '';
    html += '<div class="top"><button class="back-btn" id="backBtn">‹ Ustawienia</button></div>';
    html += '<div class="toast" id="toast"></div>';
    html += '<h1 style="margin-bottom:6px;">Kosz</h1>';
    html += hint('Tu trafia wszystko, co usuniesz — klienci, wytwórnie, pojedyncze pozycje. Nic nie znika naprawdę, dopóki sam nie klikniesz „Usuń na zawsze". Kosz jest wspólny dla wszystkich profili (Veri/Szymon/Paweł) — przy pozycjach widać czyje były.');
    if (state.trash.length === 0) {
      html += '<div class="empty-state">Kosz jest pusty.</div>';
    } else {
      html += '<div class="client-list">';
      state.trash.forEach(function(t) {
        var typeLabel = t.type === 'client' ? 'Klient' : t.type === 'label' ? 'Wytwórnia' : 'Pozycja';
        var desc = t.type === 'item' ? escapeHtml(t.label) + ' · ' + fmt(t.data.price) + (t.clientName ? ' · ' + escapeHtml(t.clientName) : '') + ' · ' + escapeHtml(profileByKey(itemProducer(t.data)).label) : escapeHtml(t.label);
        html += '<div class="client-card" style="cursor:default;"><div><div class="client-meta">' + typeLabel + ' · usunięto ' + fmtDate(t.deletedAt) + '</div><div class="client-name">' + desc + '</div></div><div style="display:flex; gap:6px;"><button class="ghost-btn" data-restore-id="' + t.id + '">Przywróć</button><button class="ghost-btn" data-purge-id="' + t.id + '" style="color:#d4685f; border-color:#6b3a35;">Usuń na zawsze</button></div></div>';
      });
      html += '</div>';
      html += '<button class="delete-btn" id="purgeAllBtn" style="margin-top:20px;">Wyczyść cały kosz</button>';
    }
    document.getElementById('app').innerHTML = html;
    document.getElementById('backBtn').onclick = function() { state.view = 'settings'; render(); };
    document.querySelectorAll('[data-restore-id]').forEach(function(btn) {
      btn.onclick = function() { restoreTrashEntry(btn.getAttribute('data-restore-id')); };
    });
    document.querySelectorAll('[data-purge-id]').forEach(function(btn) {
      btn.onclick = function() {
        var id = btn.getAttribute('data-purge-id');
        var entry = state.trash.find(function(t) { return t.id === id; });
        openModal({
          title: 'Usunąć na zawsze?', sub: 'Tej operacji nie można cofnąć — «' + escapeHtml(entry ? entry.label : '') + '» zniknie bezpowrotnie.', confirmLabel: 'Usuń na zawsze', danger: true,
          onConfirm: function() { purgeTrashEntry(id); render(); }
        });
      };
    });
    var purgeAllBtn = document.getElementById('purgeAllBtn');
    if (purgeAllBtn) purgeAllBtn.onclick = function() {
      openModal({
        title: 'Wyczyścić cały kosz?', sub: 'Usuniesz na zawsze ' + state.trash.length + ' pozycji. Tej operacji nie można cofnąć.', confirmLabel: 'Wyczyść kosz', danger: true,
        onConfirm: function() {
          state.trash.slice().forEach(function(t) { purgeTrashEntry(t.id); });
          render();
        }
      });
    };
  }

  function renderBackup() {
    document.getElementById('app').innerHTML = '<div class="top"><button class="back-btn" id="backBtn">‹ Rozliczenia</button></div><h1>Kopia zapasowa</h1><p>Każdy zapis tworzy nową wersję pełnej bazy na Twoim Dysku. Pobierz dodatkową kopię, jeśli chcesz przenieść dane.</p><button class="secondary-btn" id="downloadDb">Pobierz pełny eksport JSON</button>';
    document.getElementById('backBtn').onclick = function() {state.view='list';render();};
    document.getElementById('downloadDb').onclick = function() {window.driveRozliczenia.download();};
  }

  function renderDetail() {
    var client = state.clients.find(function(c) { return c.id === state.activeClientId; });
    if (!client) { state.view = 'list'; render(); return; }
    if (!client.rates) client.rates = { bit: null, mix: null, tekst: null, sesjaDzien: null, sesjaH: null };
    var t = clientTotals(client);
    var label = client.labelId ? state.labels.find(function(l) { return l.id === client.labelId; }) : null;
    var catSelections = {};

    var html = '';
    html += '<div class="top"><button class="back-btn" id="backBtn">‹ Klienci</button></div>';
    html += '<div class="toast" id="toast"></div>';
    html += '<h1 style="margin-bottom:4px;">' + escapeHtml(client.name) + '</h1>';
    if (state.currentProfile === 'scbd') html += '<div class="stats-profile-tag">Widok SCBD — wszystkie profile razem</div>';
    html += '<div class="client-label-tag">' + (label ? 'Wytwórnia: ' + escapeHtml(label.name) : 'Artysta bez wytwórni') + '<button id="changeLabelBtn">zmień</button></div>';
    html += hint('„zmień" pozwala przepiąć artystę do innej wytwórni albo zrobić go niezależnym. Rozliczenia zostają nietknięte.', 'margin:-6px 0 12px;');

    if (!client.contact) client.contact = { phone: '', email: '' };
    html += hint('Rozwiń „Dane kontaktowe", żeby zapisać telefon i e-mail artysty. Zapisują się same, kiedy wyjdziesz z pola.', 'margin-bottom:6px;');
    html += '<button class="rates-toggle-btn" id="clientContactToggleBtn">' + (state.clientContactOpen[client.id] ? '▲ Ukryj dane kontaktowe' : '▼ Dane kontaktowe (telefon, e-mail)') + '</button>';
    if (state.clientContactOpen[client.id]) {
      html += '<div class="rates-panel">';
      html += '<div class="rates-field"><label>Telefon</label><input type="tel" data-contact-key="phone" placeholder="np. 600 000 000" value="' + escapeHtml(client.contact.phone || '') + '" style="width:160px; text-align:left;"></div>';
      html += '<div class="rates-field"><label>E-mail</label><input type="email" data-contact-key="email" placeholder="np. artysta@mail.pl" value="' + escapeHtml(client.contact.email || '') + '" style="width:160px; text-align:left;"></div>';
      html += '</div>';
    }

    html += '<div class="client-summary"><div class="summary-card paid"><div class="label">Zapłacone</div><div class="value">' + fmt(t.paid) + '</div></div><div class="summary-card pending"><div class="label">Do zapłaty</div><div class="value">' + fmt(t.pending) + '</div></div>' + (t.held ? '<div class="summary-card held"><div class="label">W zawieszeniu</div><div class="value">' + fmt(t.held) + '</div></div>' : '') + '</div>';
    html += '<button class="stats-btn" id="openStatsBtn" style="margin-bottom:16px;">📊 Statystyki</button>';
    if (t.pending > 0 && (client.contact.phone || client.contact.email)) {
      html += '<button class="stats-btn" id="remindBtn" style="margin-bottom:16px; margin-left:8px;">🔔 Przypomnij o zapłacie</button>';
      html += hint('Pokaże gotową treść przypomnienia z listą niezapłaconych pozycji i sumą. „Skopiuj treść" działa zawsze — wklejasz ręcznie w Wiadomościach (iMessage/SMS) albo Mailu. Jest też link, który czasem otwiera to od razu, ale bywa blokowany zależnie skąd otwierasz appkę. Jeśli masz zapisane oba kontakty, appka najpierw zapyta który wybierasz.', 'margin-top:-10px;');
    }
    html += hint('Suma tylko dla tego artysty. Każda pozycja poniżej zaczyna jako „do zapłaty" — kiedy dostaniesz kasę, stuknij kółko przy pozycji, żeby oznaczyć ją jako zapłaconą.');

    if (label) {
      html += '<div class="rates-toggle-btn" id="goToLabelRatesBtn" style="cursor:pointer;">Stawki dla ' + escapeHtml(client.name) + ' ustala wytwórnia <strong>' + escapeHtml(label.name) + '</strong> → dotknij, żeby je zobaczyć/zmienić</div>';
    } else {
      html += '<button class="rates-toggle-btn" id="ratesToggleBtn">' + (state.clientRatesOpen ? '▲ Ukryj stawki klienta' : '▼ Stawki klienta (wynegocjowana cena)') + '</button>';
      html += hint('Tu wpisujesz cenę wynegocjowaną z tym konkretnym artystą. Puste pole = obowiązuje Twoja stawka domyślna z Ustawień.', 'margin-top:-12px;');
      if (state.clientRatesOpen) {
        html += '<div class="rates-panel">';
        RATE_KEYS.forEach(function(key) {
          var override = client.rates[key]; var placeholder = 'domyśl. ' + Number(state.defaultRates[key]);
          html += '<div class="rates-field"><label>' + RATE_LABELS[key] + '</label><input type="number" min="0" step="1" data-rate-key="' + key + '" placeholder="' + placeholder + '" value="' + (override !== null && override !== undefined ? override : '') + '"></div>';
        });
        html += '</div>';
      }
    }

    CATEGORIES.forEach(function(cat) {
      var items = visibleItems(client).filter(function(i) { return i.category === cat; });
      var catKey = client.id + '|' + cat;
      html += '<div class="cat-section"><div class="cat-title-row"><div class="cat-title">' + cat + '</div>';
      html += cat === 'Sesje'
        ? '<div class="cat-rate">dzień: ' + fmt(effectiveRate(client, 'sesjaDzien')) + ' · godz: ' + fmt(effectiveRate(client, 'sesjaH')) + '</div>'
        : '<div class="cat-rate">stawka: ' + fmt(effectiveRate(client, CATEGORY_KEY[cat])) + '</div>';
      html += '</div>';

      if (state.currentProfile === 'scbd') {
        html += hint('Tryb SCBD tylko pokazuje wszystko razem — żeby coś dodać, przełącz się (przycisk 👤) na swój profil.', 'margin:0;');
      } else if (cat === 'Sesje') {
        var todayIso = todayIsoLocal();
        if (!state.sesjaSelection[client.id]) state.sesjaSelection[client.id] = { dates: [], perDay: [], continuous: false, continuousMode: null, continuousStudio: null };
        var calIcon = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line></svg>';
        html += '<div class="sesja-add">';
        html += hint('Jak dodać sesję: wybierz termin w kalendarzu → stuknij godziny przy dniu, żeby je poprawić → wybierz studio (dotknij plakietki przy dniu, żeby zmienić pojedynczy dzień) → sprawdź cenę i stuknij „+". Dzienna stawka włącza się sama od 8h, sesja nocna 🌙 liczy się godzinowo — ale plakietkę Dzienna/Godzinowa możesz stuknąć zawsze, żeby wybrać rozliczenie ręcznie (stuknij jeszcze raz, żeby wrócić do automatu).', 'margin-bottom:8px;');
        html += '<button type="button" id="sesjaDateBtn" class="date-picker-btn">' + calIcon + '<span id="sesjaDateLabel">Wybierz termin w kalendarzu</span></button>';
        html += '<div id="sesjaRows"></div>';
        html += '<button type="button" class="note-toggle-link" id="noteToggleBtn">+ Dodaj notatkę</button>';
        html += '<input type="text" id="sesjaNote" class="sesja-note-input" style="display:none;" placeholder="Notatka (opcjonalnie, np. z2, u klienta)">';
        html += '<div class="studio-select" id="studioSelect"><span class="studio-select-label">Studio (wszystkie dni):</span>' + STUDIO_OPTIONS.map(function(s) { return '<button type="button" data-studio="' + s.key + '">' + s.label + '</button>'; }).join('') + '</div>';
        html += '<div class="sesja-summary" id="sesjaSummary">Najpierw wybierz termin w kalendarzu.</div>';
        html += '<label class="free-toggle"><input type="checkbox" id="sesjaFreeCheck">Sesja gratis (0 zł)</label>';
        html += '<div class="add-item-row" style="margin-top:8px;"><input type="number" class="price" id="sesjaPrice" placeholder="PLN" min="0" step="1" value="0"><button id="addBtn-Sesje" disabled>+</button></div>';
        html += '<div class="field-error" id="err-Sesje"></div></div>';
      } else {
        html += hint(cat === 'Podcasty'
          ? 'Podcast liczony kompleksowo: jedna cena za całość (realizacja, miks, obróbka). Wpisz nazwę odcinka albo projektu, cena podstawi się ze stawki — możesz ją zmienić. Stuknij „+", żeby dodać.'
          : 'Wpisz nazwę (np. tytuł numeru), cena podstawi się sama ze stawki — możesz ją zmienić. Stuknij „+", żeby dodać. Nowa pozycja trafia do „do zapłaty".', 'margin-bottom:6px;');
        html += '<div class="add-item-row"><input type="text" class="name" placeholder="Nazwa" data-cat="' + cat + '" data-field="name"><input type="number" class="price" placeholder="PLN" data-cat="' + cat + '" data-field="price" min="0" step="1" value="' + effectiveRate(client, CATEGORY_KEY[cat]) + '"><button data-add-cat="' + cat + '" id="addBtn-' + cat + '" disabled>+</button></div><div class="field-error" id="err-' + cat + '"></div>';
      }

      if (items.length > 0) {
        var isOpen = !!state.catOpen[catKey];
        var doneCount = items.filter(function(i) { return i.paid; }).length;
        html += hint('Poniżej schowana jest historia pozycji z tej kategorii. Rozwiń, żeby odhaczać zapłaty, szukać albo usuwać.', 'margin:12px 0 -8px;');
        html += '<button type="button" class="cat-list-toggle" data-cat-key="' + catKey + '">' + (isOpen ? '▲ Ukryj' : '▼ Pokaż') + ' ' + items.length + ' pozycji (' + doneCount + ' zapłacone)</button>';
        if (isOpen) {
          var selectMode = state.currentProfile === 'scbd' ? false : !!state.catSelectMode[catKey];
          html += '<div class="cat-filter-bar">';
          html += hint('Wpisz fragment nazwy lub datę (np. „09.09"), żeby przefiltrować, albo użyj chipsów poniżej. „W zawieszeniu" pokazuje pozycje oznaczone „Zawieś" — zrobione, ale nierozliczalne jeszcze (np. bit czeka aż klient wyda utwór). „Zaznacz wiele" pozwala odhaczyć kilka pozycji naraz — przytrzymaj kółko i przeciągnij palcem po kolejnych. „Edytuj" pozwala poprawić wszystko: w sesji datę, godziny, studio, notatkę i cenę (appka spróbuje zmienić też powiązane wydarzenie w kalendarzu), w pozostałych pozycjach nazwę i cenę. Usunięcie sesji usuwa też jej wydarzenie z kalendarza.', 'margin:0;');
          html += '<input type="text" class="cat-search" data-filter-cat="' + catKey + '" placeholder="🔍 Szukaj po nazwie lub dacie…">';
          html += '<div class="filter-chips" data-chips-cat="' + catKey + '">';
          html += '<button class="filter-chip active" data-status="all">Wszystkie</button>';
          html += '<button class="filter-chip" data-status="unpaid">Do zapłaty</button>';
          html += '<button class="filter-chip" data-status="paid">Zapłacone</button>';
          html += '<button class="filter-chip" data-status="held">W zawieszeniu</button>';
          html += '</div>';
          if (state.currentProfile !== 'scbd') html += '<button type="button" class="ghost-btn" data-select-toggle-cat="' + catKey + '">' + (selectMode ? 'Gotowe' : 'Zaznacz wiele') + '</button>';
          html += '</div>';
          if (selectMode) {
            html += '<div class="bulk-bar" id="bulkBar-' + catKey + '">';
            html += hint('Zaznacz pozycje stukając w kółka (albo „Zaznacz widoczne"), potem wybierz co z nimi zrobić. Appka zapyta raz o potwierdzenie dla całej grupy.', 'margin:0;');
            html += '<span class="bulk-count" id="bulkCount-' + catKey + '">0 zaznaczonych</span>';
            html += '<div class="bulk-actions">';
            html += '<button data-bulk-cat="' + catKey + '" data-bulk-action="all">Zaznacz widoczne</button>';
            html += '<button data-bulk-cat="' + catKey + '" data-bulk-action="select-unpaid">Zaznacz niezapłacone</button>';
            html += '<button data-bulk-cat="' + catKey + '" data-bulk-action="select-paid">Zaznacz zapłacone</button>';
            html += '<button data-bulk-cat="' + catKey + '" data-bulk-action="paid" disabled>Oznacz zapłacone</button>';
            html += '<button data-bulk-cat="' + catKey + '" data-bulk-action="unpaid" disabled>Oznacz niezapłacone</button>';
            html += '<button data-bulk-cat="' + catKey + '" data-bulk-action="hold" disabled>Zawieś</button>';
            html += '<button data-bulk-cat="' + catKey + '" data-bulk-action="unhold" disabled>Odwieś</button>';
            html += '<button data-bulk-cat="' + catKey + '" data-bulk-action="delete" class="danger" disabled>Usuń</button>';
            html += '</div></div>';
          }
          html += '<div class="cat-list" id="catList-' + catKey + '">';
          items.forEach(function(it) {
            var readOnly = state.currentProfile === 'scbd';
            var boxCls = 'checkbox' + (selectMode ? '' : (it.paid ? ' checked' : '')) + (readOnly ? ' readonly' : '');
            var boxAttr = readOnly ? '' : (selectMode ? 'data-select-id="' + it.id + '"' : 'data-toggle-id="' + it.id + '"');
            html += '<div class="item-row" data-item-name="' + escapeHtml(it.name.toLowerCase()) + '" data-item-paid="' + (it.paid ? '1' : '0') + '" data-item-held="' + (it.held ? '1' : '0') + '"><div class="' + boxCls + '" ' + boxAttr + '>✓</div><div class="item-mid"><div class="item-name' + (it.paid && !selectMode ? ' checked-text' : '') + '">' + escapeHtml(it.name) + (state.currentProfile === 'scbd' ? ' <span class="producer-badge">' + escapeHtml(profileByKey(itemProducer(it)).label) + '</span>' : '') + (it.held && !it.paid ? ' <span class="held-badge">w zawieszeniu</span>' : '') + '</div><div class="item-date">dodano: ' + fmtDate(it.createdAt) + '</div>';
            if (it.paid && it.paidAt) html += '<div class="item-date paid-date">zapłacono: ' + fmtDate(it.paidAt) + '</div>';
            html += '</div><div class="item-right"><div class="item-price">' + fmt(it.price) + '</div>' + (selectMode || readOnly ? '' : ('<button class="item-edit" data-edit-id="' + it.id + '">Edytuj</button>' + (!it.paid ? '<button class="item-edit" data-hold-id="' + it.id + '">' + (it.held ? 'Odwieś' : 'Zawieś') + '</button>' : '') + '<button class="item-del" data-del-id="' + it.id + '">Usuń</button>')) + '</div></div>';
          });
          html += '<div class="empty-state" id="catListEmpty-' + catKey + '" style="display:none;">Brak pasujących pozycji.</div>';
          html += '</div>';
        }
      }
      html += '</div>';
    });

    html += hint('Usunięcie klienta kasuje go razem ze WSZYSTKIMI jego pozycjami i historią zapłat. Nie da się tego cofnąć — zrób wcześniej kopię zapasową, jeśli nie jesteś pewien.', 'margin-top:24px;');
    html += '<button class="delete-btn" id="deleteClientBtn">Usuń klienta</button>';
    document.getElementById('app').innerHTML = html;

    document.getElementById('backBtn').onclick = function() { state.view = 'list'; render(); };
    document.getElementById('openStatsBtn').onclick = function() { state.statsTarget = { type: 'client', id: client.id }; state.view = 'stats'; render(); };
    var remindBtn = document.getElementById('remindBtn');
    if (remindBtn) {
      remindBtn.onclick = function() {
        var hasPhone = !!client.contact.phone, hasEmail = !!client.contact.email;
        if (hasPhone && hasEmail) {
          openChoiceModal('Jak przypomnieć?', client.name, [
            { value: 'sms', label: 'SMS', desc: client.contact.phone },
            { value: 'email', label: 'E-mail', desc: client.contact.email }
          ], function(v) { sendReminder(client, v); });
        } else {
          sendReminder(client, hasPhone ? 'sms' : 'email');
        }
      };
    }
    document.getElementById('changeLabelBtn').onclick = function() {
      var opts = [{ value: '', label: 'Bez wytwórni', desc: 'Artysta niezależny.' }].concat(state.labels.map(function(l) { return { value: l.id, label: l.name, desc: 'Przypisz do tej wytwórni.' }; }));
      if (state.labels.length === 0) opts = [{ value: '', label: 'Bez wytwórni', desc: 'Nie masz jeszcze żadnej wytwórni — dodaj ją z listy głównej.' }];
      openChoiceModal('Zmień wytwórnię', client.name, opts, function(v) { setClientLabel(client.id, v || null); });
    };
    document.getElementById('clientContactToggleBtn').onclick = function() {
      state.clientContactOpen[client.id] = !state.clientContactOpen[client.id];
      render();
    };
    document.querySelectorAll('[data-contact-key]').forEach(function(el) {
      el.onblur = function() { updateClientContact(client, el.getAttribute('data-contact-key'), el.value); };
    });
    document.getElementById('deleteClientBtn').onclick = function() {
      openModal({ title: 'Usunąć klienta?', sub: 'Usuniesz "' + escapeHtml(client.name) + '" razem z całym rozliczeniem (' + client.items.length + ' pozycji). Trafi do Kosza, więc będzie można to cofnąć.', confirmLabel: 'Usuń klienta', danger: true, onConfirm: function() { deleteClientConfirmed(client.id); } });
    };
    var ratesToggleBtn = document.getElementById('ratesToggleBtn');
    if (ratesToggleBtn) ratesToggleBtn.onclick = function() { state.clientRatesOpen = !state.clientRatesOpen; render(); };
    var goToLabelRatesBtn = document.getElementById('goToLabelRatesBtn');
    if (goToLabelRatesBtn) goToLabelRatesBtn.onclick = function() { state.activeLabelId = client.labelId; state.labelRatesOpen = true; state.view = 'labelDetail'; render(); };
    document.querySelectorAll('[data-rate-key]').forEach(function(el) { el.onblur = function() { updateClientRate(client, el.getAttribute('data-rate-key'), el.value); }; });
    document.querySelectorAll('[data-toggle-id]').forEach(function(el) {
      el.onclick = function() {
        var itemId = el.getAttribute('data-toggle-id'); var item = client.items.find(function(i) { return i.id === itemId; }); if (!item) return;
        var willBePaid = !item.paid;
        openModal({ title: willBePaid ? 'Oznaczyć jako zapłacone?' : 'Cofnąć oznaczenie zapłaty?', sub: '"' + escapeHtml(item.name) + '" — ' + fmt(item.price) + (willBePaid ? '. Zapisze datę i godzinę zapłaty.' : '. Pozycja wróci do „do zapłaty".'), confirmLabel: willBePaid ? 'Tak, zapłacone' : 'Tak, cofnij', danger: false, onConfirm: function() { toggleItemConfirmed(client.id, itemId); } });
      };
    });
    document.querySelectorAll('[data-del-id]').forEach(function(el) {
      el.onclick = function() {
        var itemId = el.getAttribute('data-del-id'); var item = client.items.find(function(i) { return i.id === itemId; }); if (!item) return;
        openModal({ title: 'Usunąć pozycję?', sub: '"' + escapeHtml(item.name) + '" — ' + fmt(item.price) + '. Trafi do Kosza, więc będzie można to cofnąć.' + (item.googleEventId ? ' Wydarzenie w kalendarzu też zostanie usunięte.' : ''), confirmLabel: 'Usuń', danger: true, onConfirm: function() { deleteItemConfirmed(client.id, itemId); } });
      };
    });
    document.querySelectorAll('[data-edit-id]').forEach(function(el) {
      el.onclick = function() {
        var itemId = el.getAttribute('data-edit-id');
        var item = client.items.find(function(i) { return i.id === itemId; });
        if (!item) return;
        if (item.category === 'Sesje') openEditSessionFlow(client, item); else openEditItemModal(client, item);
      };
    });
    document.querySelectorAll('[data-hold-id]').forEach(function(el) {
      el.onclick = function() {
        var itemId = el.getAttribute('data-hold-id');
        var item = client.items.find(function(i) { return i.id === itemId; });
        if (!item) return;
        item.held = !item.held;
        saveClient(client);
        showToast(item.held ? 'Zawieszono — nie liczy się do „do zapłaty", dopóki nie odwiesisz' : 'Odwieszono — wraca do „do zapłaty"');
        render();
      };
    });

    document.querySelectorAll('.cat-list-toggle').forEach(function(el) {
      el.onclick = function() {
        var key = el.getAttribute('data-cat-key');
        state.catOpen[key] = !state.catOpen[key];
        render();
      };
    });

    document.querySelectorAll('[data-select-toggle-cat]').forEach(function(el) {
      el.onclick = function() {
        var key = el.getAttribute('data-select-toggle-cat');
        state.catSelectMode[key] = !state.catSelectMode[key];
        render();
      };
    });

    // Live search + status filter (pure DOM, no re-render, so the input never loses focus while typing)
    document.querySelectorAll('.cat-filter-bar').forEach(function(bar) {
      var searchInp = bar.querySelector('.cat-search');
      var chipsWrap = bar.querySelector('.filter-chips');
      var catKey = searchInp.getAttribute('data-filter-cat');
      var listEl = document.getElementById('catList-' + catKey);
      var emptyEl = document.getElementById('catListEmpty-' + catKey);
      function applyFilter() {
        var q = searchInp.value.trim().toLowerCase();
        var status = chipsWrap.querySelector('.filter-chip.active').getAttribute('data-status');
        var visibleCount = 0;
        listEl.querySelectorAll('.item-row').forEach(function(row) {
          var matchesText = !q || row.getAttribute('data-item-name').indexOf(q) !== -1;
          var paid = row.getAttribute('data-item-paid') === '1';
          var held = row.getAttribute('data-item-held') === '1';
          var matchesStatus = status === 'all' || (status === 'paid' && paid) || (status === 'unpaid' && !paid && !held) || (status === 'held' && held && !paid);
          var show = matchesText && matchesStatus;
          row.classList.toggle('hidden-by-filter', !show);
          if (show) visibleCount++;
        });
        emptyEl.style.display = visibleCount === 0 ? 'block' : 'none';
      }
      searchInp.oninput = applyFilter;
      chipsWrap.querySelectorAll('.filter-chip').forEach(function(chip) {
        chip.onclick = function() {
          chipsWrap.querySelectorAll('.filter-chip').forEach(function(c) { c.classList.remove('active'); });
          chip.classList.add('active');
          applyFilter();
        };
      });
    });

    // Bulk selection mode
    document.querySelectorAll('[data-select-id]').forEach(function(el) {
      var itemId = el.getAttribute('data-select-id');
      var row = el.closest('.item-row');
      var catKey = row.parentElement.id.replace('catList-', '');
      el.onclick = function() {
        var sel = catSelections[catKey] || (catSelections[catKey] = {});
        sel[itemId] = !sel[itemId];
        el.classList.toggle('selected', !!sel[itemId]);
        updateBulkCount(catKey);
      };
    });
    function updateBulkCount(catKey) {
      var sel = catSelections[catKey] || {};
      var n = Object.keys(sel).filter(function(id) { return sel[id]; }).length;
      var countEl = document.getElementById('bulkCount-' + catKey);
      if (countEl) countEl.textContent = n + ' zaznaczonych';
      var bar = document.getElementById('bulkBar-' + catKey);
      if (bar) {
        bar.querySelectorAll('[data-bulk-action="paid"], [data-bulk-action="unpaid"], [data-bulk-action="hold"], [data-bulk-action="unhold"], [data-bulk-action="delete"]').forEach(function(b) {
          b.disabled = n === 0;
        });
      }
    }

    // Press-and-drag multi-select across rows (same gesture as the calendar)
    document.querySelectorAll('.cat-list').forEach(function(listEl) {
      var catKeyForList = listEl.id.replace('catList-', '');
      if (!state.catSelectMode[catKeyForList]) return;
      var pressTimer = null, dragging = false, dragValue = null, touchedIds = null;
      var pressedBox = null, startX = 0, startY = 0;

      function boxFromPoint(x, y) {
        var el = document.elementFromPoint(x, y);
        return el ? el.closest('[data-select-id]') : null;
      }
      function applyToBox(box) {
        var id = box.getAttribute('data-select-id');
        if (touchedIds[id]) return;
        touchedIds[id] = true;
        var sel = catSelections[catKeyForList] || (catSelections[catKeyForList] = {});
        sel[id] = dragValue;
        box.classList.toggle('selected', dragValue);
      }

      listEl.addEventListener('touchstart', function(e) {
        var box = e.target.closest('[data-select-id]');
        if (!box) { pressedBox = null; return; }
        var t = e.touches[0];
        startX = t.clientX; startY = t.clientY;
        pressedBox = box; dragging = false;
        clearTimeout(pressTimer);
        pressTimer = setTimeout(function() {
          if (!pressedBox) return;
          dragging = true;
          touchedIds = {};
          var id = pressedBox.getAttribute('data-select-id');
          var sel = catSelections[catKeyForList] || (catSelections[catKeyForList] = {});
          dragValue = !sel[id];
          applyToBox(pressedBox);
          updateBulkCount(catKeyForList);
          if (navigator.vibrate) navigator.vibrate(15);
        }, 250);
      }, { passive: true });

      listEl.addEventListener('touchmove', function(e) {
        if (!pressedBox) return;
        var t = e.touches[0];
        if (!dragging) {
          if (Math.abs(t.clientX - startX) > 12 || Math.abs(t.clientY - startY) > 12) { clearTimeout(pressTimer); pressedBox = null; }
          return;
        }
        e.preventDefault();
        var box = boxFromPoint(t.clientX, t.clientY);
        if (box) { applyToBox(box); updateBulkCount(catKeyForList); }
      }, { passive: false });

      function endPress(e) {
        clearTimeout(pressTimer);
        if (dragging && e.cancelable) e.preventDefault();
        dragging = false; pressedBox = null; touchedIds = null;
      }
      listEl.addEventListener('touchend', endPress, { passive: false });
      listEl.addEventListener('touchcancel', endPress, { passive: false });
    });
    document.querySelectorAll('[data-bulk-action="all"]').forEach(function(btn) {
      btn.onclick = function() {
        var catKey = btn.getAttribute('data-bulk-cat');
        var listEl = document.getElementById('catList-' + catKey);
        var sel = catSelections[catKey] || (catSelections[catKey] = {});
        var visibleBoxes = listEl.querySelectorAll('.item-row:not(.hidden-by-filter) [data-select-id]');
        var allSelected = true;
        visibleBoxes.forEach(function(box) { if (!sel[box.getAttribute('data-select-id')]) allSelected = false; });
        var newValue = !allSelected;
        visibleBoxes.forEach(function(box) {
          var id = box.getAttribute('data-select-id');
          sel[id] = newValue;
          box.classList.toggle('selected', newValue);
        });
        updateBulkCount(catKey);
      };
    });
    document.querySelectorAll('[data-bulk-action="select-unpaid"], [data-bulk-action="select-paid"]').forEach(function(btn) {
      btn.onclick = function() {
        var catKey = btn.getAttribute('data-bulk-cat');
        var wantPaid = btn.getAttribute('data-bulk-action') === 'select-paid';
        var listEl = document.getElementById('catList-' + catKey);
        var sel = catSelections[catKey] || (catSelections[catKey] = {});
        var rows = listEl.querySelectorAll('.item-row:not(.hidden-by-filter)');
        var n = 0;
        rows.forEach(function(row) {
          var isPaid = row.getAttribute('data-item-paid') === '1';
          var box = row.querySelector('[data-select-id]');
          if (!box) return;
          var id = box.getAttribute('data-select-id');
          var match = isPaid === wantPaid;
          sel[id] = match;
          box.classList.toggle('selected', match);
          if (match) n++;
        });
        updateBulkCount(catKey);
        showToast(wantPaid ? ('Zaznaczono ' + n + ' zapłaconych') : ('Zaznaczono ' + n + ' niezapłaconych'));
      };
    });
    document.querySelectorAll('[data-bulk-action="paid"], [data-bulk-action="unpaid"], [data-bulk-action="hold"], [data-bulk-action="unhold"], [data-bulk-action="delete"]').forEach(function(btn) {
      btn.onclick = function() {
        var catKey = btn.getAttribute('data-bulk-cat');
        var action = btn.getAttribute('data-bulk-action');
        var sel = catSelections[catKey] || {};
        var ids = Object.keys(sel).filter(function(id) { return sel[id]; });
        if (ids.length === 0) {
          showToast('Najpierw zaznacz pozycje (stuknij w kółka obok nich) albo użyj „Zaznacz widoczne".', true);
          return;
        }
        var selItems = client.items.filter(function(i) { return ids.indexOf(i.id) !== -1; });
        var total = selItems.reduce(function(s, i) { return s + (Number(i.price) || 0); }, 0);
        var title, confirmLabel, danger, sub;
        if (action === 'paid') {
          title = 'Oznaczyć ' + ids.length + ' pozycji jako zapłacone?';
          sub = 'Łącznie ' + fmt(total) + '. Każda dostanie dzisiejszą datę zapłaty.';
          confirmLabel = 'Oznacz zapłacone'; danger = false;
        } else if (action === 'unpaid') {
          title = 'Cofnąć zapłatę dla ' + ids.length + ' pozycji?';
          sub = 'Łącznie ' + fmt(total) + '. Wrócą do „do zapłaty".';
          confirmLabel = 'Cofnij zapłatę'; danger = false;
        } else if (action === 'hold') {
          title = 'Zawiesić ' + ids.length + ' pozycji?';
          sub = 'Łącznie ' + fmt(total) + '. Przestaną liczyć się do „do zapłaty", dopóki nie odwiesisz. Już zapłacone w zaznaczeniu zostaną pominięte.';
          confirmLabel = 'Zawieś'; danger = false;
        } else if (action === 'unhold') {
          title = 'Odwiesić ' + ids.length + ' pozycji?';
          sub = 'Łącznie ' + fmt(total) + '. Wrócą do „do zapłaty".';
          confirmLabel = 'Odwieś'; danger = false;
        } else {
          title = 'Usunąć ' + ids.length + ' pozycji?';
          var eventCount = selItems.filter(function(i) { return i.googleEventId; }).length;
          sub = 'Łącznie ' + fmt(total) + '. Trafią do Kosza, więc będzie można to cofnąć.' + (eventCount ? ' Z kalendarza zniknie ' + eventCount + ' ' + plWydarzen(eventCount) + '.' : '');
          confirmLabel = 'Usuń'; danger = true;
        }
        openModal({
          title: title, sub: sub, confirmLabel: confirmLabel, danger: danger,
          onConfirm: function() {
            var pendingCalendarRemoval = null;
            if (action === 'delete') {
              pendingCalendarRemoval = client.items.filter(function(i) { return ids.indexOf(i.id) !== -1; });
              client.items.forEach(function(i) { if (ids.indexOf(i.id) !== -1) moveToTrash('item', i, i.name, client.id, client.name); });
              client.items = client.items.filter(function(i) { return ids.indexOf(i.id) === -1; });
              showToast('Usunięto ' + ids.length + ' — do przywrócenia w Koszu (Ustawienia)');
            } else if (action === 'hold' || action === 'unhold') {
              client.items.forEach(function(i) {
                if (ids.indexOf(i.id) === -1 || i.paid) return;
                i.held = action === 'hold';
              });
              showToast(action === 'hold' ? 'Zawieszono' : 'Odwieszono');
            } else {
              client.items.forEach(function(i) {
                if (ids.indexOf(i.id) === -1) return;
                i.paid = action === 'paid';
                i.paidAt = i.paid ? Date.now() : null;
                if (i.paid) i.held = false;
              });
            }
            saveClient(client);
            state.catSelectMode[catKey] = false;
            render();
            if (pendingCalendarRemoval) removeCalendarEventsFor(pendingCalendarRemoval);
          }
        });
      };
    });

    wireSesjaForm(client);

    CATEGORIES.filter(function(c) { return c !== 'Sesje'; }).forEach(function(cat) {
      var nameInp = document.querySelector('input[data-cat="' + cat + '"][data-field="name"]');
      var priceInp = document.querySelector('input[data-cat="' + cat + '"][data-field="price"]');
      var addBtn = document.getElementById('addBtn-' + cat);
      var errEl = document.getElementById('err-' + cat);
      if (!nameInp || !priceInp || !addBtn || !errEl) return;
      function validate() {
        var ok = nameInp.value.trim().length > 0 && priceInp.value !== '' && !isNaN(Number(priceInp.value)) && Number(priceInp.value) >= 0;
        addBtn.disabled = !ok; return ok;
      }
      nameInp.oninput = validate; priceInp.oninput = validate;
      function trySubmit() {
        if (!validate()) { errEl.textContent = nameInp.value.trim().length === 0 ? 'Podaj nazwę pozycji.' : 'Podaj poprawną cenę (liczba, min. 0).'; errEl.classList.add('show'); return; }
        errEl.classList.remove('show');
        var nameVal = nameInp.value.trim(), priceVal = priceInp.value;
        openModal({ title: 'Dodać pozycję?', sub: '"' + escapeHtml(nameVal) + '" — ' + fmt(priceVal) + ' w kategorii ' + cat + '.', confirmLabel: 'Dodaj', danger: false, onConfirm: function() { addItem(client.id, cat, nameVal, priceVal, false); } });
      }
      addBtn.onclick = trySubmit;
      priceInp.onkeydown = function(e) { if (e.key === 'Enter') trySubmit(); };
      nameInp.onkeydown = function(e) { if (e.key === 'Enter') priceInp.focus(); };
    });
  }

  function wireSesjaForm(client) {
    var priceInp = document.getElementById('sesjaPrice');
    if (!priceInp) return;
    var dateBtn = document.getElementById('sesjaDateBtn');
    var dateLabel = document.getElementById('sesjaDateLabel');
    var rowsEl = document.getElementById('sesjaRows');
    var noteInp = document.getElementById('sesjaNote');
    var noteToggleBtn = document.getElementById('noteToggleBtn');
    if (noteToggleBtn) {
      noteToggleBtn.onclick = function() {
        noteInp.style.display = 'block';
        noteToggleBtn.style.display = 'none';
        noteInp.focus();
      };
    }
    var addBtn = document.getElementById('addBtn-Sesje');
    var errEl = document.getElementById('err-Sesje');
    var summaryEl = document.getElementById('sesjaSummary');
    var studioSelectEl = document.getElementById('studioSelect');
    var freeCheckEl = document.getElementById('sesjaFreeCheck');
    if (freeCheckEl) freeCheckEl.onchange = function() { recomputePrice(); };

    if (studioSelectEl) {
      studioSelectEl.querySelectorAll('button[data-studio]').forEach(function(btn) {
        btn.onclick = function() {
          var key = btn.getAttribute('data-studio');
          if (isContinuous()) {
            sel().continuousStudio = key;
          } else {
            sel().perDay.forEach(function(e) { e.studio = key; });
          }
          refresh();
        };
      });
    }

    function sel() { return state.sesjaSelection[client.id]; }
    function isConfigured() { return sel().dates.length > 0 && sel().perDay.length > 0; }
    function isContinuous() { return sel().continuous && sel().dates.length > 1; }
    function continuousHours() { var pd = sel().perDay; return spanHours(pd[0].date, pd[0].startTime, pd[pd.length - 1].date, pd[pd.length - 1].endTime); }
    function itemCount() { return isContinuous() ? 1 : sel().perDay.length; }

    function entryHours(e) { return durationHours(e.startTime, e.endTime); }
    function entryEndDate(e) { return crossesMidnight(e.startTime, e.endTime) ? addDaysIso(e.date, 1) : e.date; }
    function entryIsNight(e) { return overlapsNight(e.date, e.startTime, entryEndDate(e), e.endTime); }
    function entryEffectiveMode(e) {
      if (e.forceMode === 'dzien' || e.forceMode === 'godzina') return e.forceMode;
      if (entryIsNight(e)) return 'godzina';
      if (e.mode === 'dzien') return 'dzien';
      if (entryHours(e) >= DAILY_THRESHOLD_HOURS) return 'dzien';
      return 'godzina';
    }
    function entryLocked(e) {
      return entryIsNight(e) || (entryHours(e) >= DAILY_THRESHOLD_HOURS && !e._prevEndTime);
    }
    function entryPrice(e) {
      var m = entryEffectiveMode(e);
      return m === 'godzina' ? effectiveRate(client, 'sesjaH') * entryHours(e) : effectiveRate(client, 'sesjaDzien');
    }
    function continuousIsNight() {
      var pd = sel().perDay;
      return overlapsNight(pd[0].date, pd[0].startTime, pd[pd.length - 1].date, pd[pd.length - 1].endTime);
    }
    function continuousEffectiveMode() {
      var s = sel();
      if (s.continuousForce === 'dzien' || s.continuousForce === 'godzina') return s.continuousForce;
      if (continuousIsNight()) return 'godzina';
      if (s.continuousMode === 'dzien') return 'dzien';
      var hpd = continuousHours() / s.dates.length;
      if (hpd >= DAILY_THRESHOLD_HOURS) return 'dzien';
      return 'godzina';
    }
    function continuousLocked() {
      var s = sel(); var hpd = continuousHours() / s.dates.length;
      return continuousIsNight() || (hpd >= DAILY_THRESHOLD_HOURS && !s._contPrevEndTime);
    }
    function continuousPrice() {
      var s = sel();
      return continuousEffectiveMode() === 'godzina' ? effectiveRate(client, 'sesjaH') * continuousHours() : effectiveRate(client, 'sesjaDzien') * s.dates.length;
    }

    dateBtn.onclick = function() {
      openCalendarPicker(sel().dates, function(dates) {
        var lastEntry = sel().perDay.length ? sel().perDay[sel().perDay.length - 1] : { startTime: '12:00', endTime: '18:00', studio: null };
        var perDay = dates.map(function(d) {
          var existing = sel().perDay.find(function(e) { return e.date === d; });
          return existing ? existing : { date: d, startTime: lastEntry.startTime, endTime: lastEntry.endTime, mode: 'godzina', studio: lastEntry.studio || null };
        });
        state.sesjaSelection[client.id] = { dates: dates, perDay: perDay, continuous: dates.length > 1 ? sel().continuous : false, continuousMode: 'godzina', continuousStudio: sel().continuousStudio || null };
        refresh();
      });
    };

    function editDay(idx) {
      var entry = sel().perDay[idx];
      openTimePicker(entry.startTime, 'Start · ' + formatIsoDateDisplay(entry.date), 'O której się zaczęła?', function(startTime) {
        openTimePicker(entry.endTime, 'Koniec · ' + formatIsoDateDisplay(entry.date), 'Jeśli wcześniej niż start, sesja przechodzi na następny dzień.', function(endTime) {
          sel().perDay[idx].startTime = startTime;
          sel().perDay[idx].endTime = endTime;
          // A manual time edit invalidates any earlier "przełącz na dzienną" choice for this
          // slot — fall back to a fresh auto-computed mode instead of keeping a stale label.
          sel().perDay[idx].mode = 'godzina';
          delete sel().perDay[idx]._prevEndTime;
          refresh();
        });
      });
    }

    function cycleDayMode(idx) {
      var entry = sel().perDay[idx];
      // Ręczny wybór zawsze wygrywa z automatem (też w porze nocnej i przy >= 8h); kolejne stuknięcie wraca do automatu.
      if (entry.forceMode) { delete entry.forceMode; refresh(); return; }
      if (entryLocked(entry)) { entry.forceMode = entryEffectiveMode(entry) === 'dzien' ? 'godzina' : 'dzien'; refresh(); return; }

      if (entry.mode === 'dzien') {
        if (entry._prevEndTime) {
          entry.endTime = entry._prevEndTime;
          delete entry._prevEndTime;
        }
        entry.mode = 'godzina';
        refresh();
        return;
      }

      if (entryHours(entry) < DAILY_THRESHOLD_HOURS) {
        var savedEnd = entry.endTime;
        entry.endTime = addHoursToTime(entry.startTime, DAILY_THRESHOLD_HOURS);
        if (entryIsNight(entry)) { entry.endTime = savedEnd; entry.forceMode = 'dzien'; refresh(); return; }
        entry._prevEndTime = savedEnd;
      }
      entry.mode = 'dzien';
      refresh();
    }

    function cycleContinuousMode() {
      var s = sel();
      if (s.continuousForce) { delete s.continuousForce; refresh(); return; }
      if (continuousLocked()) { s.continuousForce = continuousEffectiveMode() === 'dzien' ? 'godzina' : 'dzien'; refresh(); return; }

      if (s.continuousMode === 'dzien') {
        if (s._contPrevEndTime) {
          s.perDay[s.perDay.length - 1].endTime = s._contPrevEndTime;
          delete s._contPrevEndTime;
        }
        s.continuousMode = 'godzina';
        refresh();
        return;
      }

      var hpd = continuousHours() / s.dates.length;
      if (hpd < DAILY_THRESHOLD_HOURS) {
        var neededTotal = DAILY_THRESHOLD_HOURS * s.dates.length;
        var deficit = neededTotal - continuousHours();
        var last = s.perDay[s.perDay.length - 1];
        var savedEnd = last.endTime;
        last.endTime = addHoursToTime(last.endTime, deficit);
        if (continuousIsNight()) { last.endTime = savedEnd; s.continuousForce = 'dzien'; refresh(); return; }
        s._contPrevEndTime = savedEnd;
      }
      s.continuousMode = 'dzien';
      refresh();
    }

    function toggleContinuous() {
      if (sel().dates.length < 2) return;
      sel().continuous = !sel().continuous;
      refresh();
    }

    function modePillHtml(effMode, locked, isNight, forced) {
      var label = effMode === 'dzien' ? 'Dzienna' : 'Godzinowa';
      var title = forced
        ? 'Wybrane ręcznie — stuknij, żeby wrócić do automatu.'
        : (isNight
          ? 'Sesja obejmuje porę nocną (' + state.nightHours.start + '–' + state.nightHours.end + ') — automat liczy godzinowo. Stuknij, żeby wymusić stawkę dzienną.'
          : (locked ? 'Sesja trwa ' + DAILY_THRESHOLD_HOURS + 'h lub dłużej — automat liczy dziennie. Stuknij, żeby wymusić stawkę godzinową.' : 'Stuknij, żeby przełączyć na stawkę dzienną.'));
      return '<button type="button" class="mode-pill ' + effMode + (forced ? ' forced' : '') + '" title="' + escapeHtml(title) + '">' + label + (forced ? ' ✎ ręcznie' : (isNight ? ' 🌙' : '')) + '</button>';
    }

    function studioPillHtml(studioKey, idxOrContinuous) {
      var studio = studioByKey(studioKey);
      var label = studio ? studio.label : 'Wybierz studio ⚠️';
      return '<button type="button" class="mode-pill studio-pill' + (studio ? '' : ' unset') + '" data-studio-pill="' + idxOrContinuous + '">' + label + '</button>';
    }

    function cycleStudio(idxOrContinuous) {
      var order = STUDIO_OPTIONS.map(function(s) { return s.key; });
      if (idxOrContinuous === 'continuous') {
        var cur = sel().continuousStudio;
        var next = order[(order.indexOf(cur) + 1) % order.length];
        sel().continuousStudio = next;
      } else {
        var entry = sel().perDay[idxOrContinuous];
        var curE = entry.studio;
        var nextE = order[(order.indexOf(curE) + 1) % order.length];
        entry.studio = nextE;
      }
      refresh();
    }

    function refresh() {
      if (!isConfigured()) {
        dateLabel.textContent = 'Wybierz termin w kalendarzu';
        rowsEl.innerHTML = '';
        summaryEl.textContent = 'Najpierw wybierz termin w kalendarzu.';
        priceInp.value = 0; priceInp.readOnly = false;
        validate(); return;
      }
      var s = sel(); var days = s.dates.length;
      dateLabel.textContent = days > 1 ? formatIsoDateDisplay(s.dates[0]) + ' – ' + formatIsoDateDisplay(s.dates[days - 1]) + ' (' + days + ' dni)' : formatIsoDateDisplay(s.dates[0]);

      var rowsHtml = '';
      if (days > 1) {
        rowsHtml += '<div class="continuous-toggle' + (s.continuous ? ' on' : '') + '" id="continuousToggle"><span class="box">✓</span><span>Połącz w jedną ciągłą sesję (' + formatIsoDateDisplay(s.dates[0]) + ' → ' + formatIsoDateDisplay(s.dates[days - 1]) + ')</span></div>';
      }
      if (!isContinuous()) {
        rowsHtml += s.perDay.map(function(e, idx) {
          var h = entryHours(e);
          return '<div class="day-row"><div style="flex:1;"><div class="day-row-date">' + formatIsoDateDisplay(e.date) + '</div><div class="day-row-hours">' + fmtHours(h) + (crossesMidnight(e.startTime, e.endTime) ? ' · do następnego dnia' : '') + '</div>' + modePillHtml(entryEffectiveMode(e), entryLocked(e), entryIsNight(e), !!e.forceMode) + ' ' + studioPillHtml(e.studio, idx) + '</div><div class="day-row-time" data-day-idx="' + idx + '">' + e.startTime + '–' + e.endTime + '</div></div>';
        }).join('');
      } else {
        var pd = s.perDay;
        rowsHtml += '<div class="day-row"><div style="flex:1;"><div class="day-row-date">' + formatIsoDateDisplay(pd[0].date) + ' → ' + formatIsoDateDisplay(pd[pd.length - 1].date) + '</div><div class="day-row-hours">' + fmtHours(continuousHours()) + '</div>' + modePillHtml(continuousEffectiveMode(), continuousLocked(), continuousIsNight(), !!s.continuousForce) + ' ' + studioPillHtml(s.continuousStudio, 'continuous') + '</div><div class="day-row-time" data-continuous="1">' + pd[0].startTime + ' → ' + pd[pd.length - 1].endTime + '</div></div>';
      }
      rowsEl.innerHTML = rowsHtml;

      var toggleEl = document.getElementById('continuousToggle');
      if (toggleEl) toggleEl.onclick = toggleContinuous;

      rowsEl.querySelectorAll('.day-row-time').forEach(function(el) {
        el.onclick = function() {
          if (el.hasAttribute('data-continuous')) {
            var pd2 = sel().perDay;
            openTimePicker(pd2[0].startTime, 'Start · ' + formatIsoDateDisplay(pd2[0].date), 'Kiedy zaczyna się cała sesja?', function(startTime) {
              openTimePicker(pd2[pd2.length - 1].endTime, 'Koniec · ' + formatIsoDateDisplay(pd2[pd2.length - 1].date), 'Kiedy kończy się cała sesja?', function(endTime) {
                sel().perDay[0].startTime = startTime;
                sel().perDay[pd2.length - 1].endTime = endTime;
                sel().continuousMode = 'godzina';
                delete sel()._contPrevEndTime;
                refresh();
              });
            });
          } else {
            editDay(Number(el.getAttribute('data-day-idx')));
          }
        };
      });
      rowsEl.querySelectorAll('.mode-pill:not(.studio-pill)').forEach(function(el, idx) {
        el.onclick = function(e) {
          e.stopPropagation();
          if (isContinuous()) cycleContinuousMode(); else cycleDayMode(idx);
        };
      });
      rowsEl.querySelectorAll('[data-studio-pill]').forEach(function(el) {
        el.onclick = function(e) {
          e.stopPropagation();
          var raw = el.getAttribute('data-studio-pill');
          cycleStudio(raw === 'continuous' ? 'continuous' : Number(raw));
        };
      });

      recomputePrice();
    }

    function recomputePrice() {
      var freeCheck = document.getElementById('sesjaFreeCheck');
      var isFree = freeCheck && freeCheck.checked;
      if (isContinuous()) {
        priceInp.readOnly = isFree;
        if (!isFree) priceInp.value = Math.round(continuousPrice());
      } else if (itemCount() === 1) {
        priceInp.readOnly = isFree;
        if (!isFree) priceInp.value = Math.round(entryPrice(sel().perDay[0]));
      } else {
        priceInp.readOnly = true;
        if (!isFree) { var total = sel().perDay.reduce(function(sum, e) { return sum + entryPrice(e); }, 0); priceInp.value = Math.round(total); }
      }
      if (isFree) priceInp.value = 0;
      updateSummary();
      validate();
    }

    function updateSummary() {
      if (!isConfigured()) return;
      var count = itemCount();
      var price = Number(priceInp.value) || 0;
      var base;
      if (count === 1) base = 'Utworzy 1 pozycję · ' + fmt(price);
      else { var total = sel().perDay.reduce(function(sum, e) { return sum + entryPrice(e); }, 0); base = 'Utworzy ' + count + ' pozycje, każda wyceniona wg swojej długości i wybranej stawki · razem ' + fmt(Math.round(total)); }
      summaryEl.innerHTML = escapeHtml(base);
    }

    function studiosConfigured() {
      if (!isConfigured()) return false;
      if (isContinuous()) return !!sel().continuousStudio;
      return sel().perDay.every(function(e) { return !!e.studio; });
    }

    function validate() {
      var priceVal = priceInp.value;
      var ok = isConfigured() && priceVal !== '' && !isNaN(Number(priceVal)) && Number(priceVal) >= 0 && studiosConfigured();
      addBtn.disabled = !ok; return ok;
    }

    priceInp.oninput = function() { updateSummary(); validate(); };

    function trySubmit() {
      if (!validate()) {
        errEl.textContent = !isConfigured() ? 'Wybierz najpierw termin w kalendarzu.' : (!studiosConfigured() ? 'Wybierz studio dla każdego dnia (plakietka przy dniu).' : 'Podaj poprawną cenę (liczba, min. 0).');
        errEl.classList.add('show'); return;
      }
      errEl.classList.remove('show');
      var s = sel(); var note = noteInp.value.trim(); var price = priceInp.value; var count = itemCount();
      var freeChk = document.getElementById('sesjaFreeCheck');
      var isFreeSession = !!(freeChk && freeChk.checked);
      // Cena pozycji: gratis => 0 zł; pojedyncza sesja => to, co jest w polu ceny (też po ręcznej edycji);
      // wiele dni => wycena każdego dnia osobno.
      function savedEntryPrice(e) { return isFreeSession ? 0 : (count === 1 ? Number(price) : Math.round(entryPrice(e))); }
      var sub;
      if (isContinuous()) {
        var pd = s.perDay;
        var contStudio = studioByKey(s.continuousStudio);
        sub = 'Jedna ciągła sesja:<br><strong>' + formatIsoDateDisplay(pd[0].date) + ' ' + pd[0].startTime + ' → ' + formatIsoDateDisplay(pd[pd.length - 1].date) + ' ' + pd[pd.length - 1].endTime + '</strong><br>' + fmtHours(continuousHours()) + ' — ' + fmt(price) + '.<br>Studio: ' + escapeHtml(contStudio.label) + '.';
      } else if (count === 1) {
        var studio1 = studioByKey(s.perDay[0].studio);
        sub = escapeHtml(formatSessionLabel(s.perDay[0].date, note, s.perDay[0].startTime, s.perDay[0].endTime)) + '<br>' + fmt(price) + '.<br>Studio: ' + escapeHtml(studio1.label) + '.';
      } else {
        var rows = s.perDay.map(function(e) { return formatIsoDateDisplay(e.date) + ' ' + e.startTime + '–' + e.endTime + ' — ' + fmt(savedEntryPrice(e)) + ' · ' + escapeHtml(studioByKey(e.studio).label); }).join('<br>');
        sub = 'Utworzysz ' + count + ' pozycje:<br>' + rows + '<br><strong>Razem: ' + fmt(price) + '</strong>';
      }
      openModal({
        title: count === 1 ? 'Dodać sesję?' : 'Dodać ' + count + ' sesje?', sub: sub, confirmLabel: count === 1 ? 'Dodaj' : 'Dodaj ' + count + ' pozycje', danger: false,
        onConfirm: function() {
          if (isContinuous()) {
            var pd = s.perDay;
            var createdItem = addContinuousSession(client.id, { startDate: pd[0].date, endDate: pd[pd.length - 1].date, startTime: pd[0].startTime, endTime: pd[pd.length - 1].endTime, note: note, price: price, mode: continuousEffectiveMode(), hours: continuousHours(), forced: !!s.continuousForce });
            syncSessionToCalendar(client, createdItem, s.continuousStudio, pd[0].date, pd[0].startTime, pd[pd.length - 1].date, pd[pd.length - 1].endTime, note);
          } else {
            var createdItems = addPerDaySessions(client.id, {
              perDay: s.perDay.map(function(e) { return { date: e.date, startTime: e.startTime, endTime: e.endTime, price: savedEntryPrice(e), hours: entryHours(e), mode: entryEffectiveMode(e), forced: !!e.forceMode }; }),
              note: note, mode: count === 1 ? entryEffectiveMode(s.perDay[0]) : 'mieszane'
            });
            s.perDay.forEach(function(e, idx) {
              var endDateIso = crossesMidnight(e.startTime, e.endTime) ? addDaysIso(e.date, 1) : e.date;
              syncSessionToCalendar(client, createdItems[idx], e.studio, e.date, e.startTime, endDateIso, e.endTime, note);
            });
          }
          state.sesjaSelection[client.id] = { dates: [], perDay: [], continuous: false, continuousMode: null, continuousStudio: null };
          offerFollowupItems(client.id);
        }
      });
    }
    addBtn.onclick = trySubmit;
    priceInp.onkeydown = function(e) { if (e.key === 'Enter') trySubmit(); };

    refresh();
  }
  function ensureSettingsFab() {
    if (state.view === 'settings') { var old = document.getElementById('settingsFab'); if (old) old.remove(); return; }
    var btn = document.getElementById('settingsFab');
    if (!btn) {
      btn = document.createElement('button');
      btn.id = 'settingsFab';
      btn.className = 'settings-fab';
      btn.innerHTML = '⚙️';
      btn.setAttribute('aria-label', 'Ustawienia');
      document.body.appendChild(btn);
    }
    btn.onclick = function() { state.view = 'settings'; render(); };
  }
  function currentContextLabel() {
    if (state.view === 'detail' && state.activeClientId) {
      var c = state.clients.find(function(x) { return x.id === state.activeClientId; });
      return 'Klient: ' + (c ? c.name : '?');
    }
    if (state.view === 'labelDetail' && state.activeLabelId) {
      var l = state.labels.find(function(x) { return x.id === state.activeLabelId; });
      return 'Wytwórnia: ' + (l ? l.name : '?');
    }
    var viewNames = { list: 'Lista klientów', settings: 'Ustawienia', backup: 'Kopia zapasowa', trash: 'Kosz', stats: 'Statystyki', labels: 'Lista wytwórni', feedback: 'Lista zgłoszeń' };
    return 'Ekran: ' + (viewNames[state.view] || state.view);
  }
  function openFeedbackModal() {
    var ctx = currentContextLabel();
    var overlay = document.createElement('div'); overlay.className = 'modal-overlay';
    overlay.innerHTML = '<div class="modal-box"><div class="modal-title">Zgłoś problem albo uwagę</div>' +
      '<div class="modal-sub">Kontekst: <strong>' + escapeHtml(ctx) + '</strong> · zgłasza: <strong>' + escapeHtml(profileByKey(state.currentProfile).label) + '</strong>. Opisz krótko co nie gra — im dokładniej (np. co kliknąłeś, czego się spodziewałeś), tym łatwiej to naprawić.</div>' +
      '<textarea id="feedbackInput" class="modal-input" style="height:100px; resize:vertical;" placeholder="np. Kliknąłem + przy Bitach i nic się nie dodało…"></textarea>' +
      '<div class="modal-actions"><button class="modal-cancel" id="feedbackCancelBtn">Anuluj</button><button class="modal-confirm" id="feedbackSendBtn">Wyślij zgłoszenie</button></div></div>';
    document.body.appendChild(overlay);
    var inp = document.getElementById('feedbackInput');
    setTimeout(function() { inp.focus(); }, 50);
    document.getElementById('feedbackCancelBtn').onclick = function() { overlay.remove(); };
    document.getElementById('feedbackSendBtn').onclick = function() {
      var text = inp.value.trim();
      if (!text) { inp.style.borderColor = '#d4685f'; return; }
      overlay.remove();
      var entry = { id: uid(), text: text, context: ctx, profile: state.currentProfile, createdAt: Date.now() };
      state.feedback.unshift(entry);
      dbSet('feedback', entry.id, entry, 'zgłoszenie');
      showToast('Wysłano zgłoszenie — dzięki!');
    };
  }
  function ensureFeedbackFab() {
    var btn = document.getElementById('feedbackFab');
    if (!btn) {
      btn = document.createElement('button');
      btn.id = 'feedbackFab';
      btn.className = 'settings-fab feedback-fab';
      btn.innerHTML = '💬';
      btn.title = 'Zgłoś problem albo uwagę (tryb testów)';
      document.body.appendChild(btn);
    }
    btn.onclick = openFeedbackModal;
  }
  function ensureProfileFab() {}

  function goBack() {
    var v = state.view;
    if (v === 'labels') { state.view = 'list'; render(); }
    else if (v === 'labelDetail') { state.view = 'labels'; render(); }
    else if (v === 'settings') { state.view = 'list'; render(); }
    else if (v === 'stats') { state.view = (state.statsTarget && state.statsTarget.type === 'label') ? 'labelDetail' : 'detail'; render(); }
    else if (v === 'trash') { state.view = 'settings'; render(); }
    else if (v === 'feedback') { state.view = 'settings'; render(); }
    else if (v === 'backup') { state.view = 'list'; render(); }
    else if (v === 'detail') { state.view = 'list'; render(); }
  }
  function render() {
    try {
      if (state.view === 'detail' && state.activeClientId) renderDetail();
      else if (state.view === 'labelDetail' && state.activeLabelId) renderLabelDetail();
      else if (state.view === 'settings') renderSettings();
      else if (state.view === 'backup') renderBackup();
      else if (state.view === 'trash') renderTrash();
      else if (state.view === 'stats') renderStats();
      else if (state.view === 'labels') renderLabelsList();
      else if (state.view === 'feedback') renderFeedbackList();
      else renderList();
      ensureSettingsFab();
      ensureProfileFab();
      ensureFeedbackFab();
    } catch (err) {
      showFatalError('render() crash: ' + (err && (err.stack || err.message) || err));
    }
  }

  // Swipe-to-go-back, like the native iOS gesture but with a wider trigger
  // zone (left 60% of the screen, not just the physical edge) so it's easy
  // to reach with a thumb. Skipped while any overlay (modal/calendar/picker)
  // is open, since those already have their own gestures and closing.
  (function() {
    var sx = 0, sy = 0, active = false;
    document.addEventListener('touchstart', function(e) {
      if (state.view === 'list' || document.querySelector('.modal-overlay')) { active = false; return; }
      var t = e.touches[0];
      active = t.clientX < window.innerWidth * 0.6;
      if (active) { sx = t.clientX; sy = t.clientY; }
    }, { passive: true });
    document.addEventListener('touchend', function(e) {
      if (!active) return;
      active = false;
      if (document.querySelector('.modal-overlay')) return;
      var t = e.changedTouches[0];
      var dx = t.clientX - sx, dy = Math.abs(t.clientY - sy);
      if (dx > 70 && dy < 60) goBack();
    }, { passive: true });
  })();

  window.addEventListener("rozliczenia-ready", loadAll, {once:true});
  window.addEventListener("rozliczenia-refresh", function(){
    if(document.querySelector('.modal-overlay')) return;
    var el=document.getElementById('app'); el.inert=true;
    loadAll().finally(function(){ if(!document.getElementById('drive-gate'))el.inert=false; });
  });
  window.addEventListener("rozliczenia-calendar-link", function(e){
    var d=e.detail, apply=function(i){
      if(!i||i.id!==d.itemId)return;
      if(d.method==='create_event'||d.method==='move_event'){i.googleEventId=d.eventId;i.googleCalendarId=d.calendarId;}
      else if(d.method==='delete_event'){i.googleEventId=null;i.calendarEventDeleted=true;}
    };
    state.clients.forEach(function(c){c.items.forEach(apply);});
    state.trash.forEach(function(t){if(t.type==='item')apply(t.data);});
    if(!document.querySelector('.modal-overlay'))render();
  });
})();
