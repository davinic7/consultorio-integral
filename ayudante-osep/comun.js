/*
 * Ayudante de carga OSEP: funciones compartidas por el puente, el fondo y la ventanita.
 * No usa la red: no manda nada a ningún lado. Solo ordena y controla datos.
 */
(function (raiz) {
  'use strict';

  /** Sitios del sistema desde donde se aceptan sesiones (los mismos del manifiesto). */
  const ORIGENES_SISTEMA = ['https://centro-integral.onrender.com', 'http://localhost:4200'];

  const VERSION_COLA = 1;
  const MAX_SESIONES = 200;
  /** La lista se descarta sola después de 12 horas. */
  const VIDA_COLA_MS = 12 * 60 * 60 * 1000;

  /** Campos que el ayudante sabe poner, en el orden en que se muestran. */
  const CAMPOS = [
    { clave: 'afiliado', nombre: 'N.º de afiliado' },
    { clave: 'dni', nombre: 'DNI' },
    { clave: 'apellido', nombre: 'Apellido' },
    { clave: 'nombre', nombre: 'Nombre' },
    { clave: 'apellidoNombre', nombre: 'Apellido y nombre' },
    { clave: 'fecha', nombre: 'Fecha de la sesión' },
    { clave: 'token', nombre: 'Token' },
    { clave: 'autorizacion', nombre: 'N.º de autorización' },
  ];

  const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const FECHA = /^\d{2}\/\d{2}\/\d{4}$/;

  function texto(v, max) {
    return typeof v === 'string' ? v.trim().slice(0, max) : '';
  }

  /** Controla lo que manda el sistema. Devuelve las sesiones limpias o null si no sirve. */
  function validarCola(datos) {
    if (!datos || typeof datos !== 'object') return null;
    if (datos.origen !== 'centro-integral' || datos.tipo !== 'cola-osep') return null;
    if (datos.version !== VERSION_COLA) return null;
    if (!Array.isArray(datos.sesiones) || datos.sesiones.length === 0) return null;
    if (datos.sesiones.length > MAX_SESIONES) return null;
    const sesiones = [];
    for (const s of datos.sesiones) {
      if (!s || typeof s !== 'object' || typeof s.id !== 'string' || !ID.test(s.id)) return null;
      const fecha = texto(s.fecha, 10);
      if (fecha && !FECHA.test(fecha)) return null;
      sesiones.push({
        id: s.id,
        apellido: texto(s.apellido, 80),
        nombre: texto(s.nombre, 80),
        afiliado: texto(s.afiliado, 30),
        dni: texto(s.dni, 15),
        fecha,
        token: texto(s.token, 20),
        autorizacion: texto(s.autorizacion, 40),
        profesional: texto(s.profesional, 120),
        obraSocial: texto(s.obraSocial, 80),
      });
    }
    return sesiones;
  }

  /** Suma lo nuevo a la lista: la misma sesión se reemplaza, no se repite. */
  function sumarACola(previa, nuevas, ahora) {
    const vigente = previa && ahora - previa.recibidaEn < VIDA_COLA_MS ? previa.sesiones : [];
    const porId = new Map(vigente.map((s) => [s.id, s]));
    for (const s of nuevas) porId.set(s.id, s);
    return { sesiones: [...porId.values()].slice(-MAX_SESIONES), recibidaEn: ahora };
  }

  /** Lista vigente (vacía si ya pasaron 12 horas). */
  function colaVigente(cola, ahora) {
    if (!cola || !Array.isArray(cola.sesiones)) return [];
    return ahora - cola.recibidaEn < VIDA_COLA_MS ? cola.sesiones : [];
  }

  /** Valor de cada campo para una sesión. */
  function valoresDe(s) {
    const apellidoNombre = [s.apellido, s.nombre].filter(Boolean).join(', ');
    return {
      afiliado: s.afiliado,
      dni: s.dni,
      apellido: s.apellido,
      nombre: s.nombre,
      apellidoNombre,
      fecha: s.fecha,
      token: s.token,
      autorizacion: s.autorizacion,
    };
  }

  /** "Apellido, Nombre · 03/12/2026". */
  function resumen(s) {
    const quien = [s.apellido, s.nombre].filter(Boolean).join(', ') || 'Sin nombre';
    return s.fecha ? `${quien} · ${s.fecha}` : quien;
  }

  /** Sitio de una dirección (solo http y https). */
  function sitioDe(url) {
    try {
      const u = new URL(url);
      return u.protocol === 'https:' || u.protocol === 'http:' ? u.host : null;
    } catch {
      return null;
    }
  }

  /** Clave con la que se recuerdan los campos de una pantalla: sitio y ruta, sin lo que va después de "?". */
  function claveMapa(url) {
    try {
      const u = new URL(url);
      if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
      return u.host + u.pathname;
    } catch {
      return null;
    }
  }

  function esSistema(url) {
    try {
      return ORIGENES_SISTEMA.includes(new URL(url).origin);
    } catch {
      return false;
    }
  }

  /**
   * Corre dentro de la página de OSEP (se inyecta sola, por eso no usa nada de afuera).
   * Solo escribe valores en campos: nunca aprieta botones, no envía formularios y no toca
   * campos de contraseña.
   *   { modo: 'activo', valor }              → pone el valor en el campo marcado.
   *   { modo: 'mapa', campos: [{clave, selector, valor}] } → completa los campos recordados.
   * El segundo argumento es solo para las pruebas.
   */
  function operarEnPagina(orden, docDePrueba) {
    const raizDoc = docDePrueba || document;
    const NO_TEXTO = ['hidden', 'submit', 'button', 'image', 'reset', 'checkbox', 'radio', 'file', 'range', 'color'];

    function esCampo(el) {
      if (!el || !el.tagName) return false;
      const tag = el.tagName.toUpperCase();
      if (el.disabled || el.readOnly) return false;
      if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
      if (tag !== 'INPUT') return false;
      return !NO_TEXTO.includes((el.type || 'text').toLowerCase());
    }
    function esClave(el) {
      return el.tagName.toUpperCase() === 'INPUT' && (el.type || '').toLowerCase() === 'password';
    }
    function comillas(v) {
      return '"' + String(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
    }
    function selectorDe(el, doc) {
      const tag = el.tagName.toLowerCase();
      if (el.id) {
        const s = `${tag}[id=${comillas(el.id)}]`;
        if (doc.querySelectorAll(s).length === 1) return s;
      }
      if (el.name) {
        const s = `${tag}[name=${comillas(el.name)}]`;
        if (doc.querySelectorAll(s).length === 1) return s;
      }
      const partes = [];
      let n = el;
      while (n && n.nodeType === 1 && n.tagName.toLowerCase() !== 'html') {
        let i = 1;
        let h = n.previousElementSibling;
        while (h) {
          if (h.tagName === n.tagName) i++;
          h = h.previousElementSibling;
        }
        partes.unshift(`${n.tagName.toLowerCase()}:nth-of-type(${i})`);
        n = n.parentElement;
      }
      return partes.join(' > ');
    }
    function aFechaIso(v) {
      const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(v);
      return m ? `${m[3]}-${m[2]}-${m[1]}` : v;
    }
    function poner(el, valor) {
      const tag = el.tagName.toUpperCase();
      const vista = el.ownerDocument.defaultView;
      if (tag === 'SELECT') {
        const buscado = String(valor).trim().toLowerCase();
        const op = [...el.options].find(
          (o) => o.value.trim().toLowerCase() === buscado || o.text.trim().toLowerCase() === buscado,
        );
        if (!op) return false;
        el.value = op.value;
      } else {
        const v = (el.type || '').toLowerCase() === 'date' ? aFechaIso(valor) : valor;
        const proto = tag === 'TEXTAREA' ? vista.HTMLTextAreaElement.prototype : vista.HTMLInputElement.prototype;
        const desc = Object.getOwnPropertyDescriptor(proto, 'value');
        if (desc && desc.set) desc.set.call(el, v);
        else el.value = v;
      }
      el.dispatchEvent(new vista.Event('input', { bubbles: true }));
      el.dispatchEvent(new vista.Event('change', { bubbles: true }));
      return true;
    }

    if (orden && orden.modo === 'activo') {
      let doc = raizDoc;
      let el = doc.activeElement;
      let enMarco = false;
      while (el && el.tagName && el.tagName.toUpperCase() === 'IFRAME') {
        let interno = null;
        try {
          interno = el.contentDocument;
        } catch {
          interno = null;
        }
        if (!interno) break;
        doc = interno;
        el = doc.activeElement;
        enMarco = true;
      }
      if (!el || !el.tagName) return { ok: false, motivo: 'sin-campo' };
      if (esClave(el)) return { ok: false, motivo: 'clave' };
      if (!esCampo(el)) return { ok: false, motivo: 'sin-campo' };
      if (!poner(el, String(orden.valor ?? ''))) return { ok: false, motivo: 'sin-opcion' };
      return { ok: true, selector: enMarco ? null : selectorDe(el, doc) };
    }

    if (orden && orden.modo === 'mapa' && Array.isArray(orden.campos)) {
      const resultados = [];
      for (const c of orden.campos) {
        let el = null;
        try {
          el = raizDoc.querySelector(c.selector);
        } catch {
          el = null;
        }
        if (!el || esClave(el) || !esCampo(el)) {
          resultados.push({ clave: c.clave, ok: false });
          continue;
        }
        resultados.push({ clave: c.clave, ok: poner(el, String(c.valor ?? '')) });
      }
      return { ok: true, resultados };
    }
    return { ok: false, motivo: 'orden' };
  }

  const api = {
    ORIGENES_SISTEMA,
    VERSION_COLA,
    MAX_SESIONES,
    VIDA_COLA_MS,
    CAMPOS,
    validarCola,
    sumarACola,
    colaVigente,
    valoresDe,
    resumen,
    sitioDe,
    claveMapa,
    esSistema,
    operarEnPagina,
  };
  raiz.AyudanteOsep = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : self);
