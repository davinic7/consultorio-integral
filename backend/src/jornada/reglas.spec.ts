import { coberturaRenglon } from './reglas.js';

const OSEP = { id: 'f1', nombre: 'OSEP', tipo: 'obra_social' };
const PREPAGA = { id: 'f2', nombre: 'Prepaga', tipo: 'prepaga' };
const sesion = (extra = {}) => ({
  id: 'p1',
  financiador: PREPAGA,
  conPagos: false,
  conFactura: false,
  liquidacionCerrada: false,
  ...extra,
});

describe('coberturaRenglon', () => {
  const base = {
    puedeCorregir: true,
    atiendeParticulares: true,
    paciente: { financiador: OSEP },
  };

  it('sin sesión registrada, la del paciente (se corrige en la ficha)', () => {
    expect(coberturaRenglon({ ...base, prestacion: null })).toEqual({
      origen: 'paciente',
      financiador: OSEP,
      faltante: false,
      prestacionId: null,
      editable: true,
      motivo: null,
    });
  });

  it('con sesión, gana la de la sesión aunque el paciente tenga otra', () => {
    const c = coberturaRenglon({ ...base, prestacion: sesion() });
    expect(c).toMatchObject({ origen: 'sesion', financiador: PREPAGA, prestacionId: 'p1' });
  });

  it('el profesional la ve pero no la corrige', () => {
    expect(
      coberturaRenglon({ ...base, puedeCorregir: false, prestacion: null }),
    ).toMatchObject({ editable: false, motivo: 'La corrigen administración o recepción' });
  });

  it('factura, liquidación cerrada y pagos bloquean, en ese orden', () => {
    const todo = { conPagos: true, conFactura: true, liquidacionCerrada: true };
    expect(coberturaRenglon({ ...base, prestacion: sesion(todo) }).motivo).toBe(
      'La sesión ya tiene factura electrónica',
    );
    expect(
      coberturaRenglon({ ...base, prestacion: sesion({ ...todo, conFactura: false }) }).motivo,
    ).toBe('La liquidación de ese mes está cerrada');
    expect(
      coberturaRenglon({ ...base, prestacion: sesion({ conPagos: true }) }).motivo,
    ).toBe('La sesión tiene pagos registrados');
  });

  it('sin cobertura: particular, o dato faltante si el centro no atiende particulares', () => {
    const sin = { ...base, paciente: { financiador: null }, prestacion: null };
    expect(coberturaRenglon(sin).faltante).toBe(false);
    expect(coberturaRenglon({ ...sin, atiendeParticulares: false }).faltante).toBe(true);
    // Una cobertura de tipo "particular" cuenta como sin cobertura.
    expect(
      coberturaRenglon({
        ...sin,
        atiendeParticulares: false,
        paciente: { financiador: { id: 'x', nombre: 'Part.', tipo: 'particular' } },
      }).faltante,
    ).toBe(true);
    expect(
      coberturaRenglon({ ...base, atiendeParticulares: false, prestacion: null }).faltante,
    ).toBe(false);
  });
});
