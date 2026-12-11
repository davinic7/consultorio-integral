import { CERO, num, type Decimal, type EstadoCobro } from '../cobros/reglas.js';

/**
 * Conciliación sin base de datos (se testea aparte): arma la tabla
 * profesional × cobertura con las sesiones asistidas del mes, cuántas se
 * facturaron y cuántas se cobraron, y las diferencias.
 */

export interface ProfesionalConciliacion {
  id: string;
  nombre: string;
  apellido: string;
  disciplina: string | null;
}

export interface CoberturaConciliacion {
  id: string;
  nombre: string;
  tipo: string;
}

/** Una sesión asistida del mes (o un faltazo), ya con su cobro calculado. */
export interface SesionConciliacion {
  profesional: ProfesionalConciliacion;
  /** null: particular. */
  financiador: CoberturaConciliacion | null;
  /** sin_registrar: turno presente sin prestación (no tiene monto). */
  tipo: 'sesion' | 'faltazo' | 'sin_registrar';
  monto: Decimal;
  facturada: boolean;
  /** "AAAA-MM", o null si no está facturada. */
  periodoFacturacion: string | null;
  cobrado: Decimal;
  saldo: Decimal;
  estadoCobro: EstadoCobro | null;
}

export interface Cantidad {
  sesiones: number;
  monto: number;
}

export interface FilaConciliacion {
  profesional: ProfesionalConciliacion;
  financiador: CoberturaConciliacion | null;
  asistidas: Cantidad;
  /** Presentes sin prestación (cuentan como asistidas, sin monto). */
  sinRegistrar: number;
  facturadas: Cantidad & { otroPeriodo: number };
  cobradas: Cantidad;
  /** Asistidas que no se facturaron. */
  sinFacturar: Cantidad;
  /** Facturadas que no se terminaron de cobrar (monto: el saldo). */
  sinCobrar: Cantidad;
  /** Aparte: se cobran, pero no son sesiones. */
  faltazos: Cantidad & { cobrado: number };
}

interface Acumulador {
  sesiones: number;
  monto: Decimal;
}
const nuevo = (): Acumulador => ({ sesiones: 0, monto: CERO });
const sumarA = (a: Acumulador, monto: Decimal) => {
  a.sesiones++;
  a.monto = a.monto.plus(monto);
};
const salida = (a: Acumulador): Cantidad => ({
  sesiones: a.sesiones,
  monto: num(a.monto),
});

/** Una sesión facturada en un período distinto al de la sesión. */
export const enOtroPeriodo = (mes: string, s: SesionConciliacion) =>
  s.facturada && s.periodoFacturacion !== null && s.periodoFacturacion !== mes;

/**
 * La tabla del mes. Compara siempre las mismas sesiones: de las asistidas del
 * mes, cuántas se facturaron (en cualquier período) y cuántas se cobraron.
 */
export function armarConciliacion(
  mes: string,
  sesiones: readonly SesionConciliacion[],
): {
  filas: FilaConciliacion[];
  totales: Omit<FilaConciliacion, 'profesional' | 'financiador'>;
} {
  type Fila = {
    profesional: ProfesionalConciliacion;
    financiador: CoberturaConciliacion | null;
    asistidas: Acumulador;
    sinRegistrar: number;
    facturadas: Acumulador;
    otroPeriodo: number;
    cobradas: Acumulador;
    sinFacturar: Acumulador;
    sinCobrar: Acumulador;
    faltazos: Acumulador;
    faltazosCobrado: Decimal;
  };
  const vacia = (
    profesional: ProfesionalConciliacion,
    financiador: CoberturaConciliacion | null,
  ): Fila => ({
    profesional,
    financiador,
    asistidas: nuevo(),
    sinRegistrar: 0,
    facturadas: nuevo(),
    otroPeriodo: 0,
    cobradas: nuevo(),
    sinFacturar: nuevo(),
    sinCobrar: nuevo(),
    faltazos: nuevo(),
    faltazosCobrado: CERO,
  });
  const filas = new Map<string, Fila>();
  const total = vacia(
    { id: '', nombre: '', apellido: '', disciplina: null },
    null,
  );

  for (const s of sesiones) {
    const clave = `${s.profesional.id}|${s.financiador?.id ?? ''}`;
    let f = filas.get(clave);
    if (!f) {
      f = vacia(s.profesional, s.financiador);
      filas.set(clave, f);
    }
    for (const x of [f, total]) {
      if (s.tipo === 'faltazo') {
        sumarA(x.faltazos, s.monto);
        x.faltazosCobrado = x.faltazosCobrado.plus(s.cobrado);
        continue;
      }
      sumarA(x.asistidas, s.monto);
      if (s.tipo === 'sin_registrar') x.sinRegistrar++;
      if (s.facturada) {
        sumarA(x.facturadas, s.monto);
        if (enOtroPeriodo(mes, s)) x.otroPeriodo++;
        if (s.estadoCobro !== 'cobrada') sumarA(x.sinCobrar, s.saldo);
      } else {
        sumarA(x.sinFacturar, s.monto);
      }
      if (s.cobrado.gt(0)) {
        // Cuenta como cobrada si se cobró del todo; el monto suma lo cobrado.
        x.cobradas.monto = x.cobradas.monto.plus(s.cobrado);
        if (s.estadoCobro === 'cobrada') x.cobradas.sesiones++;
      }
    }
  }

  const fuera = (f: Fila) => ({
    asistidas: salida(f.asistidas),
    sinRegistrar: f.sinRegistrar,
    facturadas: { ...salida(f.facturadas), otroPeriodo: f.otroPeriodo },
    cobradas: salida(f.cobradas),
    sinFacturar: salida(f.sinFacturar),
    sinCobrar: salida(f.sinCobrar),
    faltazos: { ...salida(f.faltazos), cobrado: num(f.faltazosCobrado) },
  });

  return {
    filas: [...filas.values()]
      .sort(
        (a, b) =>
          a.profesional.apellido.localeCompare(b.profesional.apellido) ||
          a.profesional.nombre.localeCompare(b.profesional.nombre) ||
          // Particular al final de cada profesional.
          (a.financiador ? 0 : 1) - (b.financiador ? 0 : 1) ||
          (a.financiador?.nombre ?? '').localeCompare(
            b.financiador?.nombre ?? '',
          ),
      )
      .map((f) => ({
        profesional: f.profesional,
        financiador: f.financiador,
        ...fuera(f),
      })),
    totales: fuera(total),
  };
}
