(function () {
  'use strict';

  var PROD_API = 'https://hwa-kunden.veit-hoehn.workers.dev';
  var API = PROD_API;
  var host = location.hostname;
  if (host === 'localhost' || host === '127.0.0.1') {
    var qa = new URLSearchParams(location.search).get('api');
    if (qa) API = qa.replace(/\/+$/, '');
  }
  // Kaputter Link (z. B. „#%“) darf das Skript nicht abbrechen: dann bleibt der Token leer und die Fehlerseite erscheint
  var TOKEN = (function () { try { return decodeURIComponent((location.hash || '').replace(/^#/, '')).trim(); } catch (e) { return ''; } })();

  var CONTACT = { tel: '+491706940908', telShow: '0170 6940908', wa: 'https://wa.me/491706940908', mail: 'kontakt@hwa-hoehn.de' };
  var DEBOUNCE = 1200;
  var MAX_TEXT = 5000, MAX_OPT = 500;

  var $ = function (id) { return document.getElementById(id); };
  var app = $('app');
  var bar = $('bar'), countEl = $('count'), statusEl = $('status'), progFill = $('progfill');
  var navBtn = $('navbtn'), navPanel = $('navpanel'), footNote = $('foot-note');
  var dlg = $('dlg');

  var state = {
    portal: null,
    forms: [],
    cur: null,          // aktueller Bogen
    fields: {},         // fieldId -> {item, update(value)}
    tone: 'Sie',
    drafts: [],
    notes: [],
    favorite: null,
    parts: [],          // Teile des offenen Bogens
    part: -1            // -1 Start, parts.length Abschluss
  };
  var view = { cleanup: [] };
  var save = { timer: null, inflight: false, again: false, fails: 0, retry: null, lastOk: null, mode: 'idle' };
  var storeKey = null;
  var mem = {};
  var navBuilder = null;

  /* ---------- kleine Helfer ---------- */
  function el(tag, opts, kids) {
    var e = document.createElement(tag);
    opts = opts || {};
    if (opts.cls) e.className = opts.cls;
    if (opts.text != null) e.textContent = opts.text;
    if (opts.attrs) for (var k in opts.attrs) if (opts.attrs[k] != null) e.setAttribute(k, opts.attrs[k]);
    if (kids) kids.forEach(function (c) { if (c) e.appendChild(c); });
    return e;
  }
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); }
  function du() { return state.tone === 'du'; }
  function hhmm(ms) { return new Date(ms).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }); }
  function dmy(s) { var d = new Date(s); return isNaN(d) ? '' : d.toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' }); }
  function reduceMotion() { return window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches; }
  function hashToken(t) {
    var h1 = 0xdeadbeef, h2 = 0x41c6ce57;
    for (var i = 0; i < t.length; i++) {
      var c = t.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 2654435761);
      h2 = Math.imul(h2 ^ c, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (h2 >>> 0).toString(16) + (h1 >>> 0).toString(16);
  }

  /* ---------- lokaler Speicher (nur noch nicht gesendete Änderungen) ---------- */
  function readStore() {
    var raw = null;
    try { raw = localStorage.getItem(storeKey); } catch (e) { raw = mem[storeKey] || null; }
    try { var o = raw && JSON.parse(raw); return o && typeof o === 'object' ? o : {}; } catch (e2) { return {}; }
  }
  function writeStore(o) {
    var s = JSON.stringify(o);
    try { localStorage.setItem(storeKey, s); } catch (e) { mem[storeKey] = s; }
  }
  function persistPending(form) {
    var o = readStore();
    if (Object.keys(form.pending).length) o[form.id] = form.pending; else delete o[form.id];
    writeStore(o);
  }

  /* ---------- Netz ---------- */
  function request(method, path, body, keepalive) {
    var opts = { method: method, headers: { 'Authorization': 'Bearer ' + TOKEN }, cache: 'no-store', credentials: 'omit' };
    if (body !== undefined) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
    if (keepalive) opts.keepalive = true;
    return fetch(API + path, opts).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) { return { status: r.status, ok: r.ok, data: j }; });
    });
  }

  /* ---------- Status ---------- */
  function setStatus(mode, text) {
    save.mode = mode;
    statusEl.textContent = text || '';
    statusEl.classList.toggle('is-err', mode === 'err');
  }
  function showSaved() {
    setStatus('ok', save.lastOk ? 'Gespeichert um ' + hhmm(save.lastOk) : '');
  }
  function openCount() { return state.cur ? Object.keys(state.cur.pending).length : 0; }

  /* ---------- Speichern ---------- */
  function scheduleSave() {
    clearTimeout(save.timer);
    clearTimeout(save.retry);
    setStatus('saving', 'Wird gespeichert …');
    save.timer = setTimeout(function () { flush(false); }, DEBOUNCE);
  }

  function flush(keepalive) {
    var form = state.cur;
    if (!form || form.status !== 'offen') return Promise.resolve(true);
    clearTimeout(save.timer);
    if (!Object.keys(form.pending).length) return Promise.resolve(true);
    if (save.inflight) { save.again = true; return Promise.resolve(false); }
    var sent = {};
    for (var k in form.pending) sent[k] = form.pending[k];
    if (keepalive) {
      request('PUT', '/p/forms/' + encodeURIComponent(form.id) + '/answers', { changes: sent }, true).catch(function () {});
      return Promise.resolve(false);
    }
    save.inflight = true;
    setStatus('saving', 'Wird gespeichert …');
    return request('PUT', '/p/forms/' + encodeURIComponent(form.id) + '/answers', { changes: sent }).then(function (r) {
      save.inflight = false;
      if (r.ok) {
        save.fails = 0;
        for (var id in sent) {
          var p = form.pending[id];
          if (p && p.t === sent[id].t) delete form.pending[id];
        }
        persistPending(form);
        var a = r.data && r.data.answers;
        if (a && typeof a === 'object') {
          for (var fid in a) {
            if (form.pending[fid]) continue;
            var old = form.answers[fid];
            form.answers[fid] = a[fid];
            if (!old || JSON.stringify(old.v) !== JSON.stringify(a[fid].v)) refreshField(fid);
          }
        }
        if (r.data && r.data.updatedAt) form.updatedAt = r.data.updatedAt;
        save.lastOk = Date.now();
        updateProgress();
        if (Object.keys(form.pending).length) { scheduleSave(); return false; }
        showSaved();
        return true;
      }
      return handleSaveError(r.status, r.data && r.data.error);
    }, function () {
      save.inflight = false;
      return backoff('Offline – wird nachgeschickt');
    });
  }

  function backoff(text) {
    save.fails++;
    setStatus('off', text);
    var wait = Math.min(60000, 2000 * Math.pow(2, Math.min(save.fails - 1, 5)));
    clearTimeout(save.retry);
    save.retry = setTimeout(function () { flush(false); }, wait);
    return false;
  }

  function handleSaveError(status, code) {
    if (status === 409 || code === 'abgeschickt') { reloadReadOnly(); return false; }
    if (status === 404 || status === 410 || status === 423) { showProblem(code || (status === 404 ? 'unbekannt' : status === 410 ? 'abgelaufen' : 'gesperrt')); return false; }
    if (status === 429) { return backoffLong('Gerade viel los – wird in Kürze nachgeschickt'); }
    if (status === 400) { setStatus('err', 'Konnte nicht gespeichert werden. Bitte Seite neu laden.'); return false; }
    return backoff('Server antwortet nicht – wird nachgeschickt');
  }
  function backoffLong(text) {
    setStatus('off', text);
    clearTimeout(save.retry);
    save.retry = setTimeout(function () { flush(false); }, 30000);
    return false;
  }

  function setAnswer(fid, v) {
    var form = state.cur;
    var t = Date.now();
    var prev = form.answers[fid];
    if (prev && prev.t >= t) t = prev.t + 1;
    var rec = { v: v, t: t };
    form.answers[fid] = rec;
    form.pending[fid] = rec;
    persistPending(form);
    updateProgress();
    scheduleSave();
  }

  /* ---------- Antworten prüfen ---------- */
  function isAnswerable(it) { return it.type === 'text' || it.type === 'textarea' || it.type === 'choice'; }
  function answered(it, rec) {
    if (!rec) return false;
    var v = rec.v;
    if (it.type === 'choice') return !!(v && v.sel && v.sel.length);
    return typeof v === 'string' && v.trim() !== '';
  }
  function counts(form) {
    var total = 0, done = 0;
    form.definition.items.forEach(function (it) {
      if (!isAnswerable(it)) return;
      total++;
      if (answered(it, form.answers[it.id])) done++;
    });
    return { total: total, done: done };
  }
  function updateProgress() {
    var form = state.cur;
    if (!form) return;
    var c = counts(form);
    progFill.style.transform = 'scaleX(' + (c.total ? c.done / c.total : 0) + ')';
  }

  /* ---------- Felder ---------- */
  function refreshField(fid) {
    var f = state.fields[fid];
    if (!f) return;
    var ae = document.activeElement;
    if (ae && f.root.contains(ae) && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA') && ae.type !== 'checkbox' && ae.type !== 'radio') return;
    f.update(state.cur.answers[fid] ? state.cur.answers[fid].v : null);
  }

  function grow(ta) {
    ta.style.height = 'auto';
    ta.style.height = (ta.scrollHeight + 2) + 'px';
  }

  function hintEl(text, id) {
    return text ? el('p', { cls: 'k-hint', text: text, attrs: { id: id } }) : null;
  }

  function buildText(it, form) {
    var area = it.type === 'textarea';
    var inp = el(area ? 'textarea' : 'input', { cls: area ? 'k-area' : 'k-input', attrs: { id: 'f-' + it.id, maxlength: MAX_TEXT } });
    if (area) inp.rows = Math.max(3, Math.min(12, it.rows || 4));
    else { inp.type = 'text'; inp.setAttribute('autocomplete', 'off'); }
    if (it.hint) inp.setAttribute('aria-describedby', 'h-' + it.id);
    var rec = form.answers[it.id];
    inp.value = rec && typeof rec.v === 'string' ? rec.v : '';
    inp.addEventListener('input', function () { if (area) grow(inp); setAnswer(it.id, inp.value); });
    var root = el('div', { cls: 'k-q' }, [
      el('label', { cls: 'k-q-label', text: it.label, attrs: { 'for': 'f-' + it.id } }),
      hintEl(it.hint, 'h-' + it.id),
      inp
    ]);
    state.fields[it.id] = {
      item: it, root: root,
      update: function (v) { inp.value = typeof v === 'string' ? v : ''; if (area) grow(inp); }
    };
    if (area) setTimeout(function () { grow(inp); }, 0);
    return root;
  }

  function buildChoice(it, form) {
    var multi = !!it.multi;
    var name = 'c-' + it.id;
    var opts = el('div', { cls: 'k-opts' });
    var refs = {};
    var reset = null;
    function cur() {
      var rec = form.answers[it.id];
      var v = rec && rec.v && typeof rec.v === 'object' ? rec.v : {};
      return { sel: (v.sel || []).slice(), txt: Object.assign({}, v.txt || {}) };
    }
    function commit(val) {
      if (!val.sel.length) { val = { sel: [], txt: {} }; }
      setAnswer(it.id, val);
      syncUi(val);
    }
    function syncUi(val) {
      it.options.forEach(function (o) {
        var r = refs[o.id];
        var on = val.sel.indexOf(o.id) !== -1;
        r.input.checked = on;
        if (r.extra) {
          r.extra.hidden = !on;
          var t = val.txt && val.txt[o.id] || '';
          if (document.activeElement !== r.text) r.text.value = t;
        }
      });
      if (reset) reset.hidden = !(val.sel.length && !multi);
    }
    it.options.forEach(function (o) {
      var inp = el('input', { attrs: { type: multi ? 'checkbox' : 'radio', name: name, value: o.id } });
      var lab = el('label', { cls: 'k-opt' }, [inp, el('span', { text: o.label })]);
      var r = { input: inp };
      refs[o.id] = r;
      inp.addEventListener('change', function () {
        var c = cur();
        var i = c.sel.indexOf(o.id);
        if (multi) {
          if (inp.checked && i === -1) c.sel.push(o.id);
          if (!inp.checked && i !== -1) { c.sel.splice(i, 1); delete c.txt[o.id]; }
        } else {
          c = { sel: inp.checked ? [o.id] : [], txt: {} };
        }
        commit(c);
        if (inp.checked && r.text) r.text.focus();
      });
      opts.appendChild(lab);
      if (o.input) {
        var t = el('input', { cls: 'k-opt-input', attrs: { type: 'text', maxlength: MAX_OPT, autocomplete: 'off', placeholder: o.inputLabel || '', 'aria-label': (o.label + (o.inputLabel ? ': ' + o.inputLabel : '')) } });
        var extra = el('div', { cls: 'k-opt-extra' }, [t]);
        extra.hidden = true;
        r.text = t; r.extra = extra;
        t.addEventListener('input', function () {
          var c = cur();
          if (c.sel.indexOf(o.id) === -1) return;
          if (t.value) c.txt[o.id] = t.value; else delete c.txt[o.id];
          setAnswer(it.id, c);
        });
        opts.appendChild(extra);
      }
    });
    var root = el('fieldset', { cls: 'k-q' }, [
      el('legend', { cls: 'k-q-label', text: it.label }),
      hintEl(it.hint, 'h-' + it.id),
      opts
    ]);
    if (it.hint) root.setAttribute('aria-describedby', 'h-' + it.id);
    if (!multi) {
      reset = el('button', { cls: 'k-link k-reset', text: 'Auswahl entfernen', attrs: { type: 'button' } });
      reset.hidden = true;
      reset.addEventListener('click', function () { commit({ sel: [], txt: {} }); });
      root.appendChild(reset);
    }
    syncUi(cur());
    state.fields[it.id] = { item: it, root: root, update: function (v) { syncUi(v && typeof v === 'object' ? { sel: v.sel || [], txt: v.txt || {} } : { sel: [], txt: {} }); } };
    return root;
  }

  /* ---------- Bogen aufbauen ---------- */
  function renderItems(form, ro, items, flat) {
    var wrap = el('div', { cls: 'k-form' });
    (items || form.definition.items).forEach(function (it) {
      var node = null;
      if (it.type === 'section') {
        if (flat) return;
        node = el('h2', { cls: 'k-sec', text: String(it.title || '').replace(/^\s*\d+[.)]\s*/, ''), attrs: { id: 's-' + it.id, tabindex: '-1' } });
      } else if (it.type === 'hint') {
        node = el('p', { cls: 'k-hint k-hint-solo', text: it.text });
      } else if (it.type === 'label') {
        node = el('div', { cls: 'k-solo' }, [el('p', { cls: 'k-q-label', text: it.text }), it.hint ? el('p', { cls: 'k-hint', text: it.hint }) : null]);
      } else if (ro) {
        node = readOnlyItem(it, form);
      } else if (it.type === 'text' || it.type === 'textarea') {
        node = buildText(it, form);
      } else if (it.type === 'choice') {
        node = buildChoice(it, form);
      }
      if (node) wrap.appendChild(node);
    });
    return wrap;
  }

  function readOnlyItem(it, form) {
    if (!isAnswerable(it)) return null;
    var rec = form.answers[it.id];
    var q = el('div', { cls: 'k-q' }, [el('p', { cls: 'k-q-label', text: it.label })]);
    if (it.type === 'choice') {
      var optMap = {};
      (it.options || []).forEach(function (o) { optMap[o.id] = o; });
      var v = rec && rec.v || {};
      if (v.sel && v.sel.length) {
        var ul = el('ul', { cls: 'k-ro-list' });
        v.sel.forEach(function (id) {
          var o = optMap[id];
          if (!o) return;
          var t = o.label + (v.txt && v.txt[id] ? ': ' + v.txt[id] : '');
          ul.appendChild(el('li', { text: t }));
        });
        q.appendChild(ul);
      } else q.appendChild(el('p', { cls: 'k-ro-a k-ro-none', text: 'Keine Angabe' }));
    } else {
      var s = rec && typeof rec.v === 'string' ? rec.v : '';
      q.appendChild(el('p', { cls: 'k-ro-a' + (s.trim() ? '' : ' k-ro-none'), text: s.trim() ? s : 'Keine Angabe' }));
    }
    return q;
  }

  function toggleNav(open) {
    if (open === undefined) open = navPanel.hidden;
    if (open && navBuilder) navBuilder();
    navPanel.hidden = !open;
    navBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
  }
  navBtn.addEventListener('click', function () { toggleNav(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !navPanel.hidden) { toggleNav(false); navBtn.focus(); } });
  document.addEventListener('click', function (e) { if (!navPanel.hidden && !bar.contains(e.target)) toggleNav(false); });

  /* ---------- Ansichten ---------- */
  function resetView() {
    view.cleanup.forEach(function (f) { try { f(); } catch (e) { /* egal */ } });
    view.cleanup = [];
    Array.prototype.forEach.call(document.querySelectorAll('dialog.k-sheet'), closeDlgNode);
    clearTimeout(save.timer);
    state.fields = {};
    clear(app);
    navBuilder = null;
    document.body.classList.remove('k-wide');
    toggleNav(false);
    navBtn.hidden = true;
    bar.hidden = true;
    countEl.textContent = '';
    statusEl.textContent = '';
  }
  function title(text) { return el('h1', { cls: 'k-title', text: text, attrs: { tabindex: '-1' } }); }
  function focusTop() {
    var h = app.querySelector('h1');
    if (h) h.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }

  function showProblem(code) {
    resetView();
    var t, p;
    if (code === 'abgelaufen') { t = 'Dieser Link ist abgelaufen'; p = 'Ich schicke gern einen neuen Link. Eine kurze Nachricht genügt:'; }
    else if (code === 'gesperrt') { t = 'Dieser Link ist im Moment gesperrt'; p = 'Den Link habe ich angehalten. Eine kurze Nachricht genügt, dann klären wir das:'; }
    else if (code === 'zu_viele') { t = 'Gerade zu viele Anfragen'; p = 'Bitte in ein paar Minuten noch einmal versuchen. Falls es eilt:'; }
    else { t = 'Dieser Link ist nicht gültig'; p = 'Bitte den Link noch einmal vollständig aus der Nachricht öffnen. Klappt das nicht, genügt eine kurze Nachricht:'; }
    app.appendChild(title(t));
    app.appendChild(el('p', { cls: 'k-lead', text: p }));
    app.appendChild(contactList());
    if (code === 'zu_viele') {
      var again = el('button', { cls: 'k-btn k-btn-fill', text: 'Erneut versuchen', attrs: { type: 'button' } });
      again.addEventListener('click', start);
      app.appendChild(el('div', { cls: 'k-actions' }, [again]));
    }
    footNote.textContent = '';
    focusTop();
  }

  function contactList() {
    function a(text, href) { return el('li', null, [el('a', { cls: 'k-btn', text: text, attrs: { href: href } })]); }
    return el('ul', { cls: 'k-contact' }, [
      a('Anrufen: ' + CONTACT.telShow, 'tel:' + CONTACT.tel),
      a('WhatsApp schreiben', CONTACT.wa),
      a(CONTACT.mail, 'mailto:' + CONTACT.mail)
    ]);
  }

  function showNetworkError() {
    resetView();
    app.appendChild(title('Keine Verbindung'));
    app.appendChild(el('p', { cls: 'k-lead', text: 'Die Seite konnte nicht geladen werden. Bitte die Internetverbindung prüfen und noch einmal versuchen. Bereits eingegebene Antworten gehen dabei nicht verloren.' }));
    var b = el('button', { cls: 'k-btn k-btn-fill', text: 'Erneut versuchen', attrs: { type: 'button' } });
    b.addEventListener('click', start);
    app.appendChild(el('div', { cls: 'k-actions' }, [b]));
    footNote.textContent = '';
    focusTop();
  }

  // du: „Hallo Burak“; Sie: „Guten Tag Herr Schmidt“ nur bei Anrede mit Herr/Frau, sonst „Guten Tag“ (kein „Guten Tag Schreinerei …“)
  function greeting() {
    var name = String(state.portal.name || '').trim();
    if (du()) return ('Hallo ' + name).trim();
    return /^(Herr|Frau) \S/.test(name) ? 'Guten Tag ' + name : 'Guten Tag';
  }

  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }

  // Zeile der Übersicht: Titel, Status, optional Fortschrittslinie, rechts ein Wort
  function listRow(titleText, meta, word, frac, onClick) {
    var main = el('span', { cls: 'k-row-main' }, [el('span', { cls: 'k-row-title', text: titleText }), el('span', { cls: 'k-row-meta', text: meta })]);
    if (frac != null) {
      var fill = el('span', { cls: 'k-rprog-fill' });
      fill.style.transform = 'scaleX(' + frac + ')';
      main.appendChild(el('span', { cls: 'k-rprog', attrs: { 'aria-hidden': 'true' } }, [fill]));
    }
    var b = el('button', { cls: 'k-row', attrs: { type: 'button' } }, [main, el('span', { cls: 'k-row-act', text: word })]);
    b.addEventListener('click', onClick);
    return el('li', null, [b]);
  }

  function personBlock() {
    var pic = el('picture', null, [
      el('source', { attrs: { srcset: '/assets/portrait-88.webp', type: 'image/webp' } }),
      el('img', { attrs: { src: '/assets/portrait-88.jpg', alt: '', width: 44, height: 44 } })
    ]);
    return el('div', { cls: 'k-person' }, [pic, el('div', { cls: 'k-person-text' }, [
      el('p', { text: 'Veit Höhn, ' + (du() ? 'dein' : 'Ihr') + ' Ansprechpartner' }),
      el('div', { cls: 'k-person-links' }, [
        el('a', { text: 'Anrufen', attrs: { href: 'tel:' + CONTACT.tel } }),
        el('a', { text: 'WhatsApp', attrs: { href: CONTACT.wa } })
      ])
    ])]);
  }

  function showPortal() {
    var forms = state.forms, drafts = state.drafts;
    if (forms.length === 1 && !drafts.length) return showForm(forms[0]);
    if (!forms.length && drafts.length === 1) return showDraft(drafts[0]);
    resetView();
    state.cur = null;
    app.appendChild(title(greeting()));
    app.appendChild(el('p', { cls: 'k-lead', text: forms.length && drafts.length
      ? (du() ? 'Hier findest du deine Fragebögen und Entwürfe. Deine Eingaben werden automatisch gespeichert.' : 'Hier finden Sie Ihre Fragebögen und Entwürfe. Ihre Eingaben werden automatisch gespeichert.')
      : forms.length
      ? (du() ? 'Hier findest du deine Fragebögen. Alles wird beim Ausfüllen automatisch gespeichert.' : 'Hier finden Sie Ihre Fragebögen. Alles wird beim Ausfüllen automatisch gespeichert.')
      : drafts.length ? (du() ? 'Hier findest du die Entwürfe. Schau sie dir an und sag mir, was dir gefällt und was nicht.' : 'Hier finden Sie die Entwürfe. Schauen Sie sie sich an und sagen Sie mir, was Ihnen gefällt und was nicht.')
      : (du() ? 'Im Moment ist noch nichts für dich vorbereitet.' : 'Im Moment ist noch nichts für Sie vorbereitet.') }));
    app.appendChild(personBlock());
    var both = forms.length && drafts.length;
    if (forms.length) {
      if (both) app.appendChild(el('h2', { cls: 'k-group', text: forms.length === 1 ? 'Fragebogen' : 'Fragebögen' }));
      var ul = el('ul', { cls: 'k-rows' });
      forms.forEach(function (f) {
        var c = counts(f), sent = f.status === 'abgeschickt';
        var meta = sent ? 'Abgeschickt' + (f.submittedAt ? ' am ' + dmy(f.submittedAt) : '') : (c.done + ' von ' + c.total + ' beantwortet');
        ul.appendChild(listRow(f.title, meta, sent ? 'Ansehen' : (c.done ? 'Weiter' : 'Öffnen'), sent ? null : (c.total ? c.done / c.total : 0), function () { showForm(f); }));
      });
      app.appendChild(ul);
    }
    if (drafts.length) {
      if (both) app.appendChild(el('h2', { cls: 'k-group', text: drafts.length === 1 ? 'Entwurf' : 'Entwürfe' }));
      var dl = el('ul', { cls: 'k-rows' });
      drafts.forEach(function (d) {
        var c = draftNotes(d).length;
        var meta = (c ? plural(c, 'Anmerkung', 'Anmerkungen') : 'Noch keine Anmerkungen') + (state.favorite === d.id ? '. ' + (du() ? 'Dein' : 'Ihr') + ' Favorit.' : '');
        dl.appendChild(listRow(d.title, meta, 'Öffnen', null, function () { showDraft(d); }));
      });
      app.appendChild(dl);
    }
    setFoot();
    focusTop();
  }

  function setFoot() {
    var e = state.portal && state.portal.expiresAt ? dmy(state.portal.expiresAt) : '';
    footNote.textContent = e ? (du() ? 'Dein Link gilt bis ' : 'Ihr Link gilt bis ') + e + '.' : '';
  }

  function backLink(fn) {
    var back = el('button', { cls: 'k-link k-back', text: 'Zurück zur Übersicht', attrs: { type: 'button' } });
    back.addEventListener('click', fn);
    return back;
  }

  /* ---------- Fragebogen: Teile ---------- */
  // Teil = section-Item; Items davor bilden einen ersten Teil mit dem Bogentitel
  function partsOf(form) {
    var parts = [], p = null;
    form.definition.items.forEach(function (it) {
      if (it.type === 'section') {
        p = { id: it.id, title: String(it.title || '').replace(/^\s*\d+[.)]\s*/, '') || ('Teil ' + (parts.length + 1)), items: [] };
        parts.push(p);
        return;
      }
      if (!p) { p = { id: '_intro', title: form.title, items: [] }; parts.push(p); }
      p.items.push(it);
    });
    return parts;
  }
  function partStat(form, part) {
    var t = 0, d = 0;
    part.items.forEach(function (it) {
      if (!isAnswerable(it)) return;
      t++;
      if (answered(it, form.answers[it.id])) d++;
    });
    return { total: t, done: d };
  }
  function partKey(form) { return storeKey + '-teil-' + form.id; }
  function recallPart(form) {
    var id = null;
    try { id = localStorage.getItem(partKey(form)); } catch (e) { id = mem[partKey(form)] || null; }
    if (id === '_end') return state.parts.length;
    for (var i = 0; i < state.parts.length; i++) if (state.parts[i].id === id) return i;
    return -1;
  }
  function rememberPart(form, idx) {
    var id = idx >= state.parts.length ? '_end' : state.parts[idx].id;
    try { localStorage.setItem(partKey(form), id); } catch (e) { mem[partKey(form)] = id; }
  }
  function forgetPart(form) {
    try { localStorage.removeItem(partKey(form)); } catch (e) { /* egal */ }
    delete mem[partKey(form)];
  }
  function firstOpenPart(form) {
    for (var i = 0; i < state.parts.length; i++) {
      var s = partStat(form, state.parts[i]);
      if (s.done < s.total) return i;
    }
    return state.parts.length;
  }

  function showForm(form) {
    resetView();
    state.cur = form;
    if (form.status === 'abgeschickt') return showReadOnly(form);
    state.parts = partsOf(form);
    renderStep(form, -1);
  }

  // Wechsel zwischen Start, Teilen und Abschluss: nur #app leeren, Speichern läuft weiter
  function renderStep(form, idx) {
    var parts = state.parts, n = parts.length;
    if (idx > n) idx = n;
    state.part = idx;
    clear(app);
    state.fields = {};
    toggleNav(false);
    if (idx < 0) {
      bar.hidden = true;
      navBtn.hidden = true;
      renderStart(form);
    } else {
      bar.hidden = false;
      navBtn.hidden = false;
      countEl.textContent = idx < n ? 'Teil ' + (idx + 1) + ' von ' + n : 'Abschicken';
      rememberPart(form, idx);
      navBuilder = function () { buildNav(form); };
      if (idx < n) renderPart(form, idx); else renderFinish(form);
      updateProgress();
      showSavedOrIdle();
    }
    setFoot();
    focusTop();
  }

  function buildNav(form) {
    clear(navPanel);
    var parts = state.parts, ul = el('ul');
    function item(label, count, i) {
      var b = el('button', { cls: 'k-nav-row' + (i === state.part ? ' is-cur' : ''), attrs: { type: 'button' } }, [el('span', { text: label }), count ? el('span', { cls: 'k-nav-n', text: count }) : null]);
      if (i === state.part) b.setAttribute('aria-current', 'step');
      b.addEventListener('click', function () { renderStep(form, i); });
      ul.appendChild(el('li', null, [b]));
    }
    parts.forEach(function (p, i) { var s = partStat(form, p); item(p.title, s.total ? s.done + '/' + s.total : '', i); });
    item('Abschicken', '', parts.length);
    navPanel.appendChild(ul);
  }

  function renderStart(form) {
    var def = form.definition, c = counts(form), n = state.parts.length;
    if (entryCount() > 1) app.appendChild(backLink(function () { flush(false).then(showPortal); }));
    app.appendChild(title(greeting()));
    if (def.intro && def.intro.length) {
      var intro = el('div', { cls: 'k-intro' });
      def.intro.forEach(function (p) { intro.appendChild(el('p', { text: p })); });
      app.appendChild(intro);
    } else {
      // Standard-Hinweis nur ohne eigene Einleitung
      app.appendChild(el('p', { cls: 'k-lead', text: du()
        ? 'Deine Antworten werden beim Tippen automatisch gespeichert. Du kannst jederzeit aufhören und mit demselben Link später, auch an einem anderen Gerät, weitermachen.'
        : 'Ihre Antworten werden beim Tippen automatisch gespeichert. Sie können jederzeit aufhören und mit demselben Link später, auch an einem anderen Gerät, weitermachen.' }));
    }
    app.appendChild(el('p', { cls: 'k-note k-count-line', text: plural(c.total, 'Frage', 'Fragen') + ' in ' + plural(n, 'Teil', 'Teilen') }));
    var saved = recallPart(form);
    var resume = saved >= 0 || c.done > 0;
    var target = saved >= 0 ? saved : (c.done > 0 ? firstOpenPart(form) : 0);
    var go = el('button', { cls: 'k-btn k-btn-fill', text: resume ? 'Weiter ausfüllen' : 'Los geht\u2019s', attrs: { type: 'button' } });
    go.addEventListener('click', function () { renderStep(form, target); });
    app.appendChild(el('div', { cls: 'k-actions k-start-actions' }, [go]));
  }

  function pager(form, idx, nextText, onNext) {
    var prev = el('button', { cls: 'k-btn', text: 'Zurück', attrs: { type: 'button' } });
    prev.addEventListener('click', function () { renderStep(form, idx - 1); });
    var next = el('button', { cls: 'k-btn k-btn-fill', text: nextText, attrs: { type: 'button' } });
    next.addEventListener('click', onNext);
    return el('div', { cls: 'k-pager' }, [prev, next]);
  }

  function renderPart(form, idx) {
    var part = state.parts[idx];
    app.appendChild(title(part.title));
    app.appendChild(renderItems(form, false, part.items, true));
    var last = idx === state.parts.length - 1;
    app.appendChild(pager(form, idx, last ? 'Zum Abschicken' : 'Weiter', function () { renderStep(form, idx + 1); }));
  }

  function renderFinish(form) {
    var c = counts(form), parts = state.parts;
    app.appendChild(title('Fertig?'));
    app.appendChild(el('p', { cls: 'k-lead', text: c.done + ' von ' + c.total + ' Fragen beantwortet. ' + (du()
      ? 'Wenn du alles beantwortet hast, schick den Bogen ab. Danach kannst du ihn nur noch lesen. Wenn sich später etwas ändert, sag mir einfach Bescheid.'
      : 'Wenn Sie alles beantwortet haben, schicken Sie den Bogen ab. Danach können Sie ihn nur noch lesen. Wenn sich später etwas ändert, sagen Sie mir einfach Bescheid.') }));
    var ul = el('ul', { cls: 'k-rows' });
    parts.forEach(function (p, i) {
      var s = partStat(form, p), open = s.total - s.done;
      if (open > 0) ul.appendChild(listRow(p.title, open + ' offen', 'Öffnen', null, function () { renderStep(form, i); }));
    });
    if (ul.children.length) {
      app.appendChild(el('h2', { cls: 'k-group', text: 'Noch offen' }));
      app.appendChild(ul);
    }
    app.appendChild(pager(form, parts.length, 'Abschicken', function () { confirmSubmit(form); }));
  }

  // Abgeschickt: eine lange Leseseite
  function showReadOnly(form) {
    var def = form.definition;
    if (entryCount() > 1) app.appendChild(backLink(function () { flush(false).then(showPortal); }));
    app.appendChild(title(form.title));
    app.appendChild(el('div', { cls: 'k-done' }, [
      el('h2', { text: 'Abgeschickt' + (form.submittedAt && dmy(form.submittedAt) ? ' am ' + dmy(form.submittedAt) : '') }),
      def.closing ? el('p', { text: def.closing }) : null,
      el('p', { text: du()
        ? 'Der Bogen ist jetzt gesperrt. Wenn du noch etwas ändern möchtest, sag mir einfach kurz Bescheid, ich trage es nach.'
        : 'Der Bogen ist jetzt gesperrt. Wenn Sie noch etwas ändern möchten, sagen Sie mir einfach kurz Bescheid, ich trage es nach.' })
    ]));
    app.appendChild(renderItems(form, true));
    setFoot();
    focusTop();
  }

  function showSavedOrIdle() {
    if (openCount()) setStatus('saving', 'Wird gespeichert …');
    else if (save.lastOk) showSaved();
    else setStatus('idle', '');
  }

  /* ---------- Abschicken ---------- */
  function askDialog(o) {
    return new Promise(function (resolve) {
      $('dlg-title').textContent = o.title;
      $('dlg-text').textContent = o.text;
      $('dlg-error').hidden = true;
      var ok = $('dlg-ok'), cancel = $('dlg-cancel');
      ok.textContent = o.ok; cancel.textContent = o.cancel;
      ok.disabled = false; cancel.disabled = false;
      function done(v) { ok.onclick = cancel.onclick = null; dlg.removeEventListener('cancel', onCancel); if (dlg.open) dlg.close(); resolve(v); }
      function onCancel(e) { if (ok.disabled) { e.preventDefault(); return; } done(false); }
      dlg.addEventListener('cancel', onCancel);
      ok.onclick = function () { o.onOk(ok, cancel, done); };
      cancel.onclick = function () { done(false); };
      dlg.showModal();
      cancel.focus();
    });
  }

  function confirmSubmit(form) {
    var c = counts(form);
    var open = c.total - c.done;
    var text = (open > 0
      ? (du() ? 'Es sind noch ' + open + ' von ' + c.total + ' Fragen offen. Du kannst trotzdem abschicken. ' : 'Es sind noch ' + open + ' von ' + c.total + ' Fragen offen. Sie können trotzdem abschicken. ')
      : '') + (du() ? 'Danach ist der Bogen gesperrt. Änderungen kannst du mir dann einfach schreiben.' : 'Danach ist der Bogen gesperrt. Änderungen können Sie mir dann einfach schreiben.');
    askDialog({
      title: du() ? 'Jetzt abschicken?' : 'Jetzt abschicken?',
      text: text,
      ok: 'Abschicken',
      cancel: du() ? 'Zurück' : 'Zurück',
      onOk: function (ok, cancel, done) {
        ok.disabled = true; cancel.disabled = true;
        $('dlg-error').hidden = true;
        submitForm(form).then(function (res) {
          if (res === true) { done(true); return; }
          ok.disabled = false; cancel.disabled = false;
          if (res === 'reload') { done(false); return; }
          var er = $('dlg-error');
          er.textContent = res;
          er.hidden = false;
        });
      }
    });
  }

  function submitForm(form) {
    function pushAll(n) {
      return flush(false).then(function (ok) {
        if (ok) return true;
        if (Object.keys(form.pending).length === 0 && !save.inflight) return true;
        if (n > 3 || save.mode === 'off' || save.mode === 'err') return false;
        return new Promise(function (r) { setTimeout(r, 400); }).then(function () { return pushAll(n + 1); });
      });
    }
    return pushAll(0).then(function (ok) {
      if (state.cur !== form) return 'reload';
      if (!ok) return du() ? 'Deine letzten Eingaben konnten noch nicht gespeichert werden. Bitte Verbindung prüfen und noch einmal versuchen.' : 'Ihre letzten Eingaben konnten noch nicht gespeichert werden. Bitte Verbindung prüfen und noch einmal versuchen.';
      return request('POST', '/p/forms/' + encodeURIComponent(form.id) + '/submit').then(function (r) {
        if (r.ok) {
          form.status = 'abgeschickt';
          form.submittedAt = r.data && r.data.submittedAt || new Date().toISOString();
          form.pending = {};
          persistPending(form);
          forgetPart(form);
          clearTimeout(save.timer); clearTimeout(save.retry);
          showForm(form);
          return true;
        }
        if (r.status === 409) { reloadReadOnly(); return 'reload'; }
        if (r.status === 404 || r.status === 410 || r.status === 423) { showProblem(r.data && r.data.error); return 'reload'; }
        if (r.status === 429) return 'Gerade zu viele Anfragen. Bitte in ein paar Minuten noch einmal versuchen.';
        return 'Das Abschicken hat nicht geklappt. Bitte noch einmal versuchen.';
      }, function () { return 'Keine Verbindung. Bitte noch einmal versuchen, sobald das Netz wieder da ist.'; });
    });
  }

  function reloadReadOnly() {
    var id = state.cur && state.cur.id;
    clearTimeout(save.timer); clearTimeout(save.retry);
    request('GET', '/p').then(function (r) {
      if (!r.ok) { showProblem(r.data && r.data.error); return; }
      adopt(r.data);
      var f = state.forms.filter(function (x) { return x.id === id; })[0];
      if (f) { f.pending = {}; persistPending(f); showForm(f); } else showPortal();
    }, showNetworkError);
  }

  /* ---------- Entwürfe und Anmerkungen ---------- */
  var KINDS = [
    { id: 'gut', label: 'Gefällt mir', sym: '+' },
    { id: 'schlecht', label: 'Gefällt mir nicht', sym: '\u2212' },
    { id: 'frage', label: 'Frage', sym: '?' }
  ];
  function kindOf(id) { return KINDS.filter(function (k) { return k.id === id; })[0] || KINDS[0]; }
  function collapse(s, n) { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n) : s; }
  function round4(v) { return Math.round(Math.max(0, Math.min(1, v)) * 10000) / 10000; }
  function draftNotes(d) { return state.notes.filter(function (n) { return n.draftId === d.id; }); }
  function draftOk(d) {
    try { return new URL(d.url, location.href).origin === location.origin; } catch (e) { return false; }
  }
  function webUrl(d) {
    try { var u = new URL(d.url); return (u.protocol === 'https:' || u.protocol === 'http:') ? u.href : null; } catch (e) { return null; }
  }
  function netErr(r) {
    if (r.status === 429) return 'Gerade zu viele Anfragen. Bitte in ein paar Minuten noch einmal versuchen.';
    if (r.status === 400) return 'Das konnte nicht gespeichert werden. Bitte Text und Auswahl prüfen.';
    return 'Das Speichern hat nicht geklappt. Bitte noch einmal versuchen.';
  }
  // 404/410/423 beim Schreiben: Link-Problem anzeigen
  function fatal(r) {
    if (r.status === 410 || r.status === 423) { showProblem(r.data && r.data.error || (r.status === 410 ? 'abgelaufen' : 'gesperrt')); return true; }
    return false;
  }

  /* Tiefstes erreichbares Dokument am Punkt (x, y) im Rahmen */
  function resolveAt(ifr, x, y) {
    var doc = ifr.contentDocument, chain = [];
    if (!doc || !doc.documentElement) return null;
    chain.push(doc);
    for (var i = 0; i < 5; i++) {
      var e = doc.elementFromPoint(x, y);
      if (!e) return null;
      if (e.tagName === 'IFRAME') {
        var inner = null;
        try { inner = e.contentDocument; } catch (er) { inner = null; }
        if (inner && inner.documentElement) {
          var r = e.getBoundingClientRect();
          x -= r.left + e.clientLeft; y -= r.top + e.clientTop;
          doc = inner; chain.push(doc);
          continue;
        }
      }
      return { el: e, doc: doc, x: x, y: y, chain: chain };
    }
    return null;
  }
  /* Tiefstes Dokument ohne Punkt: großer, erreichbarer iframe */
  function deepest(ifr) {
    var doc = ifr.contentDocument, ox = 0, oy = 0, chain = [];
    if (!doc || !doc.documentElement) return null;
    chain.push(doc);
    for (var i = 0; i < 5; i++) {
      var fr = doc.querySelectorAll('iframe'), pick = null, win = doc.defaultView;
      for (var j = 0; j < fr.length; j++) {
        var r = fr[j].getBoundingClientRect(), inner = null;
        try { inner = fr[j].contentDocument; } catch (e) { inner = null; }
        if (inner && inner.documentElement && r.width * r.height >= 0.5 * win.innerWidth * win.innerHeight) { pick = { f: fr[j], r: r, d: inner }; break; }
      }
      if (!pick) break;
      ox += pick.r.left + pick.f.clientLeft; oy += pick.r.top + pick.f.clientTop;
      doc = pick.d; chain.push(doc);
    }
    return { doc: doc, ox: ox, oy: oy, chain: chain };
  }
  function cssPath(el, doc) {
    var parts = [], n = el;
    if (n === doc.documentElement) return undefined;
    while (n && n.nodeType === 1 && n !== doc.body && n !== doc.documentElement) {
      var tag = n.tagName.toLowerCase();
      if (!/^[a-z0-9-]+$/.test(tag)) return undefined;
      var idx = 1, s = n.previousElementSibling;
      while (s) { if (s.tagName === n.tagName) idx++; s = s.previousElementSibling; }
      parts.unshift(tag + ':nth-of-type(' + idx + ')');
      n = n.parentElement;
    }
    if (n !== doc.body) return undefined;
    var p = 'body' + (parts.length ? ' > ' + parts.join(' > ') : '');
    return p.length <= 400 ? p : undefined;
  }
  function pageOf(chain) {
    for (var i = chain.length - 1; i >= 0; i--) {
      try {
        var l = chain[i].defaultView.location;
        if (l.href.indexOf('about:') === 0) continue;
        if (l.pathname && l.pathname.charAt(0) === '/') return l.pathname.slice(0, 300);
      } catch (e) { /* weiter */ }
    }
    return undefined;
  }
  function makeAnchor(ifr, hit) {
    var el = hit.el, doc = hit.doc, win = doc.defaultView, a = {};
    var path = cssPath(el, doc); if (path) a.path = path;
    var r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) { a.fx = round4((hit.x - r.left) / r.width); a.fy = round4((hit.y - r.top) / r.height); }
    var de = doc.documentElement;
    a.x = round4((hit.x + (win.pageXOffset || 0)) / Math.max(de.scrollWidth, 1));
    a.y = round4((hit.y + (win.pageYOffset || 0)) / Math.max(de.scrollHeight, 1));
    a.w = Math.max(200, Math.min(4000, Math.round(ifr.clientWidth)));
    var sn = '';
    if (el.tagName === 'IMG' || el.tagName === 'INPUT') sn = collapse(el.getAttribute('alt') || el.getAttribute('aria-label') || '', 160);
    if (!sn) sn = collapse(el.innerText || el.textContent, 160);
    if (!sn) sn = collapse(el.getAttribute('alt') || el.getAttribute('aria-label') || el.getAttribute('title') || '', 160);
    if (sn) a.snippet = sn;
    var hs = doc.querySelectorAll('h1,h2,h3'), h = null;
    for (var i = 0; i < hs.length; i++) {
      if (hs[i] === el || hs[i].contains(el) || (hs[i].compareDocumentPosition(el) & 4)) h = hs[i]; else if (h) break;
    }
    var ht = h ? collapse(h.innerText || h.textContent, 160) : '';
    if (ht) a.heading = ht;
    var pg = pageOf(hit.chain); if (pg) a.page = pg;
    return a;
  }
  function whereText(a) {
    if (!a) return '';
    var t = [a.heading, a.snippet].filter(Boolean).map(function (s) { return collapse(s, 80); }).filter(function (s, i, l) { return l.indexOf(s) === i; });
    return t.join(', ');
  }

  function closeDlgNode(d) { try { if (d.open) d.close(); } catch (e) { /* egal */ } if (d.parentNode) d.parentNode.removeChild(d); }

  /* Blatt: neue oder bestehende Anmerkung */
  function noteSheet(opts) {
    // opts: draft, note?, anchor?, onDone(note)
    var edit = opts.note, where = whereText(edit ? edit.anchor : opts.anchor);
    var kind = edit ? edit.kind : '';
    var d = el('dialog', { cls: 'k-dlg k-sheet', attrs: { 'aria-labelledby': 'ns-title' } });
    var fs = el('fieldset', { cls: 'k-kinds' }, [el('legend', { cls: 'k-sheet-leg', text: 'Wie findest du das?'.replace('du', du() ? 'du' : 'Sie').replace('findest', du() ? 'findest' : 'finden') })]);
    var radios = {};
    KINDS.forEach(function (k) {
      var inp = el('input', { attrs: { type: 'radio', name: 'ns-kind', value: k.id } });
      if (k.id === kind) inp.checked = true;
      radios[k.id] = inp;
      fs.appendChild(el('label', { cls: 'k-kind' }, [inp, el('span', { cls: 'k-kind-sym', text: k.sym, attrs: { 'aria-hidden': 'true' } }), el('span', { text: k.label })]));
    });
    var ta = el('textarea', { cls: 'k-area k-sheet-ta', attrs: { id: 'ns-text', maxlength: 2000, rows: 4 } });
    ta.value = edit ? edit.text : '';
    var err = el('p', { cls: 'k-dlg-error', attrs: { role: 'alert' } }); err.hidden = true;
    var ok = el('button', { cls: 'k-btn k-btn-fill', text: 'Speichern', attrs: { type: 'button' } });
    var cancel = el('button', { cls: 'k-btn', text: 'Abbrechen', attrs: { type: 'button' } });
    d.appendChild(el('h2', { cls: 'k-dlg-title', text: edit ? 'Anmerkung ändern' : (where || !opts.general ? 'Anmerkung zur Stelle' : 'Allgemeine Anmerkung'), attrs: { id: 'ns-title' } }));
    if (where) d.appendChild(el('p', { cls: 'k-sheet-where', text: 'Bei: ' + where }));
    d.appendChild(fs);
    d.appendChild(el('label', { cls: 'k-q-label k-sheet-lab', text: du() ? 'Dein Kommentar' : 'Ihr Kommentar', attrs: { 'for': 'ns-text' } }));
    d.appendChild(ta);
    d.appendChild(err);
    d.appendChild(el('div', { cls: 'k-dlg-actions' }, [ok, cancel]));
    document.body.appendChild(d);
    var busy = false;
    function close() { if (busy) return; closeDlgNode(d); if (opts.onClose) opts.onClose(); }
    d.addEventListener('cancel', function (e) { e.preventDefault(); close(); });
    cancel.addEventListener('click', close);
    ok.addEventListener('click', function () {
      var k = ''; for (var id in radios) if (radios[id].checked) k = id;
      var text = ta.value.trim();
      err.hidden = false;
      if (!k) { err.textContent = 'Bitte eine Art wählen: Gefällt mir, Gefällt mir nicht oder Frage.'; return; }
      if (!text) { err.textContent = du() ? 'Bitte schreib kurz etwas dazu.' : 'Bitte schreiben Sie kurz etwas dazu.'; ta.focus(); return; }
      err.hidden = true; busy = true; ok.disabled = true; cancel.disabled = true;
      var req = edit
        ? request('PUT', '/p/notes/' + encodeURIComponent(edit.id), { kind: k, text: text })
        : request('POST', '/p/drafts/' + encodeURIComponent(opts.draft.id) + '/notes', opts.anchor ? { kind: k, text: text, anchor: opts.anchor } : { kind: k, text: text });
      req.then(function (r) {
        busy = false; ok.disabled = false; cancel.disabled = false;
        if (r.ok && r.data && r.data.note) { closeDlgNode(d); if (opts.onClose) opts.onClose(); opts.onDone(r.data.note); return; }
        if (fatal(r)) { closeDlgNode(d); return; }
        err.textContent = netErr(r) + ' Dein Text bleibt erhalten.'.replace('Dein', du() ? 'Dein' : 'Ihr'); err.hidden = false;
      }, function () {
        busy = false; ok.disabled = false; cancel.disabled = false;
        err.textContent = 'Keine Verbindung. ' + (du() ? 'Dein' : 'Ihr') + ' Text bleibt erhalten, bitte noch einmal versuchen.'; err.hidden = false;
      });
    });
    d.showModal();
    (kind ? ta : fs.querySelector('input')).focus();
  }

  function showDraft(d) {
    resetView();
    state.cur = null;
    document.body.classList.add('k-wide');
    if (entryCount() > 1) app.appendChild(backLink(showPortal));
    app.appendChild(title(d.title));
    if (d.note) app.appendChild(el('p', { cls: 'k-lead', text: d.note }));
    var canFrame = draftOk(d), url = webUrl(d);
    app.appendChild(el('p', { cls: 'k-note', text: canFrame
      ? (du() ? 'Tippe auf Anmerken und dann auf die Stelle, die du kommentieren möchtest.' : 'Tippen Sie auf Anmerken und dann auf die Stelle, die Sie kommentieren möchten.')
      : (du() ? 'Diesen Entwurf kannst du hier nicht direkt markieren. Öffne ihn in einem neuen Tab und schreib deine Gedanken danach als allgemeine Anmerkung.'
        : 'Diesen Entwurf können Sie hier nicht direkt markieren. Öffnen Sie ihn in einem neuen Tab und schreiben Sie Ihre Gedanken danach als allgemeine Anmerkung.') }));
    if (url) app.appendChild(el('a', { cls: 'k-textlink', text: 'In neuem Tab öffnen', attrs: { href: url, target: '_blank', rel: 'noopener noreferrer' } }));

    var toolbar = el('div', { cls: 'k-tools' });
    var toolRow = el('div', { cls: 'k-tools-row' });
    toolbar.appendChild(toolRow);
    var markBtn = null, ifr = null, overlay = null, layer = null, stage = null;
    var marking = false, markable = canFrame;
    if (canFrame) {
      markBtn = el('button', { cls: 'k-btn k-tool', text: 'Anmerken', attrs: { type: 'button', 'aria-pressed': 'false' } });
      toolRow.appendChild(markBtn);
    }
    var genBtn = el('button', { cls: 'k-btn k-tool', text: 'Kommentar', attrs: { type: 'button' } });
    toolRow.appendChild(genBtn);

    var favBox = null;
    if (state.drafts.length >= 2) {
      var favBtn = el('button', { cls: 'k-btn k-tool k-fav', attrs: { type: 'button', 'aria-pressed': 'false' } });
      var favMsg = el('p', { cls: 'k-note k-fav-msg', attrs: { role: 'status' } });
      var syncFav = function () {
        var isFav = state.favorite === d.id;
        favBtn.textContent = isFav ? '\u2605 Favorit' : 'Favorit';
        favBtn.setAttribute('aria-pressed', isFav ? 'true' : 'false');
        var cur = state.drafts.filter(function (x) { return x.id === state.favorite; })[0];
        favMsg.textContent = cur ? (isFav ? (du() ? 'Du hast diesen Entwurf als Favorit gewählt.' : 'Sie haben diesen Entwurf als Favorit gewählt.') : (du() ? 'Dein Favorit ist bisher: ' : 'Ihr Favorit ist bisher: ') + cur.title) : '';
      };
      favBtn.addEventListener('click', function () {
        var target = state.favorite === d.id ? null : d.id;
        favBtn.disabled = true;
        request('PUT', '/p/favorite', { draftId: target }).then(function (r) {
          favBtn.disabled = false;
          if (r.ok) { state.favorite = r.data && 'favorite' in r.data ? r.data.favorite : target; syncFav(); return; }
          if (fatal(r)) return;
          favMsg.textContent = netErr(r);
        }, function () { favBtn.disabled = false; favMsg.textContent = 'Keine Verbindung. Bitte noch einmal versuchen.'; });
      });
      toolRow.appendChild(favBtn);
      favBox = favMsg;
      syncFav();
    }
    var hintEl2 = el('p', { cls: 'k-mark-hint', attrs: { role: 'status' } });
    hintEl2.hidden = true;
    toolbar.appendChild(hintEl2);
    var box = el('div', { cls: 'k-draftbox' });
    box.appendChild(toolbar);
    app.appendChild(box);
    var warnEl = el('p', { cls: 'k-note k-warn', attrs: { role: 'status' } });
    warnEl.hidden = true;
    box.appendChild(warnEl);

    // Leistenhöhe für die Rahmenhöhe (CSS-Variable)
    function syncToolsH() { app.style.setProperty('--tools-h', toolbar.offsetHeight + 'px'); }
    window.addEventListener('resize', syncToolsH);
    view.cleanup.push(function () { window.removeEventListener('resize', syncToolsH); app.style.removeProperty('--tools-h'); });

    var poll = null;
    if (canFrame) {
      stage = el('div', { cls: 'k-stage' });
      ifr = el('iframe', { cls: 'k-frame', attrs: { src: d.url, title: 'Entwurf: ' + d.title, referrerpolicy: 'no-referrer' } });
      overlay = el('div', { cls: 'k-overlay' }); overlay.hidden = true;
      layer = el('div', { cls: 'k-marks' });
      stage.appendChild(ifr); stage.appendChild(overlay); stage.appendChild(layer);
      box.appendChild(stage);
    }
    if (favBox) app.appendChild(favBox);
    syncToolsH();

    var listWrap = el('section', { cls: 'k-notes' });
    app.appendChild(listWrap);

    /* Markierungen */
    var bound = null, pending = null;
    function reposition() {
      if (!layer) return;
      var info = null;
      try { info = deepest(ifr); } catch (e) { info = null; }
      Array.prototype.forEach.call(layer.children, function (m) {
        var n = state.notes.filter(function (x) { return x.id === m.getAttribute('data-id'); })[0];
        if (!n || !n.anchor || !info) { m.hidden = true; return; }
        var pos = null;
        try { pos = anchorPos(info, n.anchor); } catch (e) { pos = null; }
        if (!pos) { m.hidden = true; return; }
        m.hidden = false;
        m.style.left = pos.x + 'px'; m.style.top = pos.y + 'px';
      });
    }
    function anchorPos(info, a) {
      var doc = info.doc, win = doc.defaultView, x = null, y = null, el2 = null;
      if (a.path) { try { el2 = doc.querySelector(a.path); } catch (e) { el2 = null; } }
      if (el2) {
        var r = el2.getBoundingClientRect();
        if (r.width > 0 && r.height > 0 && typeof a.fx === 'number' && typeof a.fy === 'number') { x = r.left + a.fx * r.width; y = r.top + a.fy * r.height; }
        else if (r.width > 0 || r.height > 0) { x = r.left + r.width / 2; y = r.top + Math.min(r.height / 2, 20); }
      }
      if (x == null && typeof a.x === 'number' && typeof a.y === 'number') {
        var de = doc.documentElement;
        x = a.x * de.scrollWidth - (win.pageXOffset || 0); y = a.y * de.scrollHeight - (win.pageYOffset || 0);
      }
      if (x == null) return null;
      if (x < 0 || y < 0 || x > win.innerWidth || y > win.innerHeight) return null;
      x += info.ox; y += info.oy;
      if (x < 0 || y < 0 || x > stage.clientWidth || y > stage.clientHeight) return null;
      return { x: x, y: y };
    }
    function bind() {
      var info = null;
      try { info = deepest(ifr); } catch (e) { info = null; }
      if (!info) { if (markable && bound !== 'x') { /* noch nicht geladen */ } return; }
      if (bound === info.doc) return;
      bound = info.doc;
      var raf = 0;
      var fn = function () { if (!raf) raf = requestAnimationFrame(function () { raf = 0; reposition(); }); };
      try { info.doc.defaultView.addEventListener('scroll', fn, { passive: true }); info.doc.defaultView.addEventListener('resize', fn); } catch (e) { /* egal */ }
      reposition();
    }
    function drawMarks() {
      if (!layer) return;
      clear(layer);
      draftNotes(d).forEach(function (n, i) {
        if (!n.anchor) return;
        var k = kindOf(n.kind);
        var m = el('button', { cls: 'k-mark k-mark-' + k.id, text: String(i + 1), attrs: { type: 'button', 'data-id': n.id, 'aria-label': 'Anmerkung ' + (i + 1) + ': ' + k.label } });
        m.hidden = true;
        m.addEventListener('click', function () { var li = $('note-' + n.id); if (li) { li.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'center' }); var b = li.querySelector('button'); if (b) b.focus({ preventScroll: true }); } });
        layer.appendChild(m);
      });
      reposition();
    }
    function scrollToNote(n) {
      var info = null;
      try { info = deepest(ifr); } catch (e) { info = null; }
      if (!info || !n.anchor) return;
      var done = false;
      if (n.anchor.path) {
        try { var t = info.doc.querySelector(n.anchor.path); if (t) { t.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'center' }); done = true; } } catch (e) { /* egal */ }
      }
      if (!done && typeof n.anchor.y === 'number') {
        try { info.doc.defaultView.scrollTo(0, n.anchor.y * info.doc.documentElement.scrollHeight - info.doc.defaultView.innerHeight / 2); } catch (e2) { /* egal */ }
      }
      stage.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'nearest' });
      setTimeout(reposition, 400);
    }

    /* Liste */
    function drawList() {
      clear(listWrap);
      var notes = draftNotes(d);
      listWrap.appendChild(el('h2', { cls: 'k-notes-h', text: 'Anmerkungen (' + notes.length + ')' }));
      if (!notes.length) {
        listWrap.appendChild(el('p', { cls: 'k-note', text: du() ? 'Noch keine Anmerkungen. Alles, was du hier schreibst, sehe ich später gesammelt.' : 'Noch keine Anmerkungen. Alles, was Sie hier schreiben, sehe ich später gesammelt.' }));
        return;
      }
      var ul = el('ul', { cls: 'k-nlist' });
      notes.forEach(function (n, i) {
        var k = kindOf(n.kind), w = whereText(n.anchor);
        var numNode;
        if (n.anchor && canFrame) {
          numNode = el('button', { cls: 'k-num k-mark-' + k.id, text: String(i + 1), attrs: { type: 'button', 'aria-label': 'Zur Stelle von Anmerkung ' + (i + 1) + ' springen' } });
          numNode.addEventListener('click', function () { scrollToNote(n); });
        } else numNode = el('span', { cls: 'k-num k-num-static k-mark-' + k.id, text: String(i + 1) });
        var edit = el('button', { cls: 'k-link', text: 'Ändern', attrs: { type: 'button', 'aria-label': 'Anmerkung ' + (i + 1) + ' ändern' } });
        var del = el('button', { cls: 'k-link', text: 'Löschen', attrs: { type: 'button', 'aria-label': 'Anmerkung ' + (i + 1) + ' löschen' } });
        edit.addEventListener('click', function () {
          noteSheet({ draft: d, note: n, onDone: function (nn) { replaceNote(nn); refresh(); } });
        });
        del.addEventListener('click', function () {
          askDialog({
            title: 'Anmerkung löschen?', text: du() ? 'Diese Anmerkung wird gelöscht. Das kannst du nicht rückgängig machen.' : 'Diese Anmerkung wird gelöscht. Das können Sie nicht rückgängig machen.',
            ok: 'Löschen', cancel: 'Behalten',
            onOk: function (okb, cb, done) {
              okb.disabled = true; cb.disabled = true; $('dlg-error').hidden = true;
              request('POST', '/p/notes/' + encodeURIComponent(n.id) + '/delete').then(function (r) {
                okb.disabled = false; cb.disabled = false;
                if (r.ok || r.status === 404) { state.notes = state.notes.filter(function (x) { return x.id !== n.id; }); done(true); refresh(); return; }
                if (fatal(r)) { done(false); return; }
                var er = $('dlg-error'); er.textContent = netErr(r); er.hidden = false;
              }, function () { okb.disabled = false; cb.disabled = false; var er = $('dlg-error'); er.textContent = 'Keine Verbindung. Bitte noch einmal versuchen.'; er.hidden = false; });
            }
          });
        });
        ul.appendChild(el('li', { cls: 'k-nitem', attrs: { id: 'note-' + n.id } }, [
          numNode,
          el('div', { cls: 'k-nbody' }, [
            el('p', { cls: 'k-nkind' }, [el('span', { text: k.sym + ' ', attrs: { 'aria-hidden': 'true' } }), el('span', { text: k.label }), n.done ? el('span', { cls: 'k-ndone', text: ' Erledigt' }) : null]),
            el('p', { cls: 'k-ntext', text: n.text }),
            w ? el('p', { cls: 'k-nwhere', text: 'Bei: ' + w }) : null,
            el('div', { cls: 'k-nact' }, [edit, del])
          ])
        ]));
      });
      listWrap.appendChild(ul);
    }
    function replaceNote(nn) {
      var found = false;
      state.notes = state.notes.map(function (x) { if (x.id === nn.id) { found = true; return nn; } return x; });
      if (!found) state.notes.push(nn);
    }
    function refresh() { drawList(); drawMarks(); }

    /* Anmerken-Modus */
    function setMarking(on) {
      marking = on && markable;
      if (!markBtn) return;
      markBtn.setAttribute('aria-pressed', marking ? 'true' : 'false');
      markBtn.classList.toggle('is-on', marking);
      overlay.hidden = !marking;
      hintEl2.hidden = !marking;
      if (marking) {
        warnEl.hidden = true;
        hintEl2.textContent = 'Jetzt auf die Stelle tippen.';
        syncToolsH();
        // Leiste klebt oben, Rahmen darunter voll im Bild
        try { window.scrollTo({ top: Math.max(0, stage.getBoundingClientRect().top + (window.pageYOffset || 0) - toolbar.offsetHeight), behavior: reduceMotion() ? 'auto' : 'smooth' }); } catch (e) { /* egal */ }
      } else syncToolsH();
    }
    function unmarkable() {
      markable = false; setMarking(false);
      if (markBtn) { markBtn.disabled = true; }
      warnEl.hidden = false;
      warnEl.textContent = du() ? 'In diesem Entwurf kann ich keine Stelle markieren. Du kannst ihn in einem neuen Tab öffnen und eine allgemeine Anmerkung schreiben.' : 'In diesem Entwurf kann keine Stelle markiert werden. Sie können ihn in einem neuen Tab öffnen und eine allgemeine Anmerkung schreiben.';
    }
    if (markBtn) {
      markBtn.addEventListener('click', function () { setMarking(!marking); });
      overlay.addEventListener('click', function (e) {
        var r = overlay.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, hit = null;
        try { hit = resolveAt(ifr, x, y); } catch (er) { hit = null; }
        if (!hit) { unmarkable(); return; }
        var anchor;
        try { anchor = makeAnchor(ifr, hit); } catch (er2) { unmarkable(); return; }
        if (pending && pending.parentNode) pending.parentNode.removeChild(pending);
        pending = el('span', { cls: 'k-mark k-mark-pending', attrs: { 'aria-hidden': 'true' } });
        pending.style.left = x + 'px'; pending.style.top = y + 'px';
        layer.appendChild(pending);
        setMarking(false);
        noteSheet({ draft: d, anchor: anchor, onDone: function (nn) { replaceNote(nn); refresh(); },
          onClose: function () { if (pending && pending.parentNode) pending.parentNode.removeChild(pending); pending = null; if (markBtn) markBtn.focus(); } });
      });
      ifr.addEventListener('load', function () { bound = null; bind(); setTimeout(function () { bound = null; bind(); }, 800); });
      poll = setInterval(function () { bind(); reposition(); }, 1000);
      view.cleanup.push(function () { clearInterval(poll); });
    }
    genBtn.addEventListener('click', function () {
      noteSheet({ draft: d, general: true, onDone: function (nn) { replaceNote(nn); refresh(); }, onClose: function () { genBtn.focus(); } });
    });

    /* Fertig */
    var notify = el('button', { cls: 'k-btn k-btn-fill', text: 'Fertig, Veit Bescheid geben', attrs: { type: 'button' } });
    var notifyMsg = el('p', { cls: 'k-note', attrs: { role: 'status' } });
    notify.addEventListener('click', function () {
      notify.disabled = true; notifyMsg.textContent = '';
      request('POST', '/p/drafts/notify').then(function (r) {
        notify.disabled = false;
        if (r.ok) { notifyMsg.textContent = du() ? 'Danke! Ich schaue mir deine Anmerkungen an und melde mich. Du kannst jederzeit weitere ergänzen.' : 'Danke! Ich schaue mir Ihre Anmerkungen an und melde mich. Sie können jederzeit weitere ergänzen.'; return; }
        if (fatal(r)) return;
        notifyMsg.textContent = netErr(r);
      }, function () { notify.disabled = false; notifyMsg.textContent = 'Keine Verbindung. Bitte noch einmal versuchen.'; });
    });
    app.appendChild(el('section', { cls: 'k-submit' }, [
      el('h2', { text: 'Fertig?' }),
      el('p', { text: du() ? 'Wenn du alles angemerkt hast, gib mir kurz Bescheid. Du kannst danach trotzdem weitere Anmerkungen schreiben.' : 'Wenn Sie alles angemerkt haben, geben Sie mir kurz Bescheid. Sie können danach trotzdem weitere Anmerkungen schreiben.' }),
      notify, notifyMsg
    ]));

    refresh();
    setFoot();
    focusTop();
    if (canFrame) setTimeout(bind, 300);
  }

  function entryCount() { return state.forms.length + state.drafts.length; }

  /* ---------- Laden ---------- */
  function adopt(data) {
    state.portal = data.portal || {};
    state.tone = state.portal.tone === 'du' ? 'du' : 'Sie';
    state.drafts = Array.isArray(data.drafts) ? data.drafts : [];
    state.notes = Array.isArray(data.notes) ? data.notes : [];
    state.favorite = state.portal.favorite || null;
    var store = readStore();
    state.forms = (data.forms || []).map(function (f) {
      f.answers = f.answers && typeof f.answers === 'object' ? f.answers : {};
      f.pending = {};
      if (f.status === 'offen') {
        var ids = {};
        f.definition.items.forEach(function (it) { if (isAnswerable(it)) ids[it.id] = true; });
        var loc = store[f.id] || {};
        for (var k in loc) {
          var p = loc[k];
          if (!ids[k] || !p || typeof p.t !== 'number') continue;
          var s = f.answers[k];
          if (!s || s.t < p.t) { f.answers[k] = p; f.pending[k] = p; }
        }
        persistPending(f);
      } else {
        delete store[f.id];
      }
      return f;
    });
    writeStore(store);
  }

  function start() {
    if (!TOKEN) { showProblem('unbekannt'); return; }
    storeKey = 'hwa-kunde-' + hashToken(TOKEN);
    request('GET', '/p').then(function (r) {
      if (!r.ok) {
        var c = r.data && r.data.error;
        if (r.status === 429) c = 'zu_viele';
        else if (r.status === 404) c = 'unbekannt';
        else if (r.status === 410) c = 'abgelaufen';
        else if (r.status === 423) c = 'gesperrt';
        else if (r.status >= 500 || !c) { showNetworkError(); return; }
        showProblem(c);
        return;
      }
      adopt(r.data);
      showPortal();
      if (state.cur && openCount()) flush(false);
    }, showNetworkError);
  }

  /* ---------- Verbindung und Verlassen ---------- */
  window.addEventListener('online', function () {
    save.fails = 0;
    clearTimeout(save.retry);
    if (state.cur && openCount()) flush(false);
    else if (save.mode === 'off') showSaved();
  });
  window.addEventListener('offline', function () {
    if (state.cur && state.cur.status === 'offen') setStatus('off', 'Offline – wird nachgeschickt');
  });
  function leaving() { if (state.cur && openCount() && !save.inflight) flush(true); }
  window.addEventListener('pagehide', leaving);
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') {
      leaving();
      if (state.cur && openCount()) { clearTimeout(save.retry); save.retry = setTimeout(function () { flush(false); }, 3000); }
    } else if (state.cur && openCount()) flush(false);
  });
  window.addEventListener('hashchange', function () { location.reload(); });

  start();
})();
