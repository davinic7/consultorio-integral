import { Prisma } from '../generated/prisma/client.js';
import { armarConciliacion, type SesionConciliacion } from './reglas.js';

const d = (n: number) => new Prisma.Decimal(n);
const uno = { id: 'p1', nombre: 'Ana', apellido: 'Uno', disciplina: null };
const dos = { id: 'p2', nombre: 'Beto', apellido: 'Dos', disciplina: null };
const osep = { id: 'f1', nombre: 'OSEP', tipo: 'obra_social' };

function sesion(s: Partial<SesionConciliacion>): SesionConciliacion {
  const monto = s.monto ?? d(8000);
  const cobrado = s.cobrado ?? d(0);
  return {
    profesional: uno,
    financiador: osep,
    tipo: 'sesion',
    monto,
    facturada: false,
    periodoFacturacion: null,
    cobrado,
    saldo: monto.minus(cobrado),
    estadoCobro: cobrado.gte(monto)
      ? 'cobrada'
      : cobrado.gt(0)
        ? 'parcial'
        : 'pendiente',
    ...s,
  };
}

describe('armarConciliacion', () => {
  it('compara las mismas sesiones: asistidas, facturadas y cobradas', () => {
    const { filas, totales } = armarConciliacion('2026-10', [
      sesion({
        facturada: true,
        periodoFacturacion: '2026-10',
        cobrado: d(8000),
      }),
      sesion({ facturada: true, periodoFacturacion: '2026-11' }),
      sesion({}),
    ]);
    expect(filas).toHaveLength(1);
    expect(filas[0]).toMatchObject({
      asistidas: { sesiones: 3, monto: 24000 },
      facturadas: { sesiones: 2, monto: 16000, otroPeriodo: 1 },
      cobradas: { sesiones: 1, monto: 8000 },
      sinFacturar: { sesiones: 1, monto: 8000 },
      sinCobrar: { sesiones: 1, monto: 8000 },
    });
    expect(totales.asistidas).toEqual({ sesiones: 3, monto: 24000 });
  });

  it('un cobro parcial suma lo cobrado y deja el saldo sin cobrar', () => {
    const { filas } = armarConciliacion('2026-10', [
      sesion({
        facturada: true,
        periodoFacturacion: '2026-10',
        cobrado: d(3000),
      }),
    ]);
    expect(filas[0]).toMatchObject({
      cobradas: { sesiones: 0, monto: 3000 },
      sinCobrar: { sesiones: 1, monto: 5000 },
    });
  });

  it('separa por profesional y cobertura, con particular al final', () => {
    const { filas } = armarConciliacion('2026-10', [
      sesion({ financiador: null, monto: d(10000) }),
      sesion({}),
      sesion({ profesional: dos }),
    ]);
    expect(
      filas.map((f) => [
        f.profesional.apellido,
        f.financiador?.nombre ?? 'particular',
      ]),
    ).toEqual([
      ['Dos', 'OSEP'],
      ['Uno', 'OSEP'],
      ['Uno', 'particular'],
    ]);
  });

  it('las presentes sin registrar cuentan como asistidas sin facturar', () => {
    const { filas } = armarConciliacion('2026-10', [
      sesion({ tipo: 'sin_registrar', monto: d(0), estadoCobro: null }),
    ]);
    expect(filas[0]).toMatchObject({
      asistidas: { sesiones: 1, monto: 0 },
      sinRegistrar: 1,
      sinFacturar: { sesiones: 1, monto: 0 },
    });
  });

  it('los faltazos van aparte y no cuentan como asistidas', () => {
    const { filas, totales } = armarConciliacion('2026-10', [
      sesion({
        tipo: 'faltazo',
        financiador: null,
        monto: d(4000),
        cobrado: d(4000),
      }),
    ]);
    expect(filas[0]).toMatchObject({
      asistidas: { sesiones: 0, monto: 0 },
      sinFacturar: { sesiones: 0, monto: 0 },
      faltazos: { sesiones: 1, monto: 4000, cobrado: 4000 },
    });
    expect(totales.faltazos.sesiones).toBe(1);
  });
});
