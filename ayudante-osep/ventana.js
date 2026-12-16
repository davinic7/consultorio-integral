/*
 * Ventanita del ayudante. Muestra las sesiones que pasó el sistema y completa los campos de
 * la pestaña de OSEP. Nunca aprieta botones ni envía formularios: eso lo hace el profesional.
 */
(function () {
  'use strict';
  const A = AyudanteOsep;
  const $ = (id) => document.getElementById(id);

  let pestana = null;
  let sesiones = [];
  let mapas = {};
  let sitios = [];

  function aviso(texto, ok) {
    const p = $('aviso');
    p.textContent = texto;
    p.classList.toggle('ok', Boolean(ok));
    p.hidden = !texto;
  }

  function elegida() {
    return sesiones.find((s) => s.id === $('sesion').value) || null;
  }

  function claveActual() {
    return pestana ? A.claveMapa(pestana.url) : null;
  }

  function sitioPermitido() {
    const sitio = pestana ? A.sitioDe(pestana.url) : null;
    return Boolean(sitio) && sitios.includes(sitio) && !A.esSistema(pestana.url);
  }

  async function inyectar(orden) {
    const [r] = await chrome.scripting.executeScript({
      target: { tabId: pestana.id },
      func: A.operarEnPagina,
      args: [orden],
    });
    return r && r.result;
  }

  async function poner(clave, valor) {
    if (!sitioPermitido()) return;
    aviso('');
    try {
      const r = await inyectar({ modo: 'activo', valor });
      if (!r || !r.ok) {
        const motivos = {
          clave: 'Ese es el campo de la contraseña: el ayudante no lo toca.',
          'sin-opcion': 'Esa lista de OSEP no tiene una opción con ese valor. Elegila a mano.',
        };
        aviso(motivos[r && r.motivo] || 'Primero hacé clic en el campo de OSEP donde va este dato, y después tocá Poner.');
        return;
      }
      const k = claveActual();
      if (r.selector && k) {
        mapas[k] = { ...(mapas[k] || {}), [clave]: r.selector };
        await chrome.storage.local.set({ mapas });
      }
      aviso('Listo. Revisalo en la pantalla de OSEP.', true);
      pintarCampos();
    } catch {
      aviso('No pude escribir en esta pestaña. Recargá la página de OSEP y probá de nuevo.');
    }
  }

  async function completarTodo() {
    const s = elegida();
    const mapa = mapas[claveActual()] || {};
    if (!s || !sitioPermitido()) return;
    const valores = A.valoresDe(s);
    const campos = Object.entries(mapa)
      .filter(([clave]) => valores[clave])
      .map(([clave, selector]) => ({ clave, selector, valor: valores[clave] }));
    if (!campos.length) {
      aviso('Esta pantalla todavía no tiene campos aprendidos. Usá Poner en cada dato la primera vez.');
      return;
    }
    try {
      const r = await inyectar({ modo: 'mapa', campos });
      const bien = (r && r.resultados ? r.resultados : []).filter((x) => x.ok).length;
      const mal = campos.length - bien;
      aviso(
        mal
          ? `Completé ${bien} de ${campos.length} campos. Los que faltan, ponelos con Poner. Revisá y enviá vos en OSEP.`
          : `Completé ${bien} campos. Revisá y enviá vos en OSEP.`,
        !mal,
      );
    } catch {
      aviso('No pude escribir en esta pestaña. Recargá la página de OSEP y probá de nuevo.');
    }
  }

  function pintarCampos() {
    const s = elegida();
    const caja = $('campos');
    caja.replaceChildren();
    if (!s) return;
    $('detalle').textContent = [s.obraSocial, s.profesional && 'con ' + s.profesional]
      .filter(Boolean)
      .join(' · ');
    const valores = A.valoresDe(s);
    const mapa = mapas[claveActual()] || {};
    const puede = sitioPermitido();
    for (const c of A.CAMPOS) {
      const valor = valores[c.clave];
      if (!valor) continue;
      const fila = document.createElement('div');
      fila.className = 'campo';
      const nombre = document.createElement('span');
      nombre.className = 'campo__nombre';
      nombre.textContent = c.nombre + (mapa[c.clave] ? ' · aprendido' : '');
      const v = document.createElement('span');
      v.className = 'campo__valor';
      v.textContent = valor;
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = 'Poner';
      b.disabled = !puede;
      b.addEventListener('click', () => poner(c.clave, valor));
      fila.append(nombre, b, v);
      caja.append(fila);
    }
    $('completar').disabled = !puede || !Object.keys(mapa).length;
    $('olvidar').disabled = !Object.keys(mapa).length;
  }

  function pintar() {
    const sitio = pestana ? A.sitioDe(pestana.url) : null;
    const enSistema = pestana && A.esSistema(pestana.url);
    $('sitio').hidden = true;
    if (enSistema) {
      aviso('Esta es la pestaña de Centro Integral. Abrí OSEP en otra pestaña y tocá el ayudante ahí.');
    } else if (!sitio) {
      aviso('El ayudante solo trabaja en páginas web (http o https).');
    } else if (!sitios.includes(sitio)) {
      $('sitio-nombre').textContent = sitio;
      $('sitio').hidden = false;
    }
    $('vacia').hidden = sesiones.length > 0;
    $('lista').hidden = sesiones.length === 0;
    const sel = $('sesion');
    const antes = sel.value;
    sel.replaceChildren(
      ...sesiones.map((s) => {
        const o = document.createElement('option');
        o.value = s.id;
        o.textContent = A.resumen(s);
        return o;
      }),
    );
    if (sesiones.some((s) => s.id === antes)) sel.value = antes;
    pintarCampos();
  }

  async function guardarCola() {
    const { cola } = await chrome.storage.session.get('cola');
    await chrome.storage.session.set({
      cola: { sesiones, recibidaEn: cola ? cola.recibidaEn : Date.now() },
      elegida: $('sesion').value || null,
    });
  }

  async function iniciar() {
    [pestana] = await chrome.tabs.query({ active: true, currentWindow: true });
    const [{ cola, elegida: id }, local] = await Promise.all([
      chrome.storage.session.get(['cola', 'elegida']),
      chrome.storage.local.get(['mapas', 'sitiosOsep']),
    ]);
    sesiones = A.colaVigente(cola, Date.now());
    if (cola && !sesiones.length) await chrome.storage.session.remove('cola');
    mapas = local.mapas || {};
    sitios = local.sitiosOsep || [];
    pintar();
    if (id && sesiones.some((s) => s.id === id)) {
      $('sesion').value = id;
      pintarCampos();
    }
  }

  $('sesion').addEventListener('change', () => {
    aviso('');
    pintarCampos();
    chrome.storage.session.set({ elegida: $('sesion').value });
  });
  $('confirmar-sitio').addEventListener('click', async () => {
    const sitio = A.sitioDe(pestana.url);
    if (!sitio || A.esSistema(pestana.url)) return;
    sitios = [...new Set([...sitios, sitio])];
    await chrome.storage.local.set({ sitiosOsep: sitios });
    pintar();
  });
  $('completar').addEventListener('click', completarTodo);
  $('ya-cargada').addEventListener('click', async () => {
    const s = elegida();
    if (!s) return;
    sesiones = sesiones.filter((x) => x.id !== s.id);
    await guardarCola();
    pintar();
    aviso('La saqué de la lista. Acordate de marcarla como Cargada en Centro Integral.', true);
  });
  $('olvidar').addEventListener('click', async () => {
    delete mapas[claveActual()];
    await chrome.storage.local.set({ mapas });
    pintarCampos();
  });
  $('vaciar').addEventListener('click', async () => {
    sesiones = [];
    await chrome.storage.session.remove(['cola', 'elegida']);
    pintar();
  });

  iniciar().catch(() => aviso('No pude abrir el ayudante. Cerralo y volvé a abrirlo.'));
})();
