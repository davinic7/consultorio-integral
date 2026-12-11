import { describe, expect, it } from 'vitest';
import {
  edadEn,
  partesAutorizacion,
  plazoCarga,
  revisarSesiones,
  type ReglasCarga,
  type SesionCarga,
} from './reglas-carga.js';

const OSEP: ReglasCarga = {
  requiereOrden: true,
  requiereToken: true,
  maxSesionesSemana: 3,
  sesionesSemanaIdeal: 2,
  maxSesionesMes: null,
  edadSinToken: 70,
};

const orden = {
  id: 'o1',
  numero: '129000111222',
  emision: '2026-12-01',
  vence: null,
  sesiones: 8,
};

let n = 0;
const sesion = (p: Partial<SesionCarga> = {}): SesionCarga => ({
  id: `s${++n}`,
  pacienteId: 'p1',
  fecha: '2026-12-09',
  token: 'AB12CD',
  fechaNacimiento: '2015-01-01',
  estadoCarga: 'pendiente',
  orden,
  posicion: 1,
  ...p,
});

const textos = (m: Map<string, { texto: string }[]>, id: string) =>
  (m.get(id) ?? []).map((a) => a.texto);

describe('edad y autorización', () => {
  it('cuenta la edad cumplida', () => {
    expect(edadEn('1956-12-12', '2026-12-11')).toBe(69);
    expect(edadEn('1956-12-11', '2026-12-11')).toBe(70);
  });

  it('parte la autorización si hay corte', () => {
    expect(partesAutorizacion('129000 111222', 6)).toEqual([
      '129000',
      '111222',
    ]);
    expect(partesAutorizacion('129000111222', null)).toEqual(['129000111222']);
    expect(partesAutorizacion(null, 6)).toEqual([]);
  });
});

describe('plazoCarga', () => {
  it('abierto en el mes y avisa en los últimos 5 días', () => {
    expect(plazoCarga('2026-12', '2026-12-10', 3).estado).toBe('abierto');
    const cierra = plazoCarga('2026-12', '2026-12-28', 3);
    expect(cierra.estado).toBe('cierra_pronto');
    expect(cierra.diasRestantes).toBe(6);
  });

  it('días de gracia del mes siguiente y después vencido', () => {
    const p = plazoCarga('2026-12', '2027-01-02', 3);
    expect(p).toEqual({
      limite: '2027-01-03',
      estado: 'ultimos_dias',
      diasRestantes: 1,
    });
    expect(plazoCarga('2026-12', '2027-01-04', 3).estado).toBe('vencido');
    expect(plazoCarga('2026-12', '2026-11-30', 3).estado).toBe('futuro');
  });
});

describe('revisarSesiones', () => {
  it('una sesión completa no tiene avisos', () => {
    const s = sesion();
    expect(textos(revisarSesiones(OSEP, '2026-12', [s]), s.id)).toEqual([]);
  });

  it('pide orden, número y token', () => {
    const a = sesion({ orden: null, posicion: null, pacienteId: 'p2' });
    const b = sesion({ orden: { ...orden, numero: null }, token: null });
    const r = revisarSesiones(OSEP, '2026-12', [a, b]);
    expect(textos(r, a.id)).toEqual(['Sin orden']);
    expect(textos(r, b.id)).toEqual([
      'Orden pedida, todavía sin número',
      'Falta el token',
    ]);
  });

  it('desde la edad sin token no lo pide', () => {
    const s = sesion({ token: null, fechaNacimiento: '1950-03-01' });
    const r = revisarSesiones(OSEP, '2026-12', [s]);
    expect(r.get(s.id)).toEqual([
      { nivel: 'aviso', texto: 'Sin token por edad: firma la planilla' },
    ]);
  });

  it('fecha antes de la orden, mismo día y lugar en la orden', () => {
    const a = sesion({ fecha: '2026-11-30' });
    const b = sesion({ fecha: '2026-12-09' });
    const c = sesion({ fecha: '2026-12-09', posicion: 9 });
    const r = revisarSesiones(OSEP, '2026-12', [a, b, c]);
    expect(r.has(a.id)).toBe(false);
    expect(textos(r, b.id)).toEqual(['Otra sesión el mismo día']);
    expect(textos(r, c.id)).toEqual([
      'La orden autoriza 8 sesiones',
      'Otra sesión el mismo día',
    ]);
    const d = sesion({
      fecha: '2026-12-01',
      orden: { ...orden, emision: '2026-12-02' },
    });
    expect(textos(revisarSesiones(OSEP, '2026-12', [d]), d.id)).toEqual([
      'Antes de la orden (emitida el 02/12)',
    ]);
  });

  it('avisa sobre lo habitual por semana y bloquea sobre el máximo', () => {
    // Semana del lunes 7 al domingo 13 de diciembre.
    const tres = ['2026-12-07', '2026-12-08', '2026-12-09'].map((f) =>
      sesion({ fecha: f }),
    );
    const r = revisarSesiones(OSEP, '2026-12', tres);
    expect(r.get(tres[0]!.id)).toEqual([
      {
        nivel: 'aviso',
        texto: '3 sesiones en la semana (lo habitual es 2)',
      },
    ]);
    const cuatro = [...tres, sesion({ fecha: '2026-12-10' })];
    expect(
      textos(revisarSesiones(OSEP, '2026-12', cuatro), tres[0]!.id),
    ).toEqual(['4 sesiones en la semana (máximo 3)']);
  });

  it('cuenta la semana que cruza el mes y no cuenta las rechazadas', () => {
    // Lunes 30/11, martes 1/12 y miércoles 2/12: la misma semana.
    const nov = sesion({ fecha: '2026-11-30' });
    const rech = sesion({ fecha: '2026-12-01', estadoCarga: 'rechazada' });
    const dic = sesion({ fecha: '2026-12-02' });
    const r = revisarSesiones(OSEP, '2026-12', [nov, rech, dic]);
    expect(textos(r, dic.id)).toEqual([]);
    const otra = sesion({ fecha: '2026-12-03' });
    expect(
      textos(revisarSesiones(OSEP, '2026-12', [nov, dic, otra]), otra.id),
    ).toEqual(['3 sesiones en la semana (lo habitual es 2)']);
  });

  it('máximo por mes', () => {
    const reglas = { ...OSEP, maxSesionesMes: 1, sesionesSemanaIdeal: null };
    const a = sesion({ fecha: '2026-12-01' });
    const b = sesion({ fecha: '2026-12-15' });
    expect(textos(revisarSesiones(reglas, '2026-12', [a, b]), b.id)).toEqual([
      '2 sesiones en el mes (máximo 1)',
    ]);
  });
});
