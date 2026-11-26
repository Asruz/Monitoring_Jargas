// Service worker: cache aplikasi agar bisa dibuka offline di HP (kecuali tile peta).
const CACHE = "jargas-v2";
const ASSETS = ["./", "index.html", "style.css", "app.js", "manifest.json", "data/dashboard.json",
  "model/kmeans_rfm.json", "model/jst_klaster.json", "vendor/chart.umd.min.js", "vendor/leaflet.js",
  "vendor/leaflet.css", "vendor/tf.min.js", "icons/icon-192.png", "icons/icon-512.png"];
self.addEventListener("install", (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil(caches.keys().then((ks) =>
  Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
// data: network-first (selalu ambil terbaru bila online); aset lain: cache-first
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return;
  if (url.pathname.includes("/data/")) {
    e.respondWith(fetch(e.request).then((r) => { const cp = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, cp)); return r; })
      .catch(() => caches.match(e.request)));
  } else {
    e.respondWith(caches.match(e.request).then((r) => r || fetch(e.request)));
  }
});
