// Menü
const nav = document.getElementById('nav');
const burger = document.getElementById('navBurger');
const closeNav = () => {
  nav.classList.remove('is-open');
  burger.setAttribute('aria-expanded', 'false');
};
burger.addEventListener('click', () => {
  const open = nav.classList.toggle('is-open');
  burger.setAttribute('aria-expanded', open ? 'true' : 'false');
});
document.querySelectorAll('.nav-mobile a').forEach((a) => a.addEventListener('click', closeNav));
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && nav.classList.contains('is-open')) {
    closeNav();
    burger.focus();
  }
});

// Vorher/Nachher
(function compare() {
  const stage = document.getElementById('compareStage');
  const range = document.getElementById('compareRange');
  if (!stage || !range) return;
  const set = (v) => {
    const pct = Math.min(100, Math.max(0, v));
    stage.style.setProperty('--pos', pct + '%');
    range.value = Math.round(pct);
  };
  const fromPointer = (e) => {
    const r = stage.getBoundingClientRect();
    set(((e.clientX - r.left) / r.width) * 100);
  };
  stage.addEventListener('pointerdown', (e) => {
    if (e.button > 0) return;
    stage.setPointerCapture(e.pointerId);
    stage.classList.add('is-drag');
    fromPointer(e);
  });
  stage.addEventListener('pointermove', (e) => {
    if (stage.hasPointerCapture(e.pointerId)) fromPointer(e);
  });
  const end = (e) => {
    stage.classList.remove('is-drag');
    if (stage.hasPointerCapture(e.pointerId)) stage.releasePointerCapture(e.pointerId);
  };
  stage.addEventListener('pointerup', end);
  stage.addEventListener('pointercancel', end);
  range.addEventListener('input', () => set(Number(range.value)));
})();

// Verlauf: Linie füllt sich beim Scrollen
(function timeline() {
  const wrap = document.getElementById('timeline');
  if (!wrap || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  wrap.classList.add('is-live');
  let ticking = false;
  const update = () => {
    ticking = false;
    const r = wrap.getBoundingClientRect();
    const p = (window.innerHeight * 0.6 - r.top) / r.height;
    wrap.style.setProperty('--p', Math.min(1, Math.max(0, p)).toFixed(4));
  };
  const request = () => {
    if (!ticking) {
      ticking = true;
      requestAnimationFrame(update);
    }
  };
  window.addEventListener('scroll', request, { passive: true });
  window.addEventListener('resize', request);
  update();
})();

// Handy-Leiste: sichtbar, sobald der Kopf weg ist, ausgeblendet beim Abschluss
(function mobileBar() {
  const bar = document.getElementById('mobileBar');
  const head = document.getElementById('top');
  const end = document.getElementById('ihr-projekt');
  if (!bar || !head || !end || !('IntersectionObserver' in window)) return;
  let headVisible = true;
  let endVisible = false;
  const update = () => bar.classList.toggle('is-visible', !headVisible && !endVisible);
  new IntersectionObserver(([e]) => { headVisible = e.isIntersecting; update(); }).observe(head);
  new IntersectionObserver(([e]) => { endVisible = e.isIntersecting; update(); }).observe(end);
})();
