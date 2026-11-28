// src/sw-push.js — service worker de Variedades JYB.
// Muestra los avisos push aunque la app esté cerrada y, al tocarlos, abre la
// app en la pantalla correcta. La app siempre se pide primero a Vercel (versión más
// reciente); solo si no hay señal se abre la última copia guardada (modo sin señal).

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

// Modo sin señal (como en Jasta): la app se puede abrir sin internet. Siempre se pide primero
// a la red (así nunca queda una versión vieja) y solo si no hay señal se usa la última copia.
const CACHE = 'kaesuri-sin-senal-v1';
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  const pagina = req.mode === 'navigate';
  if (!pagina && !/\.(js|css|woff2?|png|svg|webp|jpg|json|ico)$/.test(url.pathname)) return;
  const clave = pagina ? '/index.html' : req;
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const copia = res.clone();
          caches.open(CACHE).then((c) => c.put(clave, copia)).catch(() => undefined);
        }
        return res;
      })
      .catch(() => caches.match(clave).then((r) => r || Response.error()))
  );
});

self.addEventListener('push', (event) => {
  let datos = {};
  try {
    datos = event.data ? event.data.json() : {};
  } catch (e) {
    datos = { title: 'Variedades JYB', body: event.data ? event.data.text() : '' };
  }

  const titulo = datos.title || 'Variedades JYB';
  event.waitUntil(
    self.registration.showNotification(titulo, {
      body: datos.body || '',
      icon: '/assets/icon/logo.png',
      badge: '/assets/icon/logo.png',
      tag: datos.tag || undefined,
      renotify: !!datos.tag,
      data: { url: datos.url || '/' },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const destino = new URL((event.notification.data && event.notification.data.url) || '/', self.location.origin).href;

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((ventanas) => {
      for (const v of ventanas) {
        if (v.url.startsWith(self.location.origin) && 'focus' in v) {
          return v.focus().then((enfocada) => (enfocada && 'navigate' in enfocada ? enfocada.navigate(destino) : enfocada));
        }
      }
      return self.clients.openWindow(destino);
    })
  );
});
