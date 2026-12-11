import { Rol } from '../generated/prisma/client.js';
import { diasEntre } from '../common/tiempo.js';

/**
 * CUD (Certificado Único de Discapacidad): lo emite la junta evaluadora y es un dato
 * del paciente, no una cobertura. Las sesiones las paga su obra social o prepaga.
 */

/**
 * Quiénes leen y cargan el detalle del CUD (diagnóstico, lo que certifica la junta).
 * Un profesional, solo de sus pacientes asignados. Para abrirlo a recepción alcanza
 * con sumar Rol.recepcion acá (lectura y escritura).
 */
export const ROLES_VEN_DETALLE_CUD: readonly Rol[] = [Rol.admin, Rol.profesional];

export const puedeVerDetalleCud = (rol: Rol | null | undefined): boolean =>
  !!rol && ROLES_VEN_DETALLE_CUD.includes(rol);

/** Días antes del vencimiento en que se empieza a avisar. */
export const DIAS_AVISO_CUD = 30;

/** Contexto del cifrado del detalle: copiado a otro paciente, no se descifra. */
export const contextoCud = (pacienteId: string) => `cud:${pacienteId}`;

/**
 * Contexto con el que la rama main guardaba "qué discapacidad acredita" (columna
 * cud_discapacidad). La migración 20261117120000 lo pasó tal cual a cud_detalle, así
 * que esos detalles se leen con este contexto hasta que se vuelven a guardar.
 */
export const contextoCudAnterior = (pacienteId: string) =>
  `cud_discapacidad|${pacienteId}`;

export type EstadoCud = 'vigente' | 'por_vencer' | 'vencido' | 'sin_vencimiento';

export type CasoAvisoCud =
  | 'por_vencer'
  | 'vencido'
  | 'sin_vencimiento'
  | 'turnos_despues'
  | 'sin_cobertura';

export interface AvisoCudFicha {
  caso: CasoAvisoCud;
  nivel: 'error' | 'aviso';
  texto: string;
}

/** "2026-05-13" → "13/05/2026". */
export const fechaCorta = (f: string) => f.split('-').reverse().join('/');

/** Estado del certificado según el vencimiento (fechas "aaaa-mm-dd" del centro). */
export function estadoCud(
  tieneCud: boolean,
  vencimiento: string | null,
  hoy: string,
): EstadoCud | null {
  if (!tieneCud) return null;
  if (!vencimiento) return 'sin_vencimiento';
  const dias = diasEntre(hoy, vencimiento);
  if (dias < 0) return 'vencido';
  if (dias <= DIAS_AVISO_CUD) return 'por_vencer';
  return 'vigente';
}

/**
 * Los cinco avisos del CUD para la ficha:
 * 1. vence en 30 días o menos; 2. vencido; 3. sin vencimiento cargado;
 * 4. turnos agendados después del vencimiento; 5. sin obra social ni prepaga.
 */
export function avisosCud(datos: {
  tieneCud: boolean;
  vencimiento: string | null;
  tieneCobertura: boolean;
  hoy: string;
  /** Turnos pendientes con fecha posterior al vencimiento, y el primero. */
  turnosDespues?: { cantidad: number; primera: string | null };
}): AvisoCudFicha[] {
  const { tieneCud, vencimiento, hoy } = datos;
  if (!tieneCud) return [];
  const avisos: AvisoCudFicha[] = [];
  const estado = estadoCud(tieneCud, vencimiento, hoy);

  if (estado === 'vencido') {
    avisos.push({
      caso: 'vencido',
      nivel: 'error',
      texto: `El CUD venció el ${fechaCorta(vencimiento!)}: hay que pedir la renovación.`,
    });
  } else if (estado === 'por_vencer') {
    const dias = diasEntre(hoy, vencimiento!);
    avisos.push({
      caso: 'por_vencer',
      nivel: 'aviso',
      texto:
        dias === 0
          ? `El CUD vence hoy: conviene pedir la renovación.`
          : `El CUD vence el ${fechaCorta(vencimiento!)} (en ${dias} ${dias === 1 ? 'día' : 'días'}): conviene pedir la renovación.`,
    });
  } else if (estado === 'sin_vencimiento') {
    avisos.push({
      caso: 'sin_vencimiento',
      nivel: 'aviso',
      texto: 'Tiene CUD pero falta cargar el vencimiento.',
    });
  }

  const despues = datos.turnosDespues;
  if (vencimiento && despues && despues.cantidad > 0) {
    avisos.push({
      caso: 'turnos_despues',
      nivel: 'aviso',
      texto:
        despues.cantidad === 1
          ? `Tiene un turno el ${fechaCorta(despues.primera!)}, después del vencimiento del CUD.`
          : `Tiene ${despues.cantidad} turnos después del vencimiento del CUD (el primero, el ${fechaCorta(despues.primera!)}).`,
    });
  }

  if (!datos.tieneCobertura) {
    avisos.push({
      caso: 'sin_cobertura',
      nivel: 'aviso',
      texto:
        'Tiene CUD pero no tiene obra social ni prepaga: sus sesiones se registran como particular.',
    });
  }
  return avisos;
}
