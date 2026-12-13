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
