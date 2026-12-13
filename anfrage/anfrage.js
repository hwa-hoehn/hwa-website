(function () {
  'use strict';

  const ENDPOINT = 'https://formspree.io/f/xyegbjaa';
  const KEY = 'hwa-fragebogen';
  const TTL = 30 * 24 * 60 * 60 * 1000;
  const CHECK = 'Kostenloser Website-Check meiner Seite';
  const PROG = 'Ein Programm, das Arbeit abnimmt';
  const MAIN_FLOW = ['q1', 'q2', 'q3', 'q4', 'q5', 'q6', 'q7', 'q8', 'q9', 'q10'];
  const FONT_STEPS = ['q5', 'q6', 'q7', 'q8', 'q9', 'q10'];
  const WIDTH = { q5: 'is-wide', q6: 'is-wide', q7: 'is-wide', summary: 'is-wide' };
  const AN = 'Anderes';
  const ART = ['Vorschlag', 'Selbst', 'Firmenfarben', 'Egal', 'Anderes'];
  const andersKey = (n) => (n === 'farben_art' ? 'farben_anders' : n + '_anders');
  const hexOk = (v) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
  const hexList = (v, n) => String(v || '').split(',').map((x) => x.trim()).filter(hexOk).slice(0, n).map((x) => x.toLowerCase());
  const DEFAULT_HAUPT = '#e0302b';
  const DEFAULT_HARM = 'Ruhig mit einem Akzent';
  const PAL = {
    'Waldhaus': ['#F2EEE4', '#D9CFBC', '#1E3A2F', '#3F6B4E', '#C8553D'],
    'Kupfer und Schiefer': ['#F4F1EC', '#D7D2CA', '#2E3236', '#B5651D', '#E7B08A'],
    'Salbei und Ton': ['#F3F1EA', '#C9D2C0', '#33402F', '#8A9A7B', '#C4703F'],
    'Tomate und Creme': ['#FBF6EC', '#F1DFC4', '#2A1B14', '#D7261E', '#F2A541'],
    'Petrol und Koralle': ['#F2F5F4', '#CFDDDB', '#12343B', '#1F6F78', '#F07C5C'],
    'Graphit und Signalgelb': ['#F4F4F2', '#D5D5D0', '#1C1C1E', '#3A3A3C', '#FFD400'],
    'Pflaume und Puder': ['#FAF5F3', '#EBD6D3', '#2D1B2E', '#6B2D5C', '#D99A9F'],
    'Schwarz-Weiß pur': ['#FFFFFF', '#E8E8E8', '#111111', '#555555', '#E0302B']
  };
  Object.keys(PAL).forEach((k) => { PAL[k] = PAL[k].map((x) => x.toLowerCase()); });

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
    } else if (el.type !== 'color' && el.name) {
      limits[el.name] = el.maxLength > 0 ? el.maxLength : 200;
    }
  });
  (allowed.farben_art = allowed.farben_art || new Set()).add('Vorschlag').add('Selbst');
  const ANDERS_NAMES = ['anliegen', 'branche', 'besucher', 'inhalte', 'richtung', 'schrift', 'farben_art', 'vorhanden', 'zeitpunkt'];
  const URL_FIELDS = ['check_adresse', 'vorbild_1', 'vorbild_2', 'vorbild_3', 'bestehende_website'];

  let state = {};
  let cur = 'start';
  let editing = false;
  let editPath = '';
  let richtOrder = [];
  let farbArt = '';
  let palette = null;
  let firmenHex = ['', '', ''];
  let warned = '';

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
      else if (el.type === 'color') { s[el.name] = hexOk(el.value) ? el.value.toLowerCase() : ''; }
      else s[el.name] = el.value.trim();
    });
    if (farbArt) s.farben_art = farbArt; else delete s.farben_art;
    s.farben_palette = palette ? palette.join(',') : '';
    s.firmenfarben_hex = firmenHex.filter(hexOk).join(',');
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
    const art = o.farben_art;
    if (art !== 'Vorschlag') delete o.farben_vorschlag;
    if (art !== 'Selbst') delete o.farben_harmonie;
    if (art === 'Selbst' && hexOk(s.farbe_haupt)) o.farbe_haupt = s.farbe_haupt.toLowerCase();
    const pal = hexList(s.farben_palette, 6);
    if (pal.length === 5 && (art === 'Vorschlag' || art === 'Selbst')) o.farben_palette = pal.join(',');
    if (art === 'Firmenfarben') {
      const fh = hexList(s.firmenfarben_hex, 3);
      if (fh.length) o.firmenfarben_hex = fh.join(',');
    } else { delete o.firmenfarben; }
    ANDERS_NAMES.forEach((n) => {
      const sel = o[n];
      const has = Array.isArray(sel) ? sel.includes(AN) : sel === AN;
      if (!has) delete o[andersKey(n)];
    });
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
      if (!el.name) return;
      if (el.type === 'radio') el.checked = s[el.name] === el.value;
      else if (el.type === 'checkbox') el.checked = Array.isArray(s[el.name]) && s[el.name].includes(el.value);
      else if (el.type === 'color') el.value = hexOk(s.farbe_haupt) ? s.farbe_haupt.toLowerCase() : DEFAULT_HAUPT;
      else el.value = typeof s[el.name] === 'string' ? s[el.name].slice(0, limits[el.name] || 200) : '';
    });
    richtOrder = (s.richtung || []).slice();
    farbArt = ART.includes(s.farben_art) ? s.farben_art : '';
    const pal = hexList(s.farben_palette, 6);
    palette = pal.length === 5 ? pal : (PAL[s.farben_vorschlag] || null);
    firmenHex = hexList(s.firmenfarben_hex, 3);
    while (firmenHex.length < 3) firmenHex.push('');
    if (!fields.some((e) => e.name === 'farben_harmonie' && e.checked)) {
      fields.find((e) => e.name === 'farben_harmonie' && e.value === DEFAULT_HARM).checked = true;
    }
    if (!palette) palette = gen($('haupt').value, selectedHarm());
    syncArt();
    updateConditionals();
    renderColors();
  }

  /* ---------- Ablauf ---------- */
  function pathOf(s) {
    if (s.anliegen === CHECK) return ['q1', 'check'];
    if (s.anliegen === PROG) return ['q1', 'prog'];
    return MAIN_FLOW;
  }
  const pathKind = (s) => (s.anliegen === CHECK ? 'c' : s.anliegen === PROG ? 'p' : 'm');

  function showError(msg, el, soft) {
    errBox.textContent = msg;
    errBox.classList.toggle('is-hint', !!soft);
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
    mainEl.classList.remove('is-mid', 'is-wide');
    if (WIDTH[id]) mainEl.classList.add(WIDTH[id]);
    warned = '';
    if (FONT_STEPS.includes(id) || (isSum && path === MAIN_FLOW)) document.body.classList.add('fonts-ready');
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
    const empty = Array.from(document.querySelectorAll('.step:not([hidden]) .cond-anders')).find((c) => !c.hidden && !c.querySelector('input').value.trim());
    if (empty && warned !== cur) {
      warned = cur;
      showError('Sie haben „Anderes“ gewählt, aber noch nichts dazugeschrieben. Ergänzen Sie es gern, oder klicken Sie noch einmal auf Weiter.', null, true);
      empty.querySelector('input').focus();
      return;
    }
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
  function selectedOf(name) {
    if (name === 'farben_art') return farbArt ? [farbArt] : [];
    return collectRaw(name);
  }
  function updateConditionals() {
    $('cond-firmen').hidden = farbArt !== 'Firmenfarben';
    $('cond-vorh').hidden = !collectRaw('vorhanden').includes('Bestehende Website');
    fb.querySelectorAll('.cond-anders').forEach((c) => { c.hidden = !selectedOf(c.dataset.for).includes(AN); });
  }

  /* ---------- Farben: OKLCH ---------- */
  const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
  const toLin = (v) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
  const fromLin = (v) => (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);
  function hexToOklch(hex) {
    const [r, g, b] = [1, 3, 5].map((i) => toLin(parseInt(hex.substr(i, 2), 16) / 255));
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
    const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
    const bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
    return { L, C: Math.hypot(a, bb), h: (Math.atan2(bb, a) * 180 / Math.PI + 360) % 360 };
  }
  function oklchToLin(L, C, h) {
    const a = C * Math.cos(h * Math.PI / 180);
    const b = C * Math.sin(h * Math.PI / 180);
    const l = Math.pow(L + 0.3963377774 * a + 0.2158037573 * b, 3);
    const m = Math.pow(L - 0.1055613458 * a - 0.0638541728 * b, 3);
    const s = Math.pow(L - 0.0894841775 * a - 1.291485548 * b, 3);
    return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
  }
  const inGamut = (v) => v.every((x) => x >= -0.0005 && x <= 1.0005);
  function oklchToHex(L, C, h) {
    L = clamp(L, 0, 1);
    let lin = oklchToLin(L, C, h);
    if (!inGamut(lin)) {
      let lo = 0, hi = C;
      for (let i = 0; i < 24; i++) { const mid = (lo + hi) / 2; if (inGamut(oklchToLin(L, mid, h))) lo = mid; else hi = mid; }
      lin = oklchToLin(L, lo, h);
    }
    return '#' + lin.map((x) => Math.round(clamp(fromLin(clamp(x, 0, 1)), 0, 1) * 255).toString(16).padStart(2, '0')).join('');
  }
  // Fünf Rollen: Hintergrund, Fläche, Text, Hauptfarbe, Akzent
  function gen(hex, harm) {
    const { L, C, h } = hexToOklch(hex);
    const hh = (d) => (h + d + 360) % 360;
    const mid = clamp(L, 0.5, 0.72);
    const main = hex.toLowerCase();
    switch (harm) {
      case 'Ton in Ton':
        return [oklchToHex(0.97, Math.min(C, 0.02), h), oklchToHex(0.88, Math.min(C * 0.5, 0.05), h), oklchToHex(0.25, Math.min(C * 0.6, 0.06), h), main, oklchToHex(0.45, C, h)];
      case 'Benachbarte Farben':
        return [oklchToHex(0.97, 0.012, h), oklchToHex(0.9, 0.04, hh(-30)), oklchToHex(0.25, 0.03, h), main, oklchToHex(mid, C, hh(30))];
      case 'Gegenfarbe als Akzent':
        return [oklchToHex(0.97, 0.012, h), oklchToHex(0.9, 0.03, h), oklchToHex(0.25, 0.03, h), main, oklchToHex(mid, C, hh(180))];
      case 'Dreiklang':
        return [oklchToHex(0.97, 0.012, h), oklchToHex(0.9, 0.04, hh(120)), oklchToHex(0.25, 0.03, h), main, oklchToHex(mid, C, hh(240))];
      default:
        return [oklchToHex(0.97, 0.01, h), oklchToHex(0.92, 0.015, h), oklchToHex(0.22, 0.02, h), oklchToHex(0.35, 0.02, h), main];
    }
  }
  function lum(hex) {
    const c = [1, 3, 5].map((i) => toLin(parseInt(hex.substr(i, 2), 16) / 255));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }
  function ratio(a, b) {
    const x = lum(a), y = lum(b);
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  }
  const selectedHarm = () => (fields.find((e) => e.name === 'farben_harmonie' && e.checked) || {}).value || DEFAULT_HARM;

  const SITE_VARS = ['--s-bg', '--s-fl', '--s-tx', '--s-hp', '--s-ac'];
  function renderColors() {
    if (!palette) return;
    const site = $('site');
    palette.forEach((hx, i) => {
      if (!hexOk(hx)) return;
      site.style.setProperty(SITE_VARS[i], hx);
      const inp = fb.querySelector('.role-in[data-i="' + i + '"]');
      if (inp.value !== hx) inp.value = hx;
      $('rhex-' + i).textContent = hx;
    });
    site.style.setProperty('--s-bt', ratio(palette[4], '#ffffff') >= ratio(palette[4], '#111111') ? '#ffffff' : '#111111');
    $('kontrast').hidden = ratio(palette[2], palette[0]) >= 4.5;
    const hv = $('haupt').value;
    $('haupt-hex').textContent = hv;
    fb.querySelectorAll('.dot').forEach((d) => d.setAttribute('aria-pressed', String(farbArt === 'Selbst' && d.dataset.c === hv)));
    fb.querySelectorAll('.fc-in').forEach((inp, i) => { inp.value = firmenHex[i] || '#ffffff'; inp.dataset.set = firmenHex[i] ? '1' : '0'; });
  }
  function syncArt() {
    fields.forEach((e) => { if (e.name === 'farben_art') e.checked = e.value === farbArt; });
    if (farbArt !== 'Vorschlag') fields.forEach((e) => { if (e.name === 'farben_vorschlag') e.checked = false; });
  }
  function setArt(a) { farbArt = a; syncArt(); }
  function regen() {
    palette = gen($('haupt').value, selectedHarm());
    setArt('Selbst');
  }
  // Ereignisse im Farbschritt
  function colorEvent(e) {
    const t = e.target;
    if (!t || !t.classList) return;
    const live = e.type === 'input' || e.type === 'change';
    if (t.name === 'farben_vorschlag' && e.type === 'change') {
      if (PAL[t.value]) { palette = PAL[t.value].slice(); setArt('Vorschlag'); renderColors(); }
    } else if (t.id === 'haupt' && live) { regen(); renderColors(); }
    else if (t.name === 'farben_harmonie' && e.type === 'click') { regen(); renderColors(); }
    else if (t.classList.contains('dot') && e.type === 'click') { $('haupt').value = t.dataset.c; regen(); renderColors(); }
    else if (t.classList.contains('role-in') && live) {
      if (hexOk(t.value)) { palette[Number(t.dataset.i)] = t.value.toLowerCase(); setArt('Selbst'); renderColors(); }
    } else if (t.classList.contains('fc-in') && live) {
      if (hexOk(t.value)) { firmenHex[Number(t.dataset.i)] = t.value.toLowerCase(); setArt('Firmenfarben'); updateConditionals(); renderColors(); }
    } else if (t.name === 'farben_art' && e.type === 'change') { farbArt = t.value; syncArt(); renderColors(); }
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

  // Auswahl lesbar, „Anderes“ mit dem eigenen Text
  function pick(s, name) {
    const v = s[name];
    const k = andersKey(name);
    const f = (x) => (x === AN ? AN + ': ' + (s[k] || 'ohne Angabe') : x);
    return Array.isArray(v) ? v.map(f).join(', ') : v ? f(v) : '';
  }
  function farbenGroup(s) {
    const art = s.farben_art;
    const rows = [];
    let sw = null;
    if (art === 'Vorschlag') rows.push(['Art', 'Vorschlag: ' + (s.farben_vorschlag || '')]);
    else if (art === 'Selbst') {
      rows.push(['Art', 'Selbst zusammengestellt']);
      if (s.farbe_haupt) rows.push(['Hauptfarbe', s.farbe_haupt]);
      if (s.farben_harmonie) rows.push(['Zusammenspiel', s.farben_harmonie]);
    } else if (art === 'Firmenfarben') rows.push(['Art', 'Feste Firmenfarben' + (s.firmenfarben ? ': ' + s.firmenfarben : '')]);
    else if (art === 'Egal') rows.push(['Art', 'Egal, Ihr Vorschlag']);
    else if (art === AN) rows.push(['Art', pick(s, 'farben_art')]);
    else rows.push(['Art', '']);
    if (s.farben_palette) { rows.push(['Palette', s.farben_palette.split(',').join(', ')]); sw = s.farben_palette.split(','); }
    if (s.firmenfarben_hex) { rows.push(['Farbfelder', s.firmenfarben_hex.split(',').join(', ')]); sw = s.firmenfarben_hex.split(','); }
    return { t: 'Farben', step: 'q7', rows, sw };
  }

  function groupsFor(s) {
    const g = [{ t: 'Anliegen', step: 'q1', rows: [['Worum es geht', pick(s, 'anliegen')]] }];
    if (s.anliegen === CHECK) {
      g.push({ t: 'Ihre Website', step: 'check', rows: [['Adresse', s.check_adresse], ['Was Sie stört', s.check_problem]] });
    } else if (s.anliegen === PROG) {
      g.push({ t: 'Ihre Arbeit', step: 'prog', rows: [['Was sich wiederholt', s.programm_arbeit]] });
    } else {
      g.push(
        { t: 'Ihr Betrieb', step: 'q2', rows: [['Branche', pick(s, 'branche')], ['Name', s.betrieb], ['Ort', s.ort]] },
        { t: 'Besucher', step: 'q3', rows: [['Sie sollen', pick(s, 'besucher')]] },
        { t: 'Inhalte', step: 'q4', rows: [['Auf der Seite', pick(s, 'inhalte')]] },
        { t: 'Richtung', step: 'q5', rows: [['Passt zu Ihnen', pick(s, 'richtung')]] },
        { t: 'Schrift', step: 'q6', rows: [['Wirkung', pick(s, 'schrift')]] },
        farbenGroup(s),
        { t: 'Gefällt Ihnen', step: 'q8', rows: [['Seite 1', s.vorbild_1], ['Seite 2', s.vorbild_2], ['Seite 3', s.vorbild_3], ['Das gefällt Ihnen', s.vorbild_gefaellt]] },
        { t: 'Schon vorhanden', step: 'q9', rows: [['Material', pick(s, 'vorhanden')], ['Website', s.bestehende_website]] },
        { t: 'Zeitpunkt', step: 'q10', rows: [['Start', pick(s, 'zeitpunkt')]] }
      );
    }
    return g;
  }

  const SYS = '-apple-system, BlinkMacSystemFont, "SF Pro Display", system-ui, sans-serif';
  const STIL = {
    'Laut und plakativ': { font: "var(--f-barlow, 'Arial Narrow', sans-serif)", w: 700, up: true, bg: '#ff5b14', fg: '#000000', ac: '#000000' },
    'Wie ein Magazin': { font: 'var(--f-bodoni, Georgia, serif)', w: 400, it: true, bg: '#f3efe7', fg: '#111111', ac: '#111111' },
    'Ruhig wie Apple': { font: SYS, w: 700, bg: '#f5f5f7', fg: '#1d1d1f', ac: '#0071e3' },
    'Präzise wie ein Datenblatt': { font: 'var(--f-archivo, Arial, sans-serif)', w: 700, st: 125, bg: '#ffffff', fg: '#111111', ac: '#e63312' },
    'Edel und leise': { font: 'var(--f-corm, Georgia, serif)', w: 500, it: true, bg: '#1e3a2f', fg: '#efe8d8', ac: '#efe8d8' },
    'Frech und eigen': { font: 'var(--f-brico, Arial, sans-serif)', w: 800, bg: '#ffc2d9', fg: '#d7261e', ac: '#d7261e' },
    'Streng in Schwarz-Weiß': { font: "var(--f-archivo, 'Arial Narrow', sans-serif)", w: 800, st: 62, up: true, bg: '#ffffff', fg: '#111111', ac: '#111111' },
    'Fränkische Tradition': { font: 'var(--f-fraktur, Georgia, serif)', w: 400, bg: '#2b1a12', fg: '#f0e6d2', ac: '#c9a24a' },
    'Schweizer Raster': { font: '"Helvetica Neue", Helvetica, Arial, sans-serif', w: 700, bg: '#ffffff', fg: '#111111', ac: '#e2001a' },
    'Modehaus': { font: "var(--f-jost, 'Century Gothic', Arial, sans-serif)", w: 500, up: true, bg: '#ffffff', fg: '#000000', ac: '#000000' },
    'Bauhaus': { font: "var(--f-jost, 'Century Gothic', Arial, sans-serif)", w: 500, bg: '#efebe2', fg: '#111111', ac: '#d6402b' },
    'Siebziger': { font: 'var(--f-brico, Arial, sans-serif)', w: 800, bg: '#f4e9d4', fg: '#5b3a1e', ac: '#e07a1f' },
    'Nachtleben': { font: "var(--f-archivo, 'Arial Narrow', sans-serif)", w: 800, st: 62, up: true, bg: '#0c0b10', fg: '#ff2e88', ac: '#ff2e88' },
    'Roh und direkt': { font: 'var(--f-plex, ui-monospace, Menlo, monospace)', w: 500, bg: '#e4e4e4', fg: '#000000', ac: '#0000ee' },
    'Autohaus Premium': { font: 'var(--f-mona, Arial, sans-serif)', w: 300, st: 125, up: true, bg: '#0a0a0a', fg: '#ffffff', ac: '#d5001c' },
    'Natürlich': { font: 'var(--f-noto, Georgia, serif)', w: 300, it: true, bg: '#f3efe3', fg: '#5e6b3a', ac: '#5e6b3a' }
  };
  const SCHRIFT = {
    'Helvetica': { font: '"Helvetica Neue", Helvetica, Arial, sans-serif', w: 500 },
    'Georgia': { font: 'Georgia, serif', w: 400 },
    'Verdana': { font: 'Verdana, sans-serif', w: 400 },
    'Garamond-Art': { font: 'var(--f-corm, Georgia, serif)', w: 500, it: true },
    'Didone': { font: 'var(--f-bodoni, Georgia, serif)', w: 500 },
    'Caslon': { font: 'var(--f-caslon, Georgia, serif)', w: 400 },
    'Futura-Art': { font: "var(--f-jost, 'Century Gothic', Arial, sans-serif)", w: 500 },
    'DIN-Art': { font: "var(--f-barlow, 'Arial Narrow', sans-serif)", w: 700, up: true },
    'Fraktur': { font: 'var(--f-fraktur, Georgia, serif)', w: 400 },
    'SF Pro': { font: SYS, w: 600 },
    'New York': { font: 'ui-serif, "New York", Georgia, serif', w: 500 },
    'SF Rounded': { font: 'ui-rounded, "SF Pro Rounded", system-ui, sans-serif', w: 600 },
    'Geist': { font: 'var(--f-geist, Arial, sans-serif)', w: 500 },
    'Playfair Display': { font: 'var(--f-playfair, Georgia, serif)', w: 600 },
    'DM Serif Display': { font: 'var(--f-dmserif, Georgia, serif)', w: 400 },
    'DM Sans': { font: 'var(--f-dmsans, Arial, sans-serif)', w: 500 },
    'Space Grotesk': { font: 'var(--f-space, Arial, sans-serif)', w: 600 },
    'Fraunces': { font: 'var(--f-fraunces, Georgia, serif)', w: 600 },
    'Syne': { font: 'var(--f-syne, Arial, sans-serif)', w: 700 },
    'Mona Sans breit': { font: 'var(--f-mona, Arial, sans-serif)', w: 700, st: 125 },
    'IBM Plex Sans': { font: 'var(--f-plexs, Arial, sans-serif)', w: 600 },
    'Fira Sans': { font: 'var(--f-fira, Arial, sans-serif)', w: 600 },
    'Atkinson Hyperlegible': { font: 'var(--f-atk, Arial, sans-serif)', w: 600 },
    'Instrument Sans': { font: "'Instrument Sans', sans-serif", w: 600 },
    'Hanken Grotesk': { font: 'var(--f-hank, Arial, sans-serif)', w: 500 },
    'Albert Sans': { font: 'var(--f-albert, Arial, sans-serif)', w: 500 },
    'Bricolage Grotesque': { font: 'var(--f-brico, Arial, sans-serif)', w: 800 },
    'Familjen Grotesk': { font: 'var(--f-famj, Arial, sans-serif)', w: 600 },
    'Commissioner': { font: 'var(--f-comm, Arial, sans-serif)', w: 600 },
    'Noto Serif Display Light': { font: 'var(--f-noto, Georgia, serif)', w: 300 },
    'Piazzolla': { font: 'var(--f-piaz, Georgia, serif)', w: 600 },
    'IBM Plex Mono': { font: 'var(--f-plex, ui-monospace, monospace)', w: 500 }
  };

  function renderProbe(s) {
    const wrap = $('probe-wrap');
    const main = pathOf(s) === MAIN_FLOW;
    if (!main || !(s.richtung || s.schrift || s.farben_art)) { wrap.hidden = true; return; }
    const st = STIL[(s.richtung || [])[0]] || STIL['Ruhig wie Apple'];
    const f = SCHRIFT[s.schrift] || st;
    let bg = st.bg, fg = st.fg, ac = st.ac, fl = null;
    const pal = s.farben_palette ? s.farben_palette.split(',') : null;
    if (pal && pal.length === 5 && pal.every(hexOk)) { bg = pal[0]; fl = pal[1]; fg = pal[2]; ac = pal[4]; }
    else if (s.farben_art === 'Firmenfarben' && s.firmenfarben_hex) { ac = s.firmenfarben_hex.split(',')[0]; bg = '#ffffff'; fg = '#111111'; }
    const probe = $('probe');
    probe.replaceChildren();
    probe.style.background = bg;
    probe.style.color = fg;
    probe.style.fontFamily = f.font;
    probe.style.fontWeight = String(f.w);
    probe.style.fontStyle = f.it ? 'italic' : 'normal';
    probe.style.fontStretch = (f.st || 100) + '%';
    probe.style.textTransform = f.up ? 'uppercase' : 'none';
    probe.appendChild(el('div', 'probe-name', s.betrieb || 'Ihr Betrieb'));
    probe.appendChild(el('div', 'probe-sub', s.ort || s.branche || 'Willkommen'));
    const btn = el('span', 'probe-btn', 'Anfragen');
    btn.style.background = ac;
    btn.style.color = ratio(ac, '#ffffff') >= ratio(ac, '#111111') ? '#ffffff' : '#111111';
    probe.appendChild(btn);
    if (fl) { const fx = el('div', 'probe-fl'); fx.style.background = fl; probe.appendChild(fx); }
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
      if (g.sw) {
        const sw = el('div', 'sum-sw');
        sw.setAttribute('aria-hidden', 'true');
        g.sw.filter(hexOk).forEach((hx) => { const i = document.createElement('i'); i.style.background = hx; sw.appendChild(i); });
        sec.appendChild(sw);
      }
      box.appendChild(sec);
    });
    $('sum-lead').textContent = pathOf(s) === MAIN_FLOW ? 'Das haben Sie angegeben. Prüfen Sie alles in Ruhe, danach entscheiden Sie.' : 'Das haben Sie angegeben. Prüfen Sie es kurz, danach entscheiden Sie.';
    $('h-summary').textContent = pathOf(s) === MAIN_FLOW ? 'Ihre Richtung' : 'Ihre Angaben';
  }

  /* ---------- Senden ---------- */
  const SEND = {
    c: ['anliegen', 'anliegen_anders', 'check_adresse', 'check_problem'],
    p: ['anliegen', 'anliegen_anders', 'programm_arbeit'],
    m: ['anliegen', 'anliegen_anders', 'branche', 'branche_anders', 'betrieb', 'ort', 'besucher', 'besucher_anders', 'inhalte', 'inhalte_anders', 'richtung', 'richtung_anders', 'schrift', 'schrift_anders',
      'farben_art', 'farben_vorschlag', 'farben_harmonie', 'farben_palette', 'firmenfarben_hex', 'firmenfarben', 'farben_anders',
      'vorbild_1', 'vorbild_2', 'vorbild_3', 'vorbild_gefaellt', 'vorhanden', 'vorhanden_anders', 'bestehende_website', 'zeitpunkt', 'zeitpunkt_anders']
  };
  function buildPayload() {
    const s = state;
    const fd = new FormData();
    const add = (k, v, max) => { const t = Array.isArray(v) ? v.join(', ') : String(v || '').trim(); if (t) fd.append(k, t.slice(0, max || 1500)); };
    SEND[pathKind(s)].forEach((k) => add(k, s[k], limits[k] || 1500));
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
    colorEvent(e);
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
    if (t.closest && t.closest('.step-q')) { colorEvent(e); clearError(); state = collect(); save(); }
  });
  fb.addEventListener('click', (e) => {
    const t = e.target;
    if (!t || !t.closest) return;
    if (t.id === 'fc-reset') { firmenHex = ['', '', '']; renderColors(); state = collect(); save(); return; }
    if (t.classList.contains('dot') || t.name === 'farben_harmonie') {
      colorEvent(e);
      updateConditionals();
      state = collect();
      save();
    }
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
