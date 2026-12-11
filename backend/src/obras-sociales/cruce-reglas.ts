import { Prisma } from '../generated/prisma/client.js';

/**
 * Reglas del cruce de pagos de obras sociales, sin base de datos (se testean
 * aparte): qué se esperaba cobrar por las sesiones de un mes y cómo está lo que
 * pagaron. Los montos se suman con Decimal.
 */

type Decimal = Prisma.Decimal;

/**
 * - sin_presentar: hubo sesiones, pero ninguna presentada (no hay nada que esperar).
 * - esperando: presentadas, sin pago, todavía en el plazo habitual (o sin plazo cargado).
 * - atrasado: presentadas, sin pago, y ya pasó el plazo habitual.
 * - pagado: lo pagado (antes de descuentos) coincide con lo esperado.
 * - pagado_de_menos / pagado_de_mas: hay pago, pero no coincide.
 */
export type EstadoCruce =
  | 'sin_presentar'
  | 'esperando'
  | 'atrasado'
  | 'pagado'
  | 'pagado_de_menos'
  | 'pagado_de_mas';

/** Diferencia que se toma como redondeo, no como pago distinto. */
const TOLERANCIA = new Prisma.Decimal(1);

export function estadoCruce(p: {
  esperado: Decimal;
  pagadoBruto: Decimal;
  hayPagos: boolean;
  presentadas: number;
  esperadoPara: string | null;
  hoy: string;
}): EstadoCruce {
  if (p.hayPagos) {
    const dif = p.pagadoBruto.minus(p.esperado);
    if (dif.abs().lte(TOLERANCIA)) return 'pagado';
    return dif.isNegative() ? 'pagado_de_menos' : 'pagado_de_mas';
  }
  if (!p.presentadas) return 'sin_presentar';
  if (p.esperadoPara && p.hoy > p.esperadoPara) return 'atrasado';
  return 'esperando';
}

/** Lo que llegaría después del descuento de quien paga, redondeado al centavo. */
export function netoEsperado(
  esperado: Decimal,
  descuentoPorcentaje: Decimal | null,
): Decimal {
  if (!descuentoPorcentaje || descuentoPorcentaje.isZero()) return esperado;
  return esperado
    .times(new Prisma.Decimal(100).minus(descuentoPorcentaje))
    .div(100)
    .toDecimalPlaces(2);
}

/** Último día del mes más los días habituales de espera (null: sin plazo cargado). */
export function fechaEsperada(
  mes: string,
  diasEspera: number | null,
): string | null {
  if (diasEspera === null) return null;
  return Temporal.PlainDate.from(`${mes}-01`)
    .add({ months: 1 })
    .subtract({ days: 1 })
    .add({ days: diasEspera })
    .toString();
}

/** Meses "AAAA-MM" de desde a hasta, inclusive. */
export function mesesEntre(desde: string, hasta: string): string[] {
  const meses: string[] = [];
  let m = Temporal.PlainYearMonth.from(desde);
  const fin = Temporal.PlainYearMonth.from(hasta);
  while (Temporal.PlainYearMonth.compare(m, fin) <= 0) {
    meses.push(m.toString());
    m = m.add({ months: 1 });
  }
  return meses;
}

export function restarMeses(mes: string, n: number): string {
  return Temporal.PlainYearMonth.from(mes).subtract({ months: n }).toString();
}
