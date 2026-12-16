/*
 * Corre solo en las páginas de Centro Integral. Avisa que el ayudante está instalado y
 * recibe las sesiones que la página le pasa con "Pasar al ayudante".
 */
(function () {
  'use strict';
  document.documentElement.dataset.ayudanteOsep = chrome.runtime.getManifest().version;

  function contestar(ok, cantidad) {
    window.postMessage(
      { origen: 'ayudante-osep', tipo: 'recibido', ok, cantidad },
      location.origin,
    );
  }

  window.addEventListener('message', (e) => {
    if (e.source !== window || e.origin !== location.origin) return;
    const d = e.data;
    if (!d || d.origen !== 'centro-integral' || d.tipo !== 'cola-osep') return;
    chrome.runtime
      .sendMessage({ tipo: 'cola-osep', datos: d })
      .then((r) => contestar(Boolean(r && r.ok), (r && r.cantidad) || 0))
      .catch(() => contestar(false, 0));
  });
})();
