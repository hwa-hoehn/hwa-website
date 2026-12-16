// ===== Bewegung =====
// .motion kommt schon im Kopf der Seite. Ohne JavaScript oder bei reduzierter Bewegung bleibt alles sichtbar.
const motionOk = !window.matchMedia('(prefers-reduced-motion: reduce)').matches && 'IntersectionObserver' in window;
if (motionOk) {
  document.documentElement.classList.add('motion');
  requestAnimationFrame(() => requestAnimationFrame(() => document.documentElement.classList.add('hero-in')));
}

// ===== Mobile nav =====
const nav = document.getElementById('nav');
const navBurger = document.getElementById('navBurger');

navBurger.addEventListener('click', () => {
  const isOpen = nav.classList.toggle('is-open');
  navBurger.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
});

const closeNav = () => {
  nav.classList.remove('is-open');
  navBurger.setAttribute('aria-expanded', 'false');
};
document.querySelectorAll('.nav-mobile a').forEach(link => link.addEventListener('click', closeNav));
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && nav.classList.contains('is-open')) {
    closeNav();
    navBurger.focus();
  }
});

// ===== Contact form (Formspree) =====
const form = document.getElementById('kontaktForm');
const status = document.getElementById('formStatus');

if (form) {
  // Fehlermeldung mit direkten Kontaktwegen, damit niemand ohne Ausweg dasteht
  const showError = (text) => {
    const mail = document.createElement('a');
    mail.href = 'mailto:kontakt@hwa-hoehn.de';
    mail.textContent = 'kontakt@hwa-hoehn.de';
    const tel = document.createElement('a');
    tel.href = 'tel:+491706940908';
    tel.textContent = '0170\u00a06940908';
    status.replaceChildren(`${text} Schreiben Sie mir direkt an `, mail, ' oder rufen Sie an: ', tel, '.');
  };

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const submitBtn = form.querySelector('button[type="submit"]');
    submitBtn.disabled = true;
    status.textContent = 'Wird gesendet …';

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);

    try {
      const res = await fetch(form.action, {
        method: 'POST',
        body: new FormData(form),
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
      if (res.ok) {
        status.textContent = 'Danke! Ihre Anfrage ist angekommen, ich melde mich zeitnah.';
        form.reset();
      } else {
        showError('Das hat leider nicht geklappt.');
      }
    } catch (err) {
      showError(err.name === 'AbortError' ? 'Die Verbindung hat zu lange gedauert, Ihre Anfrage ist vermutlich nicht angekommen.' : 'Das hat leider nicht geklappt.');
    } finally {
      clearTimeout(timeout);
      submitBtn.disabled = false;
    }
  });
}
// ===== Back to top =====
(function backToTop() {
  const btn = document.getElementById('backToTop');
  if (!btn) return;

  window.addEventListener('scroll', () => {
    btn.classList.toggle('is-visible', window.scrollY > 600);
  }, { passive: true });

  btn.addEventListener('click', () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });
})();

// ===== Herkunft aus Link übernehmen (z. B. ?quelle=flyer vom QR-Code) =====
(function presetQuelle() {
  const select = document.getElementById('quelle');
  if (!select) return;
  if (new URLSearchParams(location.search).get('quelle') === 'flyer') {
    select.value = 'Flyer / persönlicher Besuch';
  }
})();

// ===== Scroll: nur die Abschnittstitel kommen herein =====
(function scrollReveal() {
  if (!motionOk) return;
  const titles = document.querySelectorAll('.section-title');
  titles.forEach((title) => {
    const line = document.createElement('span');
    const inner = document.createElement('span');
    line.className = 'reveal-line';
    inner.append(...title.childNodes);
    line.append(inner);
    title.append(line);
  });
  const observer = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (!entry.isIntersecting) return;
      entry.target.classList.add('is-in');
      observer.unobserve(entry.target);
    });
  }, { rootMargin: '0px 0px -10% 0px' });
  titles.forEach((el) => observer.observe(el));
})();

// ===== Handy-Leiste: sichtbar, sobald der Hero weg ist, ausgeblendet am Kontaktformular =====
(function mobileBar() {
  const bar = document.getElementById('mobileBar');
  const hero = document.getElementById('top');
  const kontakt = document.getElementById('kontakt');
  if (!bar || !hero || !kontakt || !('IntersectionObserver' in window)) return;

  let heroVisible = true;
  let kontaktVisible = false;
  const update = () => bar.classList.toggle('is-visible', !heroVisible && !kontaktVisible);

  new IntersectionObserver(([entry]) => { heroVisible = entry.isIntersecting; update(); }).observe(hero);
  new IntersectionObserver(([entry]) => { kontaktVisible = entry.isIntersecting; update(); }, { rootMargin: '0px 0px -30% 0px' }).observe(kontakt);
})();

// ===== Beispiele: Namen links, Bild rechts, am Handy wischen =====
(function showcase() {
  const stage = document.getElementById('showcaseStage');
  if (!stage) return;
  const slides = [...stage.children];
  const items = [...document.querySelectorAll('.showcase-item')];
  const caps = [...document.querySelectorAll('.showcase-caption')];
  const still = window.matchMedia('(prefers-reduced-motion: reduce)');
  const ease = t => 1 - Math.pow(1 - t, 4);
  let active = 0, ticking = false, anim = 0;

  function update() {
    ticking = false;
    const w = stage.clientWidth || 1;
    const pos = stage.scrollLeft / w;
    slides.forEach((s, i) => {
      const img = s.querySelector('img');
      img.style.transform = still.matches ? '' : `translateX(${(pos - i) * 28}%)`;
    });
    const i = Math.max(0, Math.min(slides.length - 1, Math.round(pos)));
    if (i !== active) mark(i);
  }

  function mark(i) {
    active = i;
    items.forEach((b, n) => {
      b.classList.toggle('is-active', n === i);
      b.setAttribute('aria-pressed', n === i ? 'true' : 'false');
    });
    caps.forEach((c, n) => c.classList.toggle('is-active', n === i));
  }

  function go(i) {
    i = Math.max(0, Math.min(slides.length - 1, i));
    mark(i);
    cancelAnimationFrame(anim);
    const to = i * stage.clientWidth;
    if (still.matches) { stage.scrollLeft = to; return; }
    const from = stage.scrollLeft, t0 = performance.now();
    const dur = 700 + Math.abs(to - from) / stage.clientWidth * 200;
    stage.style.scrollSnapType = 'none';
    const step = t => {
      const p = Math.min(1, (t - t0) / dur);
      stage.scrollLeft = from + (to - from) * ease(p);
      if (p < 1) { anim = requestAnimationFrame(step); return; }
      anim = 0;
      stage.style.scrollSnapType = '';
    };
    anim = requestAnimationFrame(step);
  }

  function stopAnim() {
    if (anim) { cancelAnimationFrame(anim); anim = 0; stage.style.scrollSnapType = ''; }
  }

  let drag = null, moved = false;
  stage.addEventListener('pointerdown', e => {
    stopAnim();
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    drag = { x: e.clientX, left: stage.scrollLeft, v: 0, lx: e.clientX, t: e.timeStamp };
    moved = false;
  });
  window.addEventListener('pointermove', e => {
    if (!drag) return;
    const dx = e.clientX - drag.x;
    if (!moved && Math.abs(dx) < 6) return;
    if (!moved) { moved = true; stage.style.scrollSnapType = 'none'; stage.classList.add('is-grabbing'); }
    drag.v = (e.clientX - drag.lx) / Math.max(1, e.timeStamp - drag.t);
    drag.lx = e.clientX; drag.t = e.timeStamp;
    stage.scrollLeft = drag.left - dx;
  });
  window.addEventListener('pointerup', e => {
    if (!drag) return;
    const dx = e.clientX - drag.x, v = drag.v, start = Math.round(drag.left / stage.clientWidth);
    drag = null;
    stage.classList.remove('is-grabbing');
    if (!moved) return;
    go(Math.abs(dx) > stage.clientWidth * 0.15 || Math.abs(v) > 0.4 ? start + (dx < 0 ? 1 : -1) : start);
  });
  stage.addEventListener('click', e => {
    if (moved) { e.preventDefault(); e.stopPropagation(); moved = false; }
  }, true);
  stage.addEventListener('scroll', () => {
    if (!ticking) { ticking = true; requestAnimationFrame(update); }
  }, { passive: true });
  stage.addEventListener('wheel', stopAnim, { passive: true });
  stage.addEventListener('keydown', e => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    go(active + (e.key === 'ArrowRight' ? 1 : -1));
  });
  items.forEach((b, i) => b.addEventListener('click', () => go(i)));
  window.addEventListener('resize', () => { stage.scrollLeft = active * stage.clientWidth; update(); });
  update();
})();
