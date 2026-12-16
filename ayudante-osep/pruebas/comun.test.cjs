// Pruebas del ayudante (node --test). Usa jsdom del frontend: correr antes `npm ci` en frontend.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { JSDOM } = require(require.resolve('jsdom', { paths: [path.join(__dirname, '../../frontend')] }));
const A = require('../comun.js');

const ID = '0b6f6a7e-1c2d-4e5f-8a9b-0c1d2e3f4a5b';
const cola = (sesiones, extra = {}) => ({
  origen: 'centro-integral',
  tipo: 'cola-osep',
  version: 1,
  sesiones,
  ...extra,
});
const sesion = (extra = {}) => ({
  id: ID,
  apellido: 'Prueba',
  nombre: 'Ana',
  afiliado: '1234567/01',
  dni: '30111222',
  fecha: '03/12/2026',
  token: '987654',
  autorizacion: '55-00012',
  profesional: 'Lic. Ejemplo',
  obraSocial: 'OSEP',
  ...extra,
});

test('acepta una lista bien armada y limpia los textos', () => {
  const r = A.validarCola(cola([sesion({ apellido: '  Prueba  ', otro: 'x' })]));
  assert.equal(r.length, 1);
  assert.equal(r[0].apellido, 'Prueba');
  assert.equal('otro' in r[0], false);
});

test('rechaza listas de otro origen, versión, ids o fechas raras', () => {
  assert.equal(A.validarCola(cola([sesion()], { origen: 'otra' })), null);
  assert.equal(A.validarCola(cola([sesion()], { version: 2 })), null);
  assert.equal(A.validarCola(cola([sesion({ id: 'x' })])), null);
  assert.equal(A.validarCola(cola([sesion({ fecha: '2026-12-03' })])), null);
  assert.equal(A.validarCola(cola([])), null);
  assert.equal(A.validarCola(null), null);
});

test('la misma sesión se reemplaza y la lista vence a las 12 horas', () => {
  const s1 = A.validarCola(cola([sesion()]));
  const c1 = A.sumarACola(null, s1, 1000);
  const c2 = A.sumarACola(c1, A.validarCola(cola([sesion({ token: '111111' })])), 2000);
  assert.equal(c2.sesiones.length, 1);
  assert.equal(c2.sesiones[0].token, '111111');
  assert.equal(A.colaVigente(c2, 2000 + A.VIDA_COLA_MS - 1).length, 1);
  assert.equal(A.colaVigente(c2, 2000 + A.VIDA_COLA_MS).length, 0);
  const c3 = A.sumarACola(c2, s1, 2000 + A.VIDA_COLA_MS + 5);
  assert.equal(c3.sesiones.length, 1);
});

test('sitio, clave de pantalla y sitio del sistema', () => {
  assert.equal(A.sitioDe('https://ejemplo.gob.ar/carga?x=1'), 'ejemplo.gob.ar');
  assert.equal(A.sitioDe('chrome://extensions'), null);
  assert.equal(A.claveMapa('https://ejemplo.gob.ar/carga/sesion?id=9#a'), 'ejemplo.gob.ar/carga/sesion');
  assert.equal(A.esSistema('https://centro-integral.onrender.com/obras-sociales'), true);
  assert.equal(A.esSistema('https://centro-integral.onrender.com.otro.com/'), false);
  assert.equal(A.resumen(sesion()), 'Prueba, Ana · 03/12/2026');
  assert.equal(A.valoresDe(sesion()).apellidoNombre, 'Prueba, Ana');
});

function pagina(html) {
  const dom = new JSDOM(`<!doctype html><body>${html}</body>`);
  return dom.window.document;
}

test('pone el valor en el campo marcado, avisa con eventos y recuerda el campo', () => {
  const doc = pagina('<form><input id="afil"><input name="tok"><button id="enviar">Enviar</button></form>');
  let enviado = false;
  doc.querySelector('form').addEventListener('submit', () => (enviado = true));
  const eventos = [];
  const campo = doc.getElementById('afil');
  campo.addEventListener('input', () => eventos.push('input'));
  campo.addEventListener('change', () => eventos.push('change'));
  campo.focus();
  const r = A.operarEnPagina({ modo: 'activo', valor: '1234567/01' }, doc);
  assert.deepEqual(r, { ok: true, selector: 'input[id="afil"]' });
  assert.equal(campo.value, '1234567/01');
  assert.deepEqual(eventos, ['input', 'change']);
  assert.equal(enviado, false);
});

test('no toca contraseñas ni botones, y avisa si no hay campo marcado', () => {
  const doc = pagina('<input type="password" id="clave"><button id="b">Ok</button>');
  doc.getElementById('clave').focus();
  assert.deepEqual(A.operarEnPagina({ modo: 'activo', valor: 'x' }, doc), { ok: false, motivo: 'clave' });
  assert.equal(doc.getElementById('clave').value, '');
  doc.getElementById('b').focus();
  assert.deepEqual(A.operarEnPagina({ modo: 'activo', valor: 'x' }, doc), { ok: false, motivo: 'sin-campo' });
});

test('elige la opción de una lista y convierte la fecha en un campo de fecha', () => {
  const doc = pagina(
    '<select id="os"><option value="">-</option><option value="7">OSEP</option></select><input type="date" id="f">',
  );
  doc.getElementById('os').focus();
  assert.equal(A.operarEnPagina({ modo: 'activo', valor: 'osep' }, doc).ok, true);
  assert.equal(doc.getElementById('os').value, '7');
  assert.deepEqual(A.operarEnPagina({ modo: 'activo', valor: 'IOMA' }, doc), { ok: false, motivo: 'sin-opcion' });
  doc.getElementById('f').focus();
  A.operarEnPagina({ modo: 'activo', valor: '03/12/2026' }, doc);
  assert.equal(doc.getElementById('f').value, '2026-12-03');
});

test('sin id ni nombre, recuerda el campo por su lugar en la página', () => {
  const doc = pagina('<div><input><input></div>');
  const segundo = doc.querySelectorAll('input')[1];
  segundo.focus();
  const r = A.operarEnPagina({ modo: 'activo', valor: 'abc' }, doc);
  assert.equal(doc.querySelector(r.selector), segundo);
});

test('completa con los campos recordados y saltea los que no están o son contraseña', () => {
  const doc = pagina('<input id="a"><input type="password" id="p"><textarea name="obs"></textarea>');
  const r = A.operarEnPagina(
    {
      modo: 'mapa',
      campos: [
        { clave: 'afiliado', selector: 'input[id="a"]', valor: '1' },
        { clave: 'token', selector: 'input[id="p"]', valor: '2' },
        { clave: 'fecha', selector: '#no-existe', valor: '3' },
        { clave: 'dni', selector: '[[mal', valor: '4' },
        { clave: 'nombre', selector: 'textarea[name="obs"]', valor: 'Ana' },
      ],
    },
    doc,
  );
  assert.deepEqual(
    r.resultados.map((x) => x.ok),
    [true, false, false, false, true],
  );
  assert.equal(doc.getElementById('p').value, '');
  assert.equal(doc.querySelector('textarea').value, 'Ana');
});

test('la función que se inyecta no usa nada de afuera (Chrome la copia sola)', () => {
  const fuente = A.operarEnPagina.toString();
  const copia = new Function(`return (${fuente})`)();
  const doc = pagina('<input id="x">');
  doc.getElementById('x').focus();
  assert.equal(copia({ modo: 'activo', valor: 'z' }, doc).ok, true);
});

test('el manifiesto pide solo lo necesario', () => {
  const m = require('../manifest.json');
  assert.deepEqual(m.permissions.sort(), ['activeTab', 'scripting', 'storage']);
  assert.equal(m.host_permissions, undefined);
  assert.deepEqual(m.content_scripts[0].matches.map((u) => new URL(u).origin), A.ORIGENES_SISTEMA);
});
