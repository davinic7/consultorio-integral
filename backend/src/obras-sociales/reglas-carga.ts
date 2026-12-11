/**
 * Reglas de la carga de sesiones en el sistema de una obra social (por ejemplo el
 * portal de OSEP), sin base de datos. Cada obra social trae sus números
 * (máximos por semana y por mes, edad sin token, plazo de carga); OSEP es la
 * primera configurada.
 */
import { semanaDe } from '../cobros/presentacion-reglas.js';
import { diasDelMes, sumarDias } from '../common/tiempo.js';

export interface ReglasCarga {
  requiereOrden: boolean;
  requiereToken: boolean;
  maxSesionesSemana: number | null;
  sesionesSemanaIdeal: number | null;
  maxSesionesMes: number | null;
  edadSinToken: number | null;
}

export interface SesionCarga {
  id: string;
  pacienteId: string;
  /** Fecha que se declara (la declarada o, si no hay, la real). */
  fecha: string;
  token: string | null;
  fechaNacimiento: string | null;
  estadoCarga: 'pendiente' | 'cargada' | 'rechazada';
  orden: {
    id: string;
    numero: string | null;
    emision: string;
    vence: string | null;
    sesiones: number;
  } | null;
  /** Lugar de la sesión dentro de su orden (1 = la primera). */
  posicion: number | null;
}

export interface Aviso {
  /** bloquea: no se puede cargar así; aviso: se puede, pero conviene mirarlo. */
  nivel: 'bloquea' | 'aviso';
  texto: string;
}

const ddmm = (f: string) => `${f.slice(8, 10)}/${f.slice(5, 7)}`;

/** Edad cumplida en una fecha ("AAAA-MM-DD"). */
export function edadEn(nacimiento: string, fecha: string): number {
  const anios = Number(fecha.slice(0, 4)) - Number(nacimiento.slice(0, 4));
  return fecha.slice(5) < nacimiento.slice(5) ? anios - 1 : anios;
}

/** El paciente no usa token por su edad (firma una planilla por sesión). */
export function sinTokenPorEdad(
  reglas: Pick<ReglasCarga, 'edadSinToken'>,
  nacimiento: string | null,
  fecha: string,
): boolean {
  return (
    reglas.edadSinToken !== null &&
    !!nacimiento &&
    edadEn(nacimiento, fecha) >= reglas.edadSinToken
  );
}

/** N.º de autorización en las partes en que se carga (corte: dígitos de la primera). */
export function partesAutorizacion(
  numero: string | null,
  corte: number | null,
): string[] {
  if (!numero) return [];
  const limpio = numero.replace(/\s+/g, '');
  if (!corte || corte >= limpio.length) return [limpio];
  return [limpio.slice(0, corte), limpio.slice(corte)];
}

export type EstadoPlazo =
  'futuro' | 'abierto' | 'cierra_pronto' | 'ultimos_dias' | 'vencido';

export interface Plazo {
  /** Último día para cargar las sesiones del mes (null: sin plazo). */
  limite: string | null;
  estado: EstadoPlazo;
  /** Días que faltan hasta el límite (0 = hoy es el último). */
  diasRestantes: number | null;
}

/**
 * Plazo para cargar las sesiones de un mes: se cargan en el mismo mes, y el
 * financiador acepta hasta el día `diasGracia` del mes siguiente. Se avisa en
 * los últimos 5 días del mes y fuerte en los días de gracia.
 */
export function plazoCarga(
  mes: string,
  hoy: string,
  diasGracia: number | null,
): Plazo {
  const { primero, ultimo } = diasDelMes(mes);
  const limite = diasGracia === null ? null : sumarDias(ultimo, diasGracia);
  const restantes = (hasta: string) =>
    Math.round(
      (Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${hoy}T00:00:00Z`)) /
        86_400_000,
    );
  if (hoy < primero) return { limite, estado: 'futuro', diasRestantes: null };
  if (limite && hoy > limite)
    return { limite, estado: 'vencido', diasRestantes: null };
  if (hoy > ultimo)
    return {
      limite,
      estado: limite ? 'ultimos_dias' : 'vencido',
      diasRestantes: limite ? restantes(limite) : null,
    };
  const cierra = sumarDias(ultimo, -4);
  return {
    limite,
    estado: hoy >= cierra ? 'cierra_pronto' : 'abierto',
    diasRestantes: restantes(limite ?? ultimo),
  };
}

/**
 * Lo que falta o no cumple en cada sesión para cargarla. `sesiones` incluye las
 * del mes y las de los días vecinos (para contar bien las semanas que cruzan el
 * mes); las rechazadas no cuentan para los máximos.
 */
export function revisarSesiones(
  reglas: ReglasCarga,
  mes: string,
  sesiones: SesionCarga[],
): Map<string, Aviso[]> {
  const res = new Map<string, Aviso[]>();
  const cuentan = sesiones.filter((s) => s.estadoCarga !== 'rechazada');
  const porDia = new Map<string, number>();
  const porSemana = new Map<string, number>();
  const porMes = new Map<string, number>();
  for (const s of cuentan) {
    const kd = `${s.pacienteId}|${s.fecha}`;
    const ks = `${s.pacienteId}|${semanaDe(s.fecha)}`;
    const km = `${s.pacienteId}|${s.fecha.slice(0, 7)}`;
    porDia.set(kd, (porDia.get(kd) ?? 0) + 1);
    porSemana.set(ks, (porSemana.get(ks) ?? 0) + 1);
    porMes.set(km, (porMes.get(km) ?? 0) + 1);
  }

  for (const s of sesiones) {
    if (!s.fecha.startsWith(mes)) continue;
    const a: Aviso[] = [];
    const bloquea = (texto: string) => a.push({ nivel: 'bloquea', texto });
    const avisa = (texto: string) => a.push({ nivel: 'aviso', texto });

    if (!s.orden) {
      if (reglas.requiereOrden) bloquea('Sin orden');
    } else {
      if (!s.orden.numero) bloquea('Orden pedida, todavía sin número');
      if (s.fecha < s.orden.emision)
        bloquea(`Antes de la orden (emitida el ${ddmm(s.orden.emision)})`);
      if (s.orden.vence && s.fecha > s.orden.vence)
        bloquea(`Orden vencida el ${ddmm(s.orden.vence)}`);
      if (s.posicion !== null && s.posicion > s.orden.sesiones)
        bloquea(`La orden autoriza ${s.orden.sesiones} sesiones`);
    }

    if (s.estadoCarga !== 'rechazada') {
      if ((porDia.get(`${s.pacienteId}|${s.fecha}`) ?? 0) > 1)
        bloquea('Otra sesión el mismo día');
      const semana = porSemana.get(`${s.pacienteId}|${semanaDe(s.fecha)}`) ?? 0;
      if (
        reglas.maxSesionesSemana !== null &&
        semana > reglas.maxSesionesSemana
      )
        bloquea(
          `${semana} sesiones en la semana (máximo ${reglas.maxSesionesSemana})`,
        );
      else if (
        reglas.sesionesSemanaIdeal !== null &&
        semana > reglas.sesionesSemanaIdeal
      )
        avisa(
          `${semana} sesiones en la semana (lo habitual es ${reglas.sesionesSemanaIdeal})`,
        );
      const enMes = porMes.get(`${s.pacienteId}|${mes}`) ?? 0;
      if (reglas.maxSesionesMes !== null && enMes > reglas.maxSesionesMes)
        bloquea(
          `${enMes} sesiones en el mes (máximo ${reglas.maxSesionesMes})`,
        );
    }

    if (reglas.requiereToken) {
      if (sinTokenPorEdad(reglas, s.fechaNacimiento, s.fecha))
        avisa('Sin token por edad: firma la planilla');
      else if (!s.token) bloquea('Falta el token');
    }
    res.set(s.id, a);
  }
  return res;
}
