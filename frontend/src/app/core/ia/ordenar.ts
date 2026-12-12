import { GUIA, normalizar } from '../expediente';
import { dictarConEsquema, type TituloGuia } from '../dictado/esquema';

/**
 * Ordenar una evolución en las partes de la guía (motivo, desarrollo de la sesión,
 * observaciones y plan) con la IA del celular, o por palabras clave si no se puede.
 *
 * La IA no escribe texto: recibe las oraciones numeradas y devuelve, para cada una,
 * a qué parte va. El texto final se arma acá con esas mismas oraciones, así que
 * no puede inventar, cambiar ni perder palabras (decisiones §33).
 */

/** Cómo nombra la IA cada parte de la guía (palabras simples, mejor para un modelo chico). */
export const PARTES = ['motivo', 'desarrollo', 'observaciones', 'plan'] as const;
export type Parte = (typeof PARTES)[number];

export const TITULO_DE_PARTE: Record<Parte, TituloGuia> = {
  motivo: 'Motivo',
  desarrollo: 'Desarrollo de la sesión',
  observaciones: 'Observaciones',
  plan: 'Plan',
};

/** Oraciones que se mandan juntas a la IA: entran holgadas en su memoria de trabajo. */
export const ORACIONES_POR_LOTE = 25;

export interface Oracion {
  texto: string;
  /** Parte de la guía donde ya estaba escrita (debajo de su título), o null si está suelta. */
  seccion: TituloGuia | null;
}

function tituloDe(renglon: string): TituloGuia | null {
  const n = normalizar(renglon.trim().replace(/:$/, ''));
  return GUIA.find((g) => normalizar(g) === n) ?? null;
}

/** Parte un renglón en oraciones, sin cambiar ninguna letra. */
export function oracionesDe(renglon: string): string[] {
  return renglon
    .split(/(?<=[.!?…])\s+/u)
    .map((o) => o.trim())
    .filter(Boolean);
}

/**
 * Parte el texto en oraciones. Lo que ya está debajo de un título de la guía
 * conserva su parte (lo eligió quien escribe o dictó con «esquema»); lo suelto
 * queda para ordenar.
 */
export function partirEnOraciones(texto: string): Oracion[] {
  const salida: Oracion[] = [];
  let seccion: TituloGuia | null = null;
  for (const renglon of texto.split(/\r?\n/)) {
    const titulo = tituloDe(renglon);
    if (titulo) {
      seccion = titulo;
      continue;
    }
    for (const o of oracionesDe(renglon)) salida.push({ texto: o, seccion });
  }
  return salida;
}

/** Títulos de la guía que ya estaban en el texto (se conservan aunque estén vacíos). */
function titulosPresentes(texto: string): Set<TituloGuia> {
  const vistos = new Set<TituloGuia>();
  for (const r of texto.split(/\r?\n/)) {
    const t = tituloDe(r);
    if (t) vistos.add(t);
  }
  return vistos;
}

/**
 * Arma el texto con cada oración en su parte, en el orden de la guía y sin
 * cambiar el orden en que se dijeron dentro de cada parte. Lo que quedó sin parte
 * va arriba, como texto suelto.
 */
export function armarTexto(
  oraciones: readonly Oracion[],
  conservar = new Set<TituloGuia>(),
): string {
  const sueltas = oraciones.filter((o) => !o.seccion).map((o) => o.texto);
  const bloques: string[] = [];
  if (sueltas.length) bloques.push(sueltas.join(' '));
  for (const titulo of GUIA) {
    const dentro = oraciones.filter((o) => o.seccion === titulo).map((o) => o.texto);
    if (!dentro.length && !conservar.has(titulo)) continue;
    bloques.push(dentro.length ? `${titulo}\n${dentro.join(' ')}` : `${titulo}\n`);
  }
  return bloques.join('\n\n').trimEnd() + '\n';
}

/** Instrucciones para la IA, con un ejemplo corto. */
export const INSTRUCCIONES = [
  'Sos un asistente que ordena notas de sesiones de terapia (psicopedagogía, fonoaudiología, psicología).',
  'Te paso oraciones numeradas. Para cada una, en el mismo orden, decí a qué parte de la nota va:',
  '- motivo: por qué consulta o por qué vino hoy, lo que trae la familia o el paciente al empezar.',
  '- desarrollo: qué se hizo en la sesión, actividades, juegos, ejercicios y cómo respondió.',
  '- observaciones: lo que nota el profesional (conducta, ánimo, avances, dificultades, impresiones).',
  '- plan: lo que sigue (próxima sesión, tareas, derivaciones, objetivos, qué hablar con la familia).',
  'Respondé solo con JSON, con una parte por oración, sin agregar ni sacar oraciones.',
  '',
  'Ejemplo:',
  '1. La mamá cuenta que le cuesta leer en voz alta.',
  '2. Trabajamos con tarjetas de sílabas y un juego de memoria.',
  '3. Se mostró más tranquilo que la vez pasada.',
  '4. La próxima vez seguimos con lectura compartida.',
  'Respuesta: {"partes":["motivo","desarrollo","observaciones","plan"]}',
].join('\n');

export function pedidoParaLote(oraciones: readonly string[]): string {
  return oraciones.map((o, i) => `${i + 1}. ${o}`).join('\n');
}

/** JSON Schema que obliga a la IA a contestar una parte válida por oración. */
export function esquemaRespuesta(cantidad: number): Record<string, unknown> {
  return {
    type: 'object',
    properties: {
      partes: {
        type: 'array',
        items: { type: 'string', enum: [...PARTES] },
        minItems: cantidad,
        maxItems: cantidad,
      },
    },
    required: ['partes'],
    additionalProperties: false,
  };
}

/** Lee la respuesta de la IA. Si no es exactamente una parte válida por oración, null. */
export function leerRespuesta(respuesta: string, cantidad: number): Parte[] | null {
  let datos: unknown;
  try {
    datos = JSON.parse(respuesta);
  } catch {
    return null;
  }
  const partes = (datos as { partes?: unknown } | null)?.partes;
  if (!Array.isArray(partes) || partes.length !== cantidad) return null;
  const validas = partes.map((p) => (typeof p === 'string' ? p.trim().toLowerCase() : ''));
  return validas.every((p): p is Parte => (PARTES as readonly string[]).includes(p))
    ? (validas as Parte[])
    : null;
}

/** Grupos de hasta `tam` elementos, en orden. */
export function lotes<T>(xs: readonly T[], tam: number): T[][] {
  const salida: T[][] = [];
  for (let i = 0; i < xs.length; i += tam) salida.push(xs.slice(i, i + tam));
  return salida;
}

/**
 * Ordena con una función que clasifica oraciones (la IA). Solo pregunta por las
 * oraciones sueltas; las que ya están debajo de un título quedan donde están.
 * Si la IA contesta algo inválido para algún lote, devuelve null.
 */
export async function ordenarConClasificador(
  texto: string,
  clasificar: (oraciones: string[]) => Promise<Parte[] | null>,
): Promise<string | null> {
  const oraciones = partirEnOraciones(texto);
  const sueltas = oraciones.filter((o) => !o.seccion);
  if (!sueltas.length) return armarTexto(oraciones, titulosPresentes(texto));
  for (const lote of lotes(sueltas, ORACIONES_POR_LOTE)) {
    const partes = await clasificar(lote.map((o) => o.texto));
    if (!partes || partes.length !== lote.length) return null;
    lote.forEach((o, i) => (o.seccion = TITULO_DE_PARTE[partes[i]]));
  }
  return armarTexto(oraciones, titulosPresentes(texto));
}

/**
 * Plan B, sin IA: el mismo orden por palabras clave del dictado con esquema
 * («motivo», «desarrollo de la sesión», «observaciones», «plan»…), aplicado a
 * todo el texto. Lo que no está después de una palabra clave queda como estaba.
 */
export function ordenarPorPalabrasClave(texto: string): string {
  return dictarConEsquema('', texto, { activo: true, seccion: null }).texto;
}

/** ¿Las mismas palabras, en cualquier orden? Control de que ordenar no perdió ni sumó nada. */
export function mismasPalabras(a: string, b: string): boolean {
  const contar = (t: string) =>
    t
      .split(/\r?\n/)
      .filter((r) => !tituloDe(r))
      .join(' ')
      .split(/\s+/)
      .map((p) => normalizar(p).replace(/[^\p{L}\p{N}]/gu, ''))
      .filter(Boolean)
      .sort()
      .join(' ');
  return contar(a) === contar(b);
}
