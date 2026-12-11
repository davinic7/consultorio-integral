/*
 * Service worker de Centro Integral (ver docs/decisiones.md §31).
 *
 * Hace dos cosas y nada más:
 * - Muestra los avisos que manda el servidor (Web Push) y abre la pantalla que
 *   corresponde al tocarlos.
 * - Si no hay conexión al abrir la app, muestra una página simple de "sin conexión".
 *
 * No guarda en el teléfono datos de la API ni de pacientes: solo la página de
 * sin conexión y el ícono.
 */
const CACHE = 'ci-sin-conexion-v1';
const SIN_CONEXION = '/sin-conexion.html';
const ICONO = '/app/app-192.png';
const INSIGNIA = '/app/insignia-96.png';

self.addEventListener('install', (evento) => {
  evento.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll([SIN_CONEXION, ICONO]))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (evento) => {
  evento.waitUntil(
    caches
      .keys()
      .then((claves) => Promise.all(claves.filter((c) => c !== CACHE).map((c) => caches.delete(c))))
      .then(() => self.clients.claim()),
  );
});

// Solo las páginas (navegación): primero la red; si falla, la página de sin conexión.
self.addEventListener('fetch', (evento) => {
  const pedido = evento.request;
  if (pedido.mode !== 'navigate' || new URL(pedido.url).origin !== self.location.origin) return;
  evento.respondWith(
    fetch(pedido).catch(() =>
      caches.match(SIN_CONEXION).then((r) => r || new Response('Sin conexión', { status: 503 })),
    ),
  );
});

self.addEventListener('push', (evento) => {
  let datos = {};
  try {
    datos = evento.data ? evento.data.json() : {};
  } catch (e) {
    datos = {};
  }
  const titulo =
    typeof datos.titulo === 'string' && datos.titulo ? datos.titulo : 'Centro Integral';
  evento.waitUntil(
    self.registration.showNotification(titulo, {
      body: typeof datos.cuerpo === 'string' ? datos.cuerpo : '',
      tag: typeof datos.etiqueta === 'string' ? datos.etiqueta : undefined,
      icon: ICONO,
      badge: INSIGNIA,
      lang: 'es-AR',
      data: { url: rutaInterna(datos.url) },
    }),
  );
});

self.addEventListener('notificationclick', (evento) => {
  evento.notification.close();
  const url = new URL(
    rutaInterna(evento.notification.data && evento.notification.data.url),
    self.location.origin,
  ).href;
  evento.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((ventanas) => {
      for (const v of ventanas) {
        if (new URL(v.url).origin === self.location.origin && 'focus' in v) {
          return v
            .focus()
            .then((enfocada) =>
              enfocada && 'navigate' in enfocada ? enfocada.navigate(url) : enfocada,
            );
        }
      }
      return self.clients.openWindow(url);
    }),
  );
});

/** Solo rutas de esta misma app ("/asistencia"); cualquier otra cosa abre el inicio. */
function rutaInterna(url) {
  return typeof url === 'string' && /^\/(?!\/)[\w\-/?=&.]*$/.test(url) ? url : '/';
}
