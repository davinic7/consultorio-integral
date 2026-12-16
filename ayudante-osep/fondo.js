/*
 * Guarda la lista de sesiones en la memoria del navegador (chrome.storage.session):
 * se borra sola al cerrar el navegador y, además, a las 12 horas. No usa la red.
 */
importScripts('comun.js');

chrome.runtime.onMessage.addListener((msg, sender, responder) => {
  if (!msg || msg.tipo !== 'cola-osep') return false;
  // Solo se aceptan sesiones del puente, desde una página del sistema.
  if (sender.id !== chrome.runtime.id || !sender.url || !AyudanteOsep.esSistema(sender.url)) {
    responder({ ok: false });
    return false;
  }
  const nuevas = AyudanteOsep.validarCola(msg.datos);
  if (!nuevas) {
    responder({ ok: false });
    return false;
  }
  chrome.storage.session
    .get('cola')
    .then(({ cola }) => {
      const nueva = AyudanteOsep.sumarACola(cola, nuevas, Date.now());
      return chrome.storage.session.set({ cola: nueva }).then(() => nueva);
    })
    .then((nueva) => responder({ ok: true, cantidad: nuevas.length, total: nueva.sesiones.length }))
    .catch(() => responder({ ok: false }));
  return true;
});
