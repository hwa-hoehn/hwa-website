(function anfrage() {
  const form = document.getElementById('anfrageForm');
  if (!form) return;
  const steps = [...form.querySelectorAll('fieldset[data-step]')];
  const schritt = document.getElementById('schritt');
  const success = document.getElementById('formSuccess');
  const summary = document.getElementById('summary');
  const nachricht = form.nachricht;
  const nachrichtLabel = document.getElementById('nachricht-label');
  const step2Legend = document.getElementById('step2-legend');
  const telefonOptional = document.getElementById('telefon-optional');
  const nameField = document.getElementById('name');
  const STORE = 'kuehlbrandt-anfrage';
  let current = 1;

  const texts = {
    'Küche': ['Erzählen Sie uns von Ihrem Vorhaben', 'Ihr Vorhaben', 'z. B. Küche für ein Haus aus den Siebzigern, Raum etwa 4 × 3,5 m, gern mit Insel. Die Geräte sind teilweise schon vorhanden.'],
    'Einbaumöbel': ['Erzählen Sie uns von Ihrem Vorhaben', 'Ihr Vorhaben', 'z. B. Einbauschrank unter der Dachschräge, etwa 4 m breit, Altbau mit schiefen Wänden.'],
    'Treppe / Innenausbau': ['Erzählen Sie uns von Ihrem Vorhaben', 'Ihr Vorhaben', 'z. B. neue Treppe im Bestand, Geschosshöhe etwa 2,70 m. Die alte Treppe soll raus.'],
    'Tisch / Einzelstück': ['Erzählen Sie uns von Ihrem Vorhaben', 'Ihr Vorhaben', 'z. B. Esstisch für acht Personen, gern Nussbaum, etwa 2,40 m lang.'],
    'Bewerbung': ['Erzählen Sie uns von sich', 'Ein paar Sätze zu Ihnen', 'Was machen Sie gerade, und was interessiert Sie an der Arbeit bei uns? Lebenslauf und Zeugnisse können Sie im Anschluss per E-Mail schicken.'],
    'Etwas anderes': ['Erzählen Sie uns von Ihrem Vorhaben', 'Ihr Vorhaben', 'Beschreiben Sie kurz, worum es geht.']
  };

  const projekt = () => (form.querySelector('input[name="projekt"]:checked') || {}).value || '';
  const viaPhone = () => (form.querySelector('input[name="rueckmeldung"]:checked') || {}).value === 'Telefon';

  function setError(id, message, field) {
    document.getElementById('err-' + id).textContent = message || '';
    if (field) field.setAttribute('aria-invalid', message ? 'true' : 'false');
    return !message;
  }

  function validate(n) {
    let ok = true;
    let first = null;
    const check = (valid, id, message, field, focusEl) => {
      setError(id, valid ? '' : message, field);
      if (!valid) { ok = false; first = first || focusEl || field; }
    };
    if (n === 1) {
      check(!!projekt(), 'projekt', 'Bitte wählen Sie aus, worum es geht.', null, form.querySelector('input[name="projekt"]'));
    }
    if (n === 2) {
      check(nachricht.value.trim().length > 0, 'nachricht', 'Bitte beschreiben Sie Ihr Anliegen in ein paar Worten.', nachricht);
    }
    if (n === 3) {
      check(nameField.value.trim().length > 1, 'name', 'Bitte geben Sie Ihren Namen an.', nameField);
      const email = form.email.value.trim();
      check(email && form.email.checkValidity() && /\S+@\S+\.\S+/.test(email), 'email', 'Bitte geben Sie eine gültige E-Mail-Adresse an.', form.email);
      check(!viaPhone() || form.telefon.value.replace(/\D/g, '').length >= 6, 'telefon', 'Für einen Rückruf brauchen wir Ihre Telefonnummer.', form.telefon);
      check(form.einwilligung.checked, 'einwilligung', 'Bitte bestätigen Sie die Einwilligung.', form.einwilligung);
    }
    if (first) first.focus();
    return ok;
  }

  function applyProjekt() {
    const p = projekt();
    const t = texts[p] || texts['Etwas anderes'];
    step2Legend.textContent = t[0];
    nachrichtLabel.textContent = t[1];
    nachricht.placeholder = t[2];
    form.querySelectorAll('[data-hide-for]').forEach((el) => { el.hidden = el.dataset.hideFor === p; });
  }

  function renderSummary() {
    const p = projekt();
    const rows = [['Anliegen', p]];
    if (p !== 'Bewerbung') {
      rows.push(['Zeitraum', form.zeitraum.value || 'Noch offen']);
      if (form.budget.value) rows.push(['Budget', form.budget.value]);
      if (form.ort.value.trim()) rows.push(['Ort', form.ort.value.trim()]);
    }
    summary.innerHTML = '';
    const head = document.createElement('div');
    head.className = 'zusammen-kopf';
    head.innerHTML = '<span>Ihre Angaben bisher</span><button type="button">Ändern</button>';
    head.querySelector('button').addEventListener('click', () => goTo(1));
    const dl = document.createElement('dl');
    rows.forEach(([k, v]) => {
      const dt = document.createElement('dt'); dt.textContent = k;
      const dd = document.createElement('dd'); dd.textContent = v;
      dl.append(dt, dd);
    });
    summary.append(head, dl);
  }

  function goTo(n, focus = true) {
    current = n;
    steps.forEach((s) => { s.hidden = Number(s.dataset.step) !== n; });
    schritt.textContent = `Schritt ${n} von 3`;
    if (n === 2) applyProjekt();
    if (n === 3) renderSummary();
    if (focus) {
      const legend = steps[n - 1].querySelector('legend');
      legend.focus({ preventScroll: true });
      const top = document.querySelector('.anfrage-form').getBoundingClientRect().top;
      if (top < 0 || top > window.innerHeight * 0.6) document.querySelector('.anfrage-form').scrollIntoView({ block: 'start' });
    }
  }

  form.addEventListener('click', (e) => {
    if (e.target.closest('[data-next]') && validate(current)) goTo(current + 1);
    if (e.target.closest('[data-prev]')) goTo(current - 1);
  });

  form.addEventListener('change', (e) => {
    if (e.target.name === 'projekt') { setError('projekt', ''); applyProjekt(); }
    if (e.target.name === 'rueckmeldung') {
      telefonOptional.textContent = viaPhone() ? '' : '(optional)';
      if (!viaPhone()) setError('telefon', '', form.telefon);
    }
    if (e.target.name === 'einwilligung' && e.target.checked) setError('einwilligung', '', e.target);
    save();
  });
  form.addEventListener('input', (e) => {
    if (e.target.getAttribute('aria-invalid') === 'true') {
      const id = e.target.getAttribute('aria-describedby').replace('err-', '');
      setError(id, '', e.target);
    }
    save();
  });
  // Enter im Textfeld soll nicht vorzeitig absenden
  form.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.tagName === 'INPUT' && current < 3) {
      e.preventDefault();
      if (validate(current)) goTo(current + 1);
    }
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!validate(3)) return;
    const bewerbung = projekt() === 'Bewerbung';
    document.getElementById('successTitle').textContent = bewerbung ? 'Vielen Dank für Ihre Bewerbung.' : 'Vielen Dank für Ihre Anfrage.';
    const items = success.querySelectorAll('ol li');
    if (bewerbung) {
      items[1].textContent = 'Wir laden Sie zu einem Kennenlernen in die Werkstatt ein.';
      items[2].textContent = 'Wenn Sie möchten, arbeiten Sie danach einen Tag zur Probe mit.';
    } else {
      items[1].textContent = 'Wir vereinbaren einen Termin für Beratung und Aufmaß bei Ihnen vor Ort.';
      items[2].textContent = 'Etwa zwei Wochen später erhalten Sie Entwurf und Festpreis.';
    }
    form.hidden = true;
    schritt.hidden = true;
    success.hidden = false;
    success.focus();
    clear();
  });

  document.getElementById('formRestart').addEventListener('click', () => {
    form.reset();
    form.querySelectorAll('[aria-invalid]').forEach((f) => f.setAttribute('aria-invalid', 'false'));
    telefonOptional.textContent = '(optional)';
    success.hidden = true;
    form.hidden = false;
    schritt.hidden = false;
    goTo(1);
  });

  // Stellenanzeige: Bewerbung vorauswählen und direkt zu Schritt 2
  document.querySelectorAll('.stelle[data-projekt]').forEach((link) => {
    link.addEventListener('click', () => {
      const radio = form.querySelector(`input[name="projekt"][value="${link.dataset.projekt}"]`);
      if (!radio) return;
      radio.checked = true;
      if (link.dataset.stelle && !nachricht.value.trim()) nachricht.value = `Ich interessiere mich für: ${link.dataset.stelle}.\n`;
      success.hidden = true; form.hidden = false; schritt.hidden = false;
      goTo(2, false);
      setTimeout(() => nachricht.focus({ preventScroll: true }), 50);
    });
  });

  // Entwurf für die laufende Sitzung merken (nur in diesem Browser)
  function save() {
    try {
      const data = {};
      new FormData(form).forEach((v, k) => { data[k] = v; });
      sessionStorage.setItem(STORE, JSON.stringify(data));
    } catch (err) { /* Speicher nicht verfügbar */ }
  }
  function clear() { try { sessionStorage.removeItem(STORE); } catch (err) { /* egal */ } }
  try {
    const data = JSON.parse(sessionStorage.getItem(STORE) || 'null');
    if (data) {
      Object.entries(data).forEach(([k, v]) => {
        const field = form.elements[k];
        if (!field) return;
        if (field instanceof RadioNodeList) {
          const r = form.querySelector(`input[name="${k}"][value="${CSS.escape(v)}"]`);
          if (r) r.checked = true;
        } else if (field.type === 'checkbox') {
          field.checked = true;
        } else {
          field.value = v;
        }
      });
      telefonOptional.textContent = viaPhone() ? '' : '(optional)';
    }
  } catch (err) { /* nichts wiederherzustellen */ }
})();

(function openStatus() {
  const box = document.getElementById('openStatus');
  const text = document.getElementById('openStatusText');
  if (!box || typeof Intl === 'undefined') return;
  // Öffnungszeiten in Minuten ab Mitternacht, 0 = Sonntag
  const hours = { 1: [450, 990], 2: [450, 990], 3: [450, 990], 4: [450, 990], 5: [450, 780] };
  const days = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
  const fmt = (m) => Math.floor(m / 60) + ':' + String(m % 60).padStart(2, '0');

  function update() {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Berlin', weekday: 'short', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(new Date());
    const get = (t) => (parts.find((p) => p.type === t) || {}).value;
    const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday'));
    const now = Number(get('hour')) * 60 + Number(get('minute'));
    if (day < 0) return;
    const today = hours[day];
    let message;
    if (today && now >= today[0] && now < today[1]) {
      message = `Ausstellung jetzt geöffnet, bis ${fmt(today[1])} Uhr`;
    } else if (today && now < today[0]) {
      message = `Ausstellung öffnet heute um ${fmt(today[0])} Uhr`;
    } else {
      let d = day, add = 0;
      do { d = (d + 1) % 7; add++; } while (!hours[d]);
      message = `Ausstellung geschlossen, öffnet ${add === 1 ? 'morgen' : 'am ' + days[d]} um ${fmt(hours[d][0])} Uhr`;
    }
    text.textContent = message;
    box.hidden = false;
  }
  update();
  setInterval(update, 60000);
})();
