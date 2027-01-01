// Service worker de Pócima: cáscara en caché para abrir en frío sin internet.
// Los datos NO van aquí: viven en el almacenamiento local y en Firestore.
const CACHE = "pocima-v27-historial-sin-fondos";
const SHELL = [
  "./",
  "./index.html",
  "./app.css",
  "./pocima-icons.js",
  "./app.js",
  "./firebase-config.js",
  "./manifest.webmanifest",
  "./icon-192.png",
  "./icon-512.png",
  "./icon-maskable-512.png",
  "./apple-touch-icon.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  // Nunca cachear: autenticación, Firestore ni el valor cuota AFI (debe ser fresco).
  if (/googleapis\.com|firebase|afiuniversal\.com\.do/.test(url.hostname)) return;

  // Navegación: red primero, caché si no hay internet (abre en frío offline).
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put("./index.html", copy));
          return res;
        })
        .catch(() => caches.match("./index.html", { ignoreSearch: true }))
    );
    return;
  }

  // Archivos propios y librerías CDN (PDF.js, Tesseract): caché primero y
  // actualización en segundo plano, para que el Hechizo lector también
  // funcione sin internet después de usarse una vez con conexión.
  event.respondWith(
    caches.match(req, { ignoreSearch: url.origin === self.location.origin }).then((cached) => {
      const network = fetch(req)
        .then((res) => {
          if (res && (res.ok || res.type === "opaque")) {
            const copy = res.clone();
            caches.open(CACHE).then((cache) => cache.put(req, copy));
          }
          return res;
        })
        .catch(() => cached);
      return cached || network;
    })
  );
});
