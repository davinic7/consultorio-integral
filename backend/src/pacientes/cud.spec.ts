import { Rol } from '../generated/prisma/client.js';
import { avisosCud, estadoCud, puedeVerDetalleCud } from './cud.js';

const HOY = '2026-11-17';

describe('estadoCud', () => {
  it('sin CUD no hay estado', () => {
    expect(estadoCud(false, '2026-12-01', HOY)).toBeNull();
  });
  it('vigente, por vencer (30 días o menos, hoy incluido) y vencido', () => {
    expect(estadoCud(true, '2026-12-18', HOY)).toBe('vigente');
    expect(estadoCud(true, '2026-12-17', HOY)).toBe('por_vencer');
    expect(estadoCud(true, HOY, HOY)).toBe('por_vencer');
    expect(estadoCud(true, '2026-11-16', HOY)).toBe('vencido');
  });
  it('sin vencimiento cargado', () => {
    expect(estadoCud(true, null, HOY)).toBe('sin_vencimiento');
  });
});

describe('avisosCud (los cinco casos)', () => {
  const base = { tieneCud: true, tieneCobertura: true, hoy: HOY };

  it('sin CUD no avisa nada, aunque no tenga cobertura', () => {
    expect(
      avisosCud({ ...base, tieneCud: false, vencimiento: null, tieneCobertura: false }),
    ).toEqual([]);
  });

  it('1. por vencer, con los días', () => {
    const [a] = avisosCud({ ...base, vencimiento: '2026-11-27' });
    expect(a).toMatchObject({ caso: 'por_vencer', nivel: 'aviso' });
    expect(a.texto).toContain('27/11/2026');
    expect(a.texto).toContain('10 días');
  });

  it('2. vencido es un error', () => {
    expect(avisosCud({ ...base, vencimiento: '2026-10-01' })).toEqual([
      expect.objectContaining({ caso: 'vencido', nivel: 'error' }),
    ]);
  });

  it('3. sin vencimiento', () => {
    expect(avisosCud({ ...base, vencimiento: null })[0].caso).toBe('sin_vencimiento');
  });

  it('4. turnos después del vencimiento (singular y plural)', () => {
    const uno = avisosCud({
      ...base,
      vencimiento: '2027-06-01',
      turnosDespues: { cantidad: 1, primera: '2027-06-08' },
    });
    expect(uno).toHaveLength(1);
    expect(uno[0].texto).toContain('un turno el 08/06/2027');
    const varios = avisosCud({
      ...base,
      vencimiento: '2027-06-01',
      turnosDespues: { cantidad: 3, primera: '2027-06-08' },
    });
    expect(varios[0].texto).toContain('3 turnos');
  });

  it('5. sin obra social ni prepaga', () => {
    expect(
      avisosCud({ ...base, vencimiento: '2027-06-01', tieneCobertura: false })[0].caso,
    ).toBe('sin_cobertura');
  });

  it('vigente, con cobertura y sin turnos después: sin avisos', () => {
    expect(
      avisosCud({
        ...base,
        vencimiento: '2027-06-01',
        turnosDespues: { cantidad: 0, primera: null },
      }),
    ).toEqual([]);
  });
});

describe('quién ve el detalle del CUD', () => {
  it('admin y profesional sí; recepción no', () => {
    expect(puedeVerDetalleCud(Rol.admin)).toBe(true);
    expect(puedeVerDetalleCud(Rol.profesional)).toBe(true);
    expect(puedeVerDetalleCud(Rol.recepcion)).toBe(false);
    expect(puedeVerDetalleCud(null)).toBe(false);
  });
});
