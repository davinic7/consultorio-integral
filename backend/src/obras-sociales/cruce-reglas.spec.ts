import { Prisma } from '../generated/prisma/client.js';
import {
  estadoCruce,
  fechaEsperada,
  mesesEntre,
  netoEsperado,
  restarMeses,
} from './cruce-reglas.js';

const D = (n: number) => new Prisma.Decimal(n);
const base = {
  esperado: D(30000),
  pagadoBruto: D(0),
  hayPagos: false,
  presentadas: 3,
  esperadoPara: '2026-12-29',
  hoy: '2026-12-11',
};

describe('cruce de pagos de obras sociales', () => {
  it('sin pago: esperando dentro del plazo, atrasado después', () => {
    expect(estadoCruce(base)).toBe('esperando');
    expect(estadoCruce({ ...base, hoy: '2026-12-29' })).toBe('esperando');
    expect(estadoCruce({ ...base, hoy: '2026-12-30' })).toBe('atrasado');
    // Sin plazo cargado nunca se marca atrasado.
    expect(
      estadoCruce({ ...base, esperadoPara: null, hoy: '2030-01-01' }),
    ).toBe('esperando');
  });

  it('sin sesiones presentadas no hay nada que esperar', () => {
    expect(estadoCruce({ ...base, presentadas: 0, esperado: D(0) })).toBe(
      'sin_presentar',
    );
  });

  it('con pago: coincide (con redondeo de $1), de menos o de más', () => {
    const conPago = (n: number) =>
      estadoCruce({ ...base, hayPagos: true, pagadoBruto: D(n) });
    expect(conPago(30000)).toBe('pagado');
    expect(conPago(29999.5)).toBe('pagado');
    expect(conPago(30001)).toBe('pagado');
    expect(conPago(20000)).toBe('pagado_de_menos');
    expect(conPago(30001.5)).toBe('pagado_de_mas');
    // Un pago manda aunque esté fuera de plazo.
    expect(
      estadoCruce({
        ...base,
        hayPagos: true,
        pagadoBruto: D(30000),
        hoy: '2027-06-01',
      }),
    ).toBe('pagado');
  });

  it('neto esperado según el descuento de quien paga', () => {
    expect(netoEsperado(D(30000), null).toNumber()).toBe(30000);
    expect(netoEsperado(D(30000), D(0)).toNumber()).toBe(30000);
    expect(netoEsperado(D(30000), D(10)).toNumber()).toBe(27000);
    expect(netoEsperado(D(1000), D(7.5)).toNumber()).toBe(925);
    expect(netoEsperado(D(333.33), D(3)).toNumber()).toBe(323.33);
  });

  it('fecha esperada: fin del mes más los días de espera', () => {
    expect(fechaEsperada('2026-10', null)).toBeNull();
    expect(fechaEsperada('2026-10', 0)).toBe('2026-10-31');
    expect(fechaEsperada('2026-10', 60)).toBe('2026-12-30');
    expect(fechaEsperada('2027-02', 30)).toBe('2027-03-30');
    expect(fechaEsperada('2028-02', 1)).toBe('2028-03-01');
  });

  it('meses entre dos meses y meses hacia atrás', () => {
    expect(mesesEntre('2026-11', '2027-02')).toEqual([
      '2026-11',
      '2026-12',
      '2027-01',
      '2027-02',
    ]);
    expect(mesesEntre('2026-10', '2026-10')).toEqual(['2026-10']);
    expect(mesesEntre('2026-11', '2026-10')).toEqual([]);
    expect(restarMeses('2026-12', 11)).toBe('2026-01');
    expect(restarMeses('2026-03', 3)).toBe('2025-12');
  });
});
