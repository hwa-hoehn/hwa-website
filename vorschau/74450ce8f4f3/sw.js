const S = new URL('./', self.location).href, DB = 'v' + new URL(S).pathname;
const db = () => new Promise((ok, no) => { const r = indexedDB.open(DB, 1); r.onupgradeneeded = () => r.result.createObjectStore('k'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const lies = async () => { const d = await db(); return new Promise((ok, no) => { const r = d.transaction('k').objectStore('k').get('k'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }); };
const merke = async (k) => { const d = await db(); return new Promise((ok, no) => { const t = d.transaction('k', 'readwrite'); t.objectStore('k').put(k, 'k'); t.oncomplete = ok; t.onerror = () => no(t.error); }); };
const auf = async (k, b) => crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(0, 12) }, k, b.slice(12));
const hole = async (n, c) => { const r = await fetch(S + 'd/' + n, { cache: c }); if (!r.ok) throw new Error('fehlt'); return r.arrayBuffer(); };
let verz = null, zeit = 0, schluessel = null;
const imp = (b) => crypto.subtle.importKey('raw', b, 'AES-GCM', false, ['decrypt']);
const liste = async (k, neu) => { if (!verz || neu || Date.now() - zeit > 300000) { verz = JSON.parse(new TextDecoder().decode(await auf(k, await hole('v', 'no-cache')))); zeit = Date.now(); } return verz; };
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('message', (e) => e.waitUntil((async () => {
  try { const k = await imp(e.data); await liste(k, true); schluessel = k; try { await merke(e.data); } catch (x) {} e.ports[0].postMessage('ok'); }
  catch (x) { e.ports[0].postMessage('nein'); }
})()));
const antwort = async (req) => {
  if (!schluessel) try { const b = await lies(); if (b) schluessel = await imp(b); } catch (x) {}
  const k = schluessel;
  if (!k) return fetch(req);
  let p = decodeURIComponent(new URL(req.url).pathname.slice(new URL(S).pathname.length));
  if (p === '' || p.endsWith('/')) p += 'index.html';
  try {
    let v = await liste(k, false), e = Object.hasOwn(v, p) ? v[p] : null, d;
    if (!e) return new Response('Nicht gefunden', { status: 404 });
    try { d = await auf(k, await hole(e[0], 'default')); } catch (x) { v = await liste(k, true); d = await auf(k, await hole(v[p][0], 'default')); }
    return new Response(d, { headers: { 'Content-Type': (v[p] || e)[1], 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'" } });
  } catch (x) { return req.mode === 'navigate' ? fetch(req) : Response.error(); }
};
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || !u.href.startsWith(S) || u.pathname.startsWith(new URL(S).pathname + 'd/')) return;
  e.respondWith(antwort(e.request));
});
