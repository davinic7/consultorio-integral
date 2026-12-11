import type { HorarioAtencion } from './api/modelos';
import { diaSemana } from './fechas';

/**
 * Lugar donde el profesional atiende ese día a esa hora, según su horario semanal.
 * Si la hora cae fuera de toda franja, no hay sugerencia.
 */
export function lugarSugerido(
  horarios: readonly HorarioAtencion[],
  profesionalId: string,
  fecha: string,
  hora: string,
): HorarioAtencion | null {
  if (!profesionalId || !fecha || !hora) return null;
  const dia = diaSemana(fecha);
  return (
    horarios.find(
      (h) =>
        h.profesionalId === profesionalId &&
        h.diaSemana === dia &&
        h.sala.activa &&
        h.desde <= hora &&
        hora < h.hasta,
    ) ?? null
  );
}
