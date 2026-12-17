const wurzel = document.documentElement;
const szene = document.querySelector('.szene');

new IntersectionObserver(([e]) => wurzel.classList.toggle('nach', !e.isIntersecting && e.boundingClientRect.top < 0), { rootMargin: '-80px 0px 0px' })
  .observe(szene);

if (wurzel.classList.contains('bewegt')) buehne();

function buehne() {
  const SAETZE = {
    quer: { pfad: 'quer', anzahl: 96, quelle: 96, b: 1440, h: 900 },
    querKlein: { pfad: 'quer', anzahl: 32, quelle: 96, b: 1440, h: 900 },
    hoch: { pfad: 'hoch', anzahl: 60, quelle: 60, b: 720, h: 1280 },
    hochGross: { pfad: 'hoch-gross', anzahl: 60, quelle: 60, b: 1080, h: 1920 },
  };
  const GROB = 12, UM = 12, HALTEN = 24;
  const hochkant = matchMedia('(max-aspect-ratio: 1/1)');
  const satzWahl = () => hochkant.matches
    ? (innerWidth >= 760 ? SAETZE.hochGross : SAETZE.hoch)
    : (innerHeight <= 500 ? SAETZE.querKlein : SAETZE.quer);
  const canvas = document.querySelector('.folge');
  const ctx = canvas.getContext('2d', { alpha: false });
  const auftakt = document.querySelector('.auftakt');
  const schluss = document.querySelector('.schluss');
  const weiter = document.querySelector('.weiter');
  const notizen = [...document.querySelectorAll('.notiz')].map(el => ({ el, von: +el.dataset.von, bis: +el.dataset.bis }));

  let satz, daten, bilder, stand = 0, ziel = 0, gezeichnet = -1, laeuft = false, lauf = 0, alles = false, fensterBei = -1;

  const klemme = v => Math.min(1, Math.max(0, v));
  const einblenden = (el, wert) => {
    el.style.opacity = wert;
    el.style.visibility = wert > 0 ? 'visible' : 'hidden';
  };
  const aktuell = () => Math.round(stand * (satz.anzahl - 1));

  function zeichnen() {
    if (!satz) return;
    const i = aktuell();
    for (let d = 0; d < satz.anzahl; d++) {
      const k = bilder[i - d] ? i - d : bilder[i + d] ? i + d : -1;
      if (k < 0) continue;
      if (k !== gezeichnet) {
        ctx.drawImage(bilder[k], 0, 0, canvas.width, canvas.height);
        gezeichnet = k;
        canvas.classList.add('bereit');
      }
      return;
    }
  }

  function texte() {
    einblenden(auftakt, 1 - klemme((stand - .05) / .06));
    einblenden(schluss, klemme((stand - .955) / .035));
    einblenden(weiter, klemme((.88 - stand) / .03));
    for (const { el, von, bis } of notizen) {
      einblenden(el, Math.min(klemme((stand - von) / .025), klemme((bis - stand) / .025)));
    }
  }

  function messen() {
    const r = szene.getBoundingClientRect();
    ziel = klemme(-r.top / (r.height - canvas.parentElement.offsetHeight));
  }

  function schritt() {
    const d = ziel - stand;
    stand = Math.abs(d) < .0004 ? ziel : stand + d * .16;
    zeichnen();
    texte();
    fenster();
    if (stand !== ziel) requestAnimationFrame(schritt);
    else laeuft = false;
  }

  function bewegen() {
    messen();
    if (!alles && satz && ziel < 1) { alles = true; allesHolen(lauf); }
    if (!laeuft) { laeuft = true; requestAnimationFrame(schritt); }
  }

  async function dekodieren(i, nummer) {
    if (bilder[i] || !daten[i]) return;
    const bild = await createImageBitmap(daten[i]);
    if (nummer !== lauf || bilder[i]) { bild.close(); return; }
    bilder[i] = bild;
    zeichnen();
  }

  // Grobes Raster bleibt, Feines nur um die aktuelle Stelle: begrenzt den Speicher
  function fenster() {
    if (!satz || aktuell() === fensterBei) return;
    const i = fensterBei = aktuell();
    bilder.forEach((b, k) => {
      if (b && k % GROB && Math.abs(k - i) > HALTEN) { b.close(); bilder[k] = null; }
    });
    for (let d = 0; d <= UM; d++) { dekodieren(i + d, lauf); dekodieren(i - d, lauf); }
  }

  async function holen(i, nummer) {
    try {
      const nr = Math.round(i * (satz.quelle - 1) / (satz.anzahl - 1));
      const antwort = await fetch(`img/folge/${satz.pfad}/${String(nr).padStart(3, '0')}.webp`);
      if (!antwort.ok) return;
      const blob = await antwort.blob();
      if (nummer !== lauf) return;
      daten[i] = blob;
      if (i % GROB === 0 || Math.abs(i - aktuell()) <= UM) await dekodieren(i, nummer);
    } catch { /* fehlt ein Bild, bleibt das nächste vorhandene stehen */ }
  }

  async function reihe(liste, nummer) {
    const offen = [...liste];
    const arbeiter = async () => {
      while (offen.length && nummer === lauf) await holen(offen.shift(), nummer);
    };
    await Promise.all([arbeiter(), arbeiter(), arbeiter(), arbeiter()]);
  }

  function allesHolen(nummer) {
    const liste = [];
    for (const weite of [6, 3, 1]) {
      for (let i = 0; i < satz.anzahl; i += weite) if (daten[i] === undefined && !liste.includes(i)) liste.push(i);
    }
    const i = aktuell();
    liste.sort((a, b) => (a % 6 ? 1 : 0) - (b % 6 ? 1 : 0) || Math.abs(a - i) - Math.abs(b - i));
    reihe(liste, nummer);
  }

  function starten() {
    lauf++;
    bilder?.forEach(b => b?.close());
    satz = satzWahl();
    fensterBei = -1;
    daten = new Array(satz.anzahl);
    bilder = new Array(satz.anzahl);
    canvas.classList.remove('bereit');
    canvas.width = satz.b;
    canvas.height = satz.h;
    gezeichnet = -1;
    const grob = [];
    for (let i = 0; i < satz.anzahl; i += GROB) grob.push(i);
    if (!grob.includes(satz.anzahl - 1)) grob.push(satz.anzahl - 1);
    reihe(grob, lauf);
    messen();
    if (alles || (ziel > 0 && ziel < 1)) { alles = true; allesHolen(lauf); }
  }

  addEventListener('scroll', bewegen, { passive: true });
  addEventListener('resize', bewegen, { passive: true });
  hochkant.addEventListener('change', starten);
  messen();
  stand = ziel;
  texte();
  const los = () => setTimeout(starten, 1200);
  document.readyState === 'complete' ? los() : addEventListener('load', los, { once: true });
}
