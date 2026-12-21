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
    tone: 'Sie'
  };
  var save = { timer: null, inflight: false, again: false, fails: 0, retry: null, lastOk: null, mode: 'idle' };
  var storeKey = null;
  var mem = {};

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
    countEl.textContent = c.done + ' von ' + c.total + ' beantwortet';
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
  function renderItems(form, ro) {
    var wrap = el('div', { cls: 'k-form' });
    var sections = [];
    form.definition.items.forEach(function (it) {
      var node = null;
      if (it.type === 'section') {
        node = el('h2', { cls: 'k-sec', text: it.title, attrs: { id: 's-' + it.id, tabindex: '-1' } });
        sections.push({ id: it.id, title: it.title });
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
    return { node: wrap, sections: sections };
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

  function setNav(sections) {
    clear(navPanel);
    if (sections.length < 2) { navBtn.hidden = true; navPanel.hidden = true; return; }
    var ul = el('ul');
    sections.forEach(function (s) {
      var a = el('a', { text: s.title, attrs: { href: '#s-' + s.id } });
      a.addEventListener('click', function (e) {
        e.preventDefault();
        toggleNav(false);
        var h = $('s-' + s.id);
        if (h) { h.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'start' }); h.focus({ preventScroll: true }); }
      });
      ul.appendChild(el('li', null, [a]));
    });
    navPanel.appendChild(ul);
    navBtn.hidden = false;
  }
  function toggleNav(open) {
    if (open === undefined) open = navPanel.hidden;
    navPanel.hidden = !open;
    navBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
  }
  navBtn.addEventListener('click', function () { toggleNav(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !navPanel.hidden) { toggleNav(false); navBtn.focus(); } });
  document.addEventListener('click', function (e) { if (!navPanel.hidden && !bar.contains(e.target)) toggleNav(false); });

  /* ---------- Ansichten ---------- */
  function resetView() {
    clearTimeout(save.timer);
    state.fields = {};
    clear(app);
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

  function showPortal() {
    var forms = state.forms;
    if (forms.length === 1) return showForm(forms[0]);
    resetView();
    state.cur = null;
    app.appendChild(title(greeting()));
    app.appendChild(el('p', { cls: 'k-lead', text: forms.length
      ? (du() ? 'Hier findest du deine Fragebögen. Such dir einen aus, alles wird beim Ausfüllen automatisch gespeichert.' : 'Hier finden Sie Ihre Fragebögen. Wählen Sie einen aus, alles wird beim Ausfüllen automatisch gespeichert.')
      : (du() ? 'Im Moment ist noch nichts für dich vorbereitet.' : 'Im Moment ist noch nichts für Sie vorbereitet.') }));
    var ul = el('ul', { cls: 'k-list' });
    forms.forEach(function (f) {
      var c = counts(f);
      var meta = f.status === 'abgeschickt' ? 'Abgeschickt' + (f.submittedAt ? ' am ' + dmy(f.submittedAt) : '') : (c.done + ' von ' + c.total + ' beantwortet');
      var b = el('button', { cls: 'k-card', attrs: { type: 'button' } }, [el('span', { cls: 'k-card-title', text: f.title }), el('span', { cls: 'k-card-meta', text: meta })]);
      b.addEventListener('click', function () { showForm(f); });
      ul.appendChild(el('li', null, [b]));
    });
    app.appendChild(ul);
    setFoot();
    focusTop();
  }

  function setFoot() {
    var e = state.portal && state.portal.expiresAt ? dmy(state.portal.expiresAt) : '';
    footNote.textContent = e ? (du() ? 'Dein Link gilt bis ' : 'Ihr Link gilt bis ') + e + '.' : '';
  }

  function showForm(form) {
    resetView();
    state.cur = form;
    var ro = form.status === 'abgeschickt';
    var def = form.definition;

    if (state.forms.length > 1) {
      var back = el('button', { cls: 'k-link k-back', text: du() ? 'Alle Fragebögen' : 'Alle Fragebögen', attrs: { type: 'button' } });
      back.addEventListener('click', function () { flush(false).then(showPortal); });
      app.appendChild(back);
    }
    app.appendChild(title(ro ? form.title : greeting()));
    if (ro) {
      var box = el('div', { cls: 'k-done' }, [
        el('h2', { text: du() ? 'Danke, abgeschickt' : 'Vielen Dank, abgeschickt' }),
        def.closing ? el('p', { text: def.closing }) : null,
        el('p', { text: du()
          ? 'Der Bogen ist jetzt gesperrt. Wenn du noch etwas ändern möchtest, sag mir einfach kurz Bescheid, ich trage es nach.'
          : 'Der Bogen ist jetzt gesperrt. Wenn Sie noch etwas ändern möchten, sagen Sie mir einfach kurz Bescheid, ich trage es nach.' })
      ]);
      app.appendChild(box);
    } else if (def.intro && def.intro.length) {
      var intro = el('div', { cls: 'k-intro' });
      def.intro.forEach(function (p) { intro.appendChild(el('p', { text: p })); });
      app.appendChild(intro);
    }
    // Hinweis nur, wenn der Bogen keine eigene Einleitung mitbringt (die Standard-Einleitung erklärt das Speichern schon)
    if (!ro && !(def.intro && def.intro.length)) app.appendChild(el('p', { cls: 'k-note', text: du()
      ? 'Deine Antworten werden beim Tippen automatisch gespeichert. Du kannst jederzeit aufhören und mit demselben Link später, auch an einem anderen Gerät, weitermachen.'
      : 'Ihre Antworten werden beim Tippen automatisch gespeichert. Sie können jederzeit aufhören und mit demselben Link später, auch an einem anderen Gerät, weitermachen.' }));

    var built = renderItems(form, ro);
    app.appendChild(built.node);

    if (!ro) {
      var btn = el('button', { cls: 'k-btn k-btn-fill', text: 'Bogen abschicken', attrs: { type: 'button' } });
      btn.addEventListener('click', function () { confirmSubmit(form); });
      app.appendChild(el('section', { cls: 'k-submit' }, [
        el('h2', { text: du() ? 'Fertig?' : 'Fertig?' }),
        el('p', { text: du()
          ? 'Wenn du alles beantwortet hast, schick den Bogen ab. Danach kannst du ihn nur noch lesen. Wenn sich später etwas ändert, sag mir einfach Bescheid.'
          : 'Wenn Sie alles beantwortet haben, schicken Sie den Bogen ab. Danach können Sie ihn nur noch lesen. Wenn sich später etwas ändert, sagen Sie mir einfach Bescheid.' }),
        btn
      ]));
      bar.hidden = false;
      setNav(built.sections);
      updateProgress();
      showSavedOrIdle();
    }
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

  /* ---------- Laden ---------- */
  function adopt(data) {
    state.portal = data.portal || {};
    state.tone = state.portal.tone === 'du' ? 'du' : 'Sie';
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
