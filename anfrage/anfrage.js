(function () {
  'use strict';

  const ENDPOINT = 'https://formspree.io/f/xyegbjaa';
  const KEY = 'hwa-fragebogen';
  const TTL = 30 * 24 * 60 * 60 * 1000;
  const CHECK = 'Kostenloser Website-Check meiner Seite';
  const PROG = 'Ein Programm, das Arbeit abnimmt';
  const MAIN_FLOW = ['q1', 'q2', 'q3', 'q4', 'q5', 'q6', 'q7', 'q8', 'q9', 'q10'];

  const fb = document.getElementById('fb');
  if (!fb) return;
  fb.hidden = false;

  const $ = (id) => document.getElementById(id);
  const steps = Array.from(fb.querySelectorAll('.step'));
  const fields = Array.from(fb.querySelectorAll('.step-q input, .step-q textarea'));
  const mainEl = $('main').closest('main') || $('main');
  const errBox = $('fehler');

  // Erlaubte Werte und Längen aus den Optionen im Dokument
  const allowed = {};
  const limits = {};
  fields.forEach((el) => {
    if (el.type === 'radio' || el.type === 'checkbox') {
      (allowed[el.name] = allowed[el.name] || new Set()).add(el.value);
    } else if (el.type !== 'color') {
      limits[el.name] = el.maxLength > 0 ? el.maxLength : 200;
    }
  });
  const URL_FIELDS = ['check_adresse', 'vorbild_1', 'vorbild_2', 'vorbild_3', 'bestehende_website'];

  let state = {};
  let cur = 'start';
  let editing = false;
  let editPath = '';
  let richtOrder = [];

  /* ---------- Speicher ---------- */
  function store(fn) { try { return fn(window.localStorage); } catch (e) { return null; } }
  function loadSaved() {
    const raw = store((ls) => ls.getItem(KEY));
    if (!raw) return null;
    try {
      const d = JSON.parse(raw);
      if (!d || typeof d.t !== 'number' || Date.now() - d.t > TTL) { store((ls) => ls.removeItem(KEY)); return null; }
      return d;
    } catch (e) { store((ls) => ls.removeItem(KEY)); return null; }
  }
  function save() {
    if (!Object.keys(state).length) return;
    store((ls) => ls.setItem(KEY, JSON.stringify({ t: Date.now(), step: cur, s: state })));
  }

  /* ---------- Antworten lesen und prüfen ---------- */
  function collect() {
    const s = {};
    fields.forEach((el) => {
      if (!el.name) return;
      if (el.type === 'radio') { if (el.checked) s[el.name] = el.value; }
      else if (el.type === 'checkbox') { if (el.checked) (s[el.name] = s[el.name] || []).push(el.value); }
      else if (el.type === 'color') { s[el.name] = /^#[0-9a-f]{6}$/i.test(el.value) ? el.value.toLowerCase() : ''; }
      else s[el.name] = el.value.trim();
    });
    return clean(s);
  }

  function clean(s) {
    const o = {};
    Object.keys(allowed).forEach((n) => {
      const v = s[n];
      if (Array.isArray(v)) {
        const list = v.filter((x, i) => typeof x === 'string' && allowed[n].has(x) && v.indexOf(x) === i);
        if (n === 'richtung') list.splice(2);
        if (list.length) o[n] = list;
      } else if (typeof v === 'string' && allowed[n].has(v)) o[n] = v;
    });
    Object.keys(limits).forEach((n) => {
      const v = s[n];
      if (typeof v === 'string' && v.trim()) o[n] = v.trim().slice(0, limits[n]);
    });
    if (typeof s.farbe_wert === 'string' && /^#[0-9a-f]{6}$/i.test(s.farbe_wert) && o.farben === 'Eine kräftige Farbe') o.farbe_wert = s.farbe_wert.toLowerCase();
    if (o.farben !== 'Wir haben feste Firmenfarben') delete o.firmenfarben;
    if (!(o.vorhanden || []).includes('Bestehende Website')) delete o.bestehende_website;
    URL_FIELDS.forEach((n) => { if (o[n] && !normUrl(o[n])) delete o[n]; });
    return o;
  }

  function normUrl(v) {
    let t = String(v || '').trim();
    if (!t || t.length > 300 || /\s/.test(t)) return null;
    if (!/^https?:\/\//i.test(t)) {
      if (/^[a-z][a-z0-9+.-]*:(?!\d)/i.test(t)) return null;
      t = 'https://' + t.replace(/^\/+/, '');
    }
    try {
      const u = new URL(t);
      if ((u.protocol !== 'http:' && u.protocol !== 'https:') || !u.hostname.includes('.')) return null;
      return t.slice(0, 300);
    } catch (e) { return null; }
  }

  function setFields(s) {
    fields.forEach((el) => {
      if (el.type === 'radio') el.checked = s[el.name] === el.value;
      else if (el.type === 'checkbox') el.checked = Array.isArray(s[el.name]) && s[el.name].includes(el.value);
      else if (el.type === 'color') el.value = s.farbe_wert || '#2f5bd8';
      else el.value = typeof s[el.name] === 'string' ? s[el.name].slice(0, limits[el.name] || 200) : '';
    });
    richtOrder = (s.richtung || []).slice();
    updateConditionals();
  }

  /* ---------- Ablauf ---------- */
  function pathOf(s) {
    if (s.anliegen === CHECK) return ['q1', 'check'];
    if (s.anliegen === PROG) return ['q1', 'prog'];
    return MAIN_FLOW;
  }
  const pathKind = (s) => (s.anliegen === CHECK ? 'c' : s.anliegen === PROG ? 'p' : 'm');

  function showError(msg, el) {
    errBox.textContent = msg;
    errBox.hidden = false;
    if (el) { el.setAttribute('aria-invalid', 'true'); el.focus(); }
  }
  function clearError() {
    errBox.hidden = true;
    errBox.textContent = '';
    fb.querySelectorAll('[aria-invalid]').forEach((e) => e.removeAttribute('aria-invalid'));
  }

  let initial = true;
  function go(id) {
    cur = id;
    const path = pathOf(state);
    let active = null;
    steps.forEach((el) => { const on = el.dataset.step === id; el.hidden = !on; if (on) active = el; });
    active.classList.remove('enter');
    void active.offsetWidth;
    active.classList.add('enter');
    clearError();

    const isStart = id === 'start';
    const isSum = id === 'summary';
    $('progress').hidden = isStart;
    $('nav').hidden = isStart;
    $('weiter').hidden = isSum;
    $('nav').classList.toggle('is-sum', isSum);
    mainEl.classList.toggle('is-wide', isSum);
    if (!isStart) {
      const i = path.indexOf(id);
      $('zaehler').textContent = isSum ? 'Zusammenfassung' : 'Schritt ' + (i + 1) + ' von ' + path.length;
      $('bar').style.width = (isSum ? 100 : ((i + 1) / path.length) * 100) + '%';
    }
    if (isSum) renderSummary();
    if (isStart) renderStart();
    window.scrollTo(0, 0);
    const h = active.querySelector('h1, h2');
    if (h && !initial) h.focus({ preventScroll: true });
    if (!isStart) save();
  }

  function validate(id, s) {
    if (id === 'q1' && !s.anliegen) return { msg: 'Bitte wählen Sie eine Antwort.', el: fb.querySelector('input[name="anliegen"]') };
    if (id === 'check') {
      const el = $('check_adresse');
      if (!el.value.trim()) return { msg: 'Bitte geben Sie die Adresse Ihrer Website ein.', el };
    }
    const names = { check: ['check_adresse'], q8: ['vorbild_1', 'vorbild_2', 'vorbild_3'], q9: ['bestehende_website'] }[id] || [];
    for (const n of names) {
      const el = $(n);
      const v = el.value.trim();
      if (!v) continue;
      if (n === 'bestehende_website' && !(collectRaw('vorhanden') || []).includes('Bestehende Website')) continue;
      const u = normUrl(v);
      if (!u) return { msg: 'Diese Adresse kann ich nicht verwenden. Bitte geben Sie eine Adresse wie www.beispiel.de ein.', el };
      el.value = u;
    }
    return null;
  }
  function collectRaw(name) {
    return fields.filter((e) => e.name === name && e.checked).map((e) => e.value);
  }

  function next() {
    const err = validate(cur, collect());
    if (err) { showError(err.msg, err.el); return; }
    const before = pathKind(state);
    state = collect();
    const path = pathOf(state);
    if (editing && !(cur === 'q1' && pathKind(state) !== before)) { editing = false; go('summary'); return; }
    editing = false;
    const i = path.indexOf(cur);
    go(i < 0 || i === path.length - 1 ? 'summary' : path[i + 1]);
  }

  function back() {
    state = collect();
    if (editing) { editing = false; go('summary'); return; }
    const path = pathOf(state);
    if (cur === 'summary') { go(path[path.length - 1]); return; }
    const i = path.indexOf(cur);
    go(i <= 0 ? 'start' : path[i - 1]);
  }

  /* ---------- Bedingte Felder ---------- */
  function updateConditionals() {
    const f = (fields.find((e) => e.name === 'farben' && e.checked) || {}).value;
    $('cond-farbe').hidden = f !== 'Eine kräftige Farbe';
    $('cond-firmen').hidden = f !== 'Wir haben feste Firmenfarben';
    $('cond-vorh').hidden = !collectRaw('vorhanden').includes('Bestehende Website');
    const c = $('farbe_wert').value;
    $('sw-kraeftig').style.background = c;
    $('farbe-hex').textContent = c;
  }

  /* ---------- Start ---------- */
  function renderStart() {
    const d = loadSaved();
    const has = !!(d && d.step && d.step !== 'start' && steps.some((e) => e.dataset.step === d.step));
    $('weiter-alt').hidden = !has;
    $('start-reset').hidden = !d;
  }

  /* ---------- Zusammenfassung ---------- */
  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }
  const list = (v) => (Array.isArray(v) ? v.join(', ') : v || '');

  function groupsFor(s) {
    const g = [{ t: 'Anliegen', step: 'q1', rows: [['Worum es geht', s.anliegen]] }];
    if (s.anliegen === CHECK) {
      g.push({ t: 'Ihre Website', step: 'check', rows: [['Adresse', s.check_adresse], ['Was Sie stört', s.check_problem]] });
    } else if (s.anliegen === PROG) {
      g.push({ t: 'Ihre Arbeit', step: 'prog', rows: [['Was sich wiederholt', s.programm_arbeit]] });
    } else {
      const farbe = s.farben ? s.farben + (s.farbe_wert ? ' (' + s.farbe_wert + ')' : '') + (s.firmenfarben ? ': ' + s.firmenfarben : '') : '';
      g.push(
        { t: 'Ihr Betrieb', step: 'q2', rows: [['Branche', s.branche], ['Name', s.betrieb], ['Ort', s.ort]] },
        { t: 'Besucher', step: 'q3', rows: [['Sie sollen', list(s.besucher)]] },
        { t: 'Inhalte', step: 'q4', rows: [['Auf der Seite', list(s.inhalte)]] },
        { t: 'Richtung', step: 'q5', rows: [['Passt zu Ihnen', list(s.richtung)]] },
        { t: 'Schrift', step: 'q6', rows: [['Wirkung', s.schrift]] },
        { t: 'Farben', step: 'q7', rows: [['Palette', farbe]] },
        { t: 'Gefällt Ihnen', step: 'q8', rows: [['Seite 1', s.vorbild_1], ['Seite 2', s.vorbild_2], ['Seite 3', s.vorbild_3], ['Das gefällt Ihnen', s.vorbild_gefaellt]] },
        { t: 'Schon vorhanden', step: 'q9', rows: [['Material', list(s.vorhanden)], ['Website', s.bestehende_website]] },
        { t: 'Zeitpunkt', step: 'q10', rows: [['Start', s.zeitpunkt]] }
      );
    }
    return g;
  }

  const RICHTUNG = {
    'Klassisch und seriös': { font: "'A Bodoni', Georgia, serif", w: 500, bg: '#ffffff', fg: '#111111', ac: '#111111' },
    'Modern und schlicht': { font: "'Instrument Sans', sans-serif", w: 600, bg: '#ffffff', fg: '#111111', ac: '#111111' },
    'Warm und persönlich': { font: "'A Noto Serif', Georgia, serif", w: 300, bg: '#f3eee7', fg: '#1b1714', ac: '#8a5a3c' },
    'Technisch und klar': { font: "'A Geist', sans-serif", w: 500, bg: '#23262b', fg: '#e8eaed', ac: '#4c8dff' },
    'Traditionell und bodenständig': { font: "'A Caslon', Georgia, serif", w: 400, bg: '#e8dcc4', fg: '#4a2f1d', ac: '#4a2f1d' },
    'Kreativ und mutig': { font: "'A Jost', sans-serif", w: 500, bg: '#ffd21f', fg: '#111111', ac: '#111111' }
  };
  const SCHRIFT = {
    'Fein und elegant': { font: "'A Noto Serif', Georgia, serif", w: 300 },
    'Klassisch mit Serifen': { font: "'A Caslon', Georgia, serif", w: 400 },
    'Klar und modern': { font: "'Instrument Sans', sans-serif", w: 500 },
    'Kräftig und markant': { font: "'A Jost', sans-serif", w: 500 }
  };
  const FARBE = {
    'Schwarz, Weiß und Grau': { bg: '#ffffff', fg: '#111111', ac: '#6b6b6b' },
    'Erdtöne': { bg: '#f1eadb', fg: '#3e2f22', ac: '#a47c52' }
  };
  function lum(hex) {
    const c = [1, 3, 5].map((i) => { const v = parseInt(hex.substr(i, 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }

  function renderProbe(s) {
    const wrap = $('probe-wrap');
    const main = pathOf(s) === MAIN_FLOW;
    if (!main || !(s.richtung || s.schrift || s.farben)) { wrap.hidden = true; return; }
    const r = RICHTUNG[(s.richtung || [])[0]] || RICHTUNG['Modern und schlicht'];
    const sch = SCHRIFT[s.schrift];
    let bg = r.bg, fg = r.fg, ac = r.ac;
    const f = FARBE[s.farben];
    if (f) { bg = f.bg; fg = f.fg; ac = f.ac; }
    if (s.farben === 'Eine kräftige Farbe' && s.farbe_wert) { bg = '#ffffff'; fg = '#111111'; ac = s.farbe_wert; }
    const probe = $('probe');
    probe.replaceChildren();
    probe.style.background = bg;
    probe.style.color = fg;
    probe.style.fontFamily = sch ? sch.font : r.font;
    probe.style.fontWeight = String(sch ? sch.w : r.w);
    probe.appendChild(el('div', 'probe-name', s.betrieb || 'Ihr Betrieb'));
    probe.appendChild(el('div', 'probe-sub', s.ort || s.branche || 'Willkommen'));
    const btn = el('span', 'probe-btn', 'Anfragen');
    btn.style.background = ac;
    btn.style.color = lum(ac) > 0.4 ? '#111111' : '#ffffff';
    probe.appendChild(btn);
    wrap.hidden = false;
  }

  function renderSummary() {
    const s = state;
    renderProbe(s);
    const box = $('sum-groups');
    box.replaceChildren();
    groupsFor(s).forEach((g) => {
      const sec = el('section', 'sum-group');
      sec.appendChild(el('h3', '', g.t));
      const b = el('button', 'a-link sum-edit', 'Ändern');
      b.type = 'button';
      b.setAttribute('aria-label', g.t + ' ändern');
      b.addEventListener('click', () => { editing = true; go(g.step); });
      sec.appendChild(b);
      const dl = el('dl');
      g.rows.forEach((r) => {
        if (g.rows.length > 1 && !r[1]) return;
        dl.appendChild(el('dt', '', r[0]));
        dl.appendChild(el('dd', r[1] ? '' : 'is-empty', r[1] || 'Keine Angabe'));
      });
      sec.appendChild(dl);
      box.appendChild(sec);
    });
    $('sum-lead').textContent = pathOf(s) === MAIN_FLOW ? 'Das haben Sie angegeben. Prüfen Sie alles in Ruhe, danach entscheiden Sie.' : 'Das haben Sie angegeben. Prüfen Sie es kurz, danach entscheiden Sie.';
    $('h-summary').textContent = pathOf(s) === MAIN_FLOW ? 'Ihre Richtung' : 'Ihre Angaben';
  }

  /* ---------- Senden ---------- */
  function buildPayload() {
    const s = state;
    const fd = new FormData();
    const add = (k, v, max) => { const t = Array.isArray(v) ? v.join(', ') : String(v || '').trim(); if (t) fd.append(k, t.slice(0, max || 1500)); };
    add('anliegen', s.anliegen);
    if (s.anliegen === CHECK) { add('check_adresse', s.check_adresse, 300); add('check_problem', s.check_problem); }
    else if (s.anliegen === PROG) { add('programm_arbeit', s.programm_arbeit); }
    else {
      add('branche', s.branche); add('betrieb', s.betrieb, 200); add('ort', s.ort, 200);
      add('besucher', s.besucher); add('inhalte', s.inhalte); add('richtung', s.richtung);
      add('schrift', s.schrift); add('farben', s.farben); add('farbe_wert', s.farbe_wert, 7); add('firmenfarben', s.firmenfarben, 200);
      add('vorbild_1', s.vorbild_1, 300); add('vorbild_2', s.vorbild_2, 300); add('vorbild_3', s.vorbild_3, 300);
      add('vorbild_gefaellt', s.vorbild_gefaellt); add('vorhanden', s.vorhanden); add('bestehende_website', s.bestehende_website, 300);
      add('zeitpunkt', s.zeitpunkt);
    }
    add('name', $('k_name').value, 200);
    add('email', $('k_email').value, 200);
    add('telefon', $('k_telefon').value, 200);
    add('nachricht', $('k_nachricht').value, 1500);
    fd.append('_subject', 'Fragebogen von hwa-hoehn.de');
    fd.append('formular', 'fragebogen');
    fd.append('_gotcha', document.querySelector('#sende [name="_gotcha"]').value);
    return fd;
  }

  let sentMsg = null;
  const status = $('send-status');
  function sendError(text) {
    status.className = 'send-status is-error';
    const mail = document.createElement('a');
    mail.href = 'mailto:kontakt@hwa-hoehn.de';
    mail.textContent = 'kontakt@hwa-hoehn.de';
    const tel = document.createElement('a');
    tel.href = 'tel:+491706940908';
    tel.textContent = '0170 6940908';
    status.replaceChildren(text + ' Schreiben Sie mir direkt an ', mail, ' oder rufen Sie an: ', tel, '.');
  }

  $('sende').addEventListener('submit', async (e) => {
    e.preventDefault();
    status.className = 'send-status';
    const name = $('k_name').value.trim();
    const mail = $('k_email').value.trim();
    const tel = $('k_telefon').value.trim();
    [$('k_name'), $('k_email'), $('k_telefon')].forEach((i) => i.removeAttribute('aria-invalid'));
    const bad = (el, msg) => { el.setAttribute('aria-invalid', 'true'); status.className = 'send-status is-error'; status.textContent = msg; el.focus(); };
    if (!name) return bad($('k_name'), 'Bitte tragen Sie Ihren Namen ein.');
    if (!mail && !tel) return bad($('k_email'), 'Bitte geben Sie eine E-Mail-Adresse oder eine Telefonnummer an.');
    if (mail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) return bad($('k_email'), 'Die E-Mail-Adresse scheint nicht zu stimmen.');
    if (tel && !/^[0-9+()\/.\-\s]{5,40}$/.test(tel)) return bad($('k_telefon'), 'Die Telefonnummer scheint nicht zu stimmen.');

    const btn = $('senden');
    btn.disabled = true;
    status.textContent = 'Wird gesendet …';
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      const res = await fetch(ENDPOINT, { method: 'POST', body: buildPayload(), headers: { Accept: 'application/json' }, signal: controller.signal });
      if (res.ok) {
        store((ls) => ls.removeItem(KEY));
        const form = $('sende');
        sentMsg = el('p', 'send-ok', 'Danke. Ihre Angaben sind angekommen, ich melde mich meist innerhalb eines Tages.');
        sentMsg.tabIndex = -1;
        form.hidden = true;
        form.after(sentMsg);
        sentMsg.focus();
      } else {
        sendError('Das hat leider nicht geklappt.');
      }
    } catch (err) {
      sendError(err && err.name === 'AbortError' ? 'Die Verbindung hat zu lange gedauert, Ihre Angaben sind vermutlich nicht angekommen.' : 'Das hat leider nicht geklappt.');
    } finally {
      clearTimeout(timeout);
      btn.disabled = false;
    }
  });

  /* ---------- Löschen, Drucken ---------- */
  let delTimer = null;
  $('loeschen').addEventListener('click', (e) => {
    const b = e.currentTarget;
    if (!b.dataset.sure) {
      b.dataset.sure = '1';
      b.textContent = 'Wirklich löschen?';
      delTimer = setTimeout(() => { delete b.dataset.sure; b.textContent = 'Angaben löschen'; }, 4000);
      return;
    }
    clearTimeout(delTimer);
    delete b.dataset.sure;
    b.textContent = 'Angaben löschen';
    store((ls) => ls.removeItem(KEY));
    state = {};
    setFields({});
    ['k_name', 'k_email', 'k_telefon', 'k_nachricht'].forEach((i) => { $(i).value = ''; });
    if (sentMsg) { sentMsg.remove(); sentMsg = null; }
    $('sende').hidden = false;
    status.textContent = '';
    editing = false;
    go('start');
  });
  $('drucken').addEventListener('click', () => window.print());

  /* ---------- Ereignisse ---------- */
  $('los').addEventListener('click', () => go('q1'));
  $('weiter-alt').addEventListener('click', () => {
    const d = loadSaved();
    go(d && steps.some((e) => e.dataset.step === d.step) ? d.step : 'q1');
  });
  $('neu').addEventListener('click', () => {
    store((ls) => ls.removeItem(KEY));
    state = {};
    setFields({});
    renderStart();
    $('h-start').focus({ preventScroll: true });
  });
  $('zum-check').addEventListener('click', () => {
    const r = fields.find((e) => e.name === 'anliegen' && e.value === CHECK);
    r.checked = true;
    state = collect();
    editing = false;
    go('check');
  });
  $('weiter').addEventListener('click', next);
  $('zurueck').addEventListener('click', back);

  fb.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
    if (cur === 'start' || cur === 'summary') return;
    const t = e.target;
    if (t.tagName === 'TEXTAREA' || t.tagName === 'BUTTON' || t.tagName === 'A') return;
    e.preventDefault();
    next();
  });

  fb.addEventListener('change', (e) => {
    const t = e.target;
    if (!t.closest || !t.closest('.step-q')) return;
    if (t.name === 'richtung') {
      richtOrder = richtOrder.filter((v) => v !== t.value);
      if (t.checked) richtOrder.push(t.value);
      while (richtOrder.length > 2) {
        const old = richtOrder.shift();
        const o = fields.find((x) => x.name === 'richtung' && x.value === old);
        if (o) o.checked = false;
      }
    }
    updateConditionals();
    clearError();
    state = collect();
    save();
  });
  fb.addEventListener('input', (e) => {
    const t = e.target;
    if (t.id === 'farbe_wert') updateConditionals();
    if (t.closest && t.closest('.step-q')) { clearError(); state = collect(); save(); }
  });

  /* ---------- Start ---------- */
  const saved = loadSaved();
  if (saved && saved.s && typeof saved.s === 'object') {
    state = clean(saved.s);
    setFields(state);
  } else {
    setFields({});
  }
  go('start');
  initial = false;
  if (new URLSearchParams(location.search).has('check')) $('zum-check').click();
})();
