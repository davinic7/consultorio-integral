/**
 * Períodos de pago a un lugar (Talita Note). Fechas "AAAA-MM-DD" en la zona del
 * centro; desde y hasta van incluidos.
 *   semanal:   lunes a domingo
 *   quincenal: del 1 al 15 y del 16 a fin de mes
 *   mensual:   el mes calendario
 */
export type Frecuencia = 'semanal' | 'quincenal' | 'mensual';

export interface Periodo {
  desde: string;
  hasta: string;
}

const fin = (d: Temporal.PlainDate) =>
  d.with({ day: 1 }).add({ months: 1 }).subtract({ days: 1 });

/** Período que contiene la fecha. */
export function periodoQueContiene(
  fecha: string,
  frecuencia: Frecuencia,
): Periodo {
  const d = Temporal.PlainDate.from(fecha);
  switch (frecuencia) {
    case 'semanal': {
      const lunes = d.subtract({ days: d.dayOfWeek - 1 });
      return {
        desde: lunes.toString(),
        hasta: lunes.add({ days: 6 }).toString(),
      };
    }
    case 'quincenal':
      return d.day <= 15
        ? {
            desde: d.with({ day: 1 }).toString(),
            hasta: d.with({ day: 15 }).toString(),
          }
        : { desde: d.with({ day: 16 }).toString(), hasta: fin(d).toString() };
    case 'mensual':
      return { desde: d.with({ day: 1 }).toString(), hasta: fin(d).toString() };
  }
}

/** Período inmediatamente anterior. */
export function periodoAnterior(p: Periodo, frecuencia: Frecuencia): Periodo {
  const diaAntes = Temporal.PlainDate.from(p.desde)
    .subtract({ days: 1 })
    .toString();
  return periodoQueContiene(diaAntes, frecuencia);
}

/** ¿El período ya terminó a esa fecha? */
export function periodoCerrado(p: Periodo, hoy: string): boolean {
  return p.hasta < hoy;
}
