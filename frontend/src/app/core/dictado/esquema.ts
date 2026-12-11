import { GUIA, normalizar } from '../expediente';
import { sumarFrase } from './voz-navegador';

/**
 * Dictado con esquema, sin inteligencia artificial: todo con palabras clave.
 *
 * - Al decir «esquema» empieza el esquema. Desde ahí, cada vez que se dice el
 *   nombre de una sección de la guía (motivo, desarrollo de la sesión,
 *   observaciones, plan o plan de acción),
 *   lo que sigue va a esa sección de la evolución, debajo de su título.
 * - Lo que no es palabra clave queda en la sección en la que se está.
 * - «fin del esquema» (o «sin esquema») vuelve a sumar todo al final, como antes.
 *
 * Las palabras se comparan sin tildes ni mayúsculas, como las entiende el
 * reconocimiento de voz.
 */

export type TituloGuia = (typeof GUIA)[number];

export interface EstadoEsquema {
  activo: boolean;
  /** Sección donde va lo que se dicta; null hasta decir la primera. */
  seccion: TituloGuia | null;
}

export const SIN_ESQUEMA: EstadoEsquema = { activo: false, seccion: null };

/** Palabras que nombran cada sección. Las más largas se prueban primero. */
const CLAVES_SECCION: readonly { frase: string; seccion: TituloGuia }[] = [
  { frase: 'motivo de consulta', seccion: 'Motivo' },
  { frase: 'motivo de la consulta', seccion: 'Motivo' },
  { frase: 'motivo', seccion: 'Motivo' },
  { frase: 'desarrollo de la sesion', seccion: 'Desarrollo de la sesión' },
  { frase: 'observaciones', seccion: 'Observaciones' },
  { frase: 'observacion', seccion: 'Observaciones' },
  { frase: 'plan de accion', seccion: 'Plan' },
  { frase: 'plan de trabajo', seccion: 'Plan' },
  { frase: 'plan', seccion: 'Plan' },
];

const CLAVES_FIN = ['fin del esquema', 'terminar esquema', 'sin esquema'];
const CLAVE_INICIO = 'esquema';

/** Palabras que dicen cómo usarlo, para mostrar en pantalla. */
export const AYUDA_ESQUEMA =
  'Decí «esquema» y después «motivo», «desarrollo de la sesión», «observaciones» o «plan de acción»: lo que sigue va a esa parte. «Fin del esquema» para volver a dictar todo seguido.';

type Clave = { tipo: 'inicio' } | { tipo: 'fin' } | { tipo: 'seccion'; seccion: TituloGuia };

interface Palabra {
  /** Normalizada (sin tildes ni mayúsculas ni signos). */
  n: string;
  /** Como se dijo. */
  original: string;
}

function palabras(frase: string): Palabra[] {
  return frase
    .split(/\s+/)
    .filter(Boolean)
    .map((original) => ({ original, n: normalizar(original).replace(/[^\p{L}\p{N}]/gu, '') }))
    .filter((p) => p.n);
}

/** ¿Empieza en la palabra i alguna de las frases? Devuelve cuántas palabras ocupa. */
function coincide(ps: Palabra[], i: number, frase: string): number {
  const partes = frase.split(' ');
  if (i + partes.length > ps.length) return 0;
  return partes.every((p, k) => ps[i + k].n === p) ? partes.length : 0;
}

function claveEn(
  ps: Palabra[],
  i: number,
  activo: boolean,
): { clave: Clave; largo: number } | null {
  if (activo) {
    for (const f of CLAVES_FIN) {
      const largo = coincide(ps, i, f);
      if (largo) return { clave: { tipo: 'fin' }, largo };
    }
    for (const c of CLAVES_SECCION) {
      const largo = coincide(ps, i, c.frase);
      if (largo) return { clave: { tipo: 'seccion', seccion: c.seccion }, largo };
    }
    return null;
  }
  return ps[i].n === CLAVE_INICIO ? { clave: { tipo: 'inicio' }, largo: 1 } : null;
}

/** Saca los signos que el reconocimiento pone alrededor de una palabra clave. */
function limpiarTramo(t: string): string {
  return t.replace(/^[\s,.;:]+/, '').replace(/[\s,;:]+$/, '');
}

/**
 * Suma una frase dictada al texto siguiendo el esquema. Devuelve el texto nuevo y
 * en qué estado quedó el esquema (para la próxima frase).
 */
export function dictarConEsquema(
  texto: string,
  frase: string,
  estado: EstadoEsquema,
): { texto: string; estado: EstadoEsquema } {
  const ps = palabras(frase);
  let actual = { ...estado };
  let tramo: string[] = [];
  const volcar = () => {
    const t = limpiarTramo(tramo.join(' '));
    tramo = [];
    if (!t) return;
    texto =
      actual.activo && actual.seccion
        ? sumarEnSeccion(texto, actual.seccion, t)
        : sumarFrase(texto, t);
  };
  for (let i = 0; i < ps.length;) {
    const hallada = claveEn(ps, i, actual.activo);
    if (!hallada) {
      tramo.push(ps[i].original);
      i++;
      continue;
    }
    volcar();
    const c = hallada.clave;
    if (c.tipo === 'inicio') actual = { activo: true, seccion: null };
    else if (c.tipo === 'fin') actual = { ...SIN_ESQUEMA };
    else actual = { activo: true, seccion: c.seccion };
    i += hallada.largo;
  }
  volcar();
  // Al nombrar una sección, su título aparece aunque todavía no se haya dicho nada.
  if (actual.activo && actual.seccion && actual.seccion !== estado.seccion) {
    texto = asegurarSeccion(texto, actual.seccion);
  }
  return { texto, estado: actual };
}

function esTitulo(renglon: string, titulo: string): boolean {
  return normalizar(renglon.trim().replace(/:$/, '')) === normalizar(titulo);
}

function esAlgunTitulo(renglon: string): boolean {
  return GUIA.some((g) => esTitulo(renglon, g));
}

/** Agrega el título de la sección al final si todavía no está. */
function asegurarSeccion(texto: string, titulo: TituloGuia): string {
  if (texto.split(/\r?\n/).some((r) => esTitulo(r, titulo))) return texto;
  const base = texto.trimEnd();
  return base ? `${base}\n\n${titulo}\n` : `${titulo}\n`;
}

/**
 * Suma la frase al final de la sección (debajo de su título y antes del próximo).
 * Si el título no está, lo agrega al final del texto.
 */
export function sumarEnSeccion(texto: string, titulo: TituloGuia, frase: string): string {
  const conTitulo = asegurarSeccion(texto, titulo);
  const renglones = conTitulo.split(/\r?\n/);
  const desde = renglones.findIndex((r) => esTitulo(r, titulo));
  let hasta = renglones.length;
  for (let i = desde + 1; i < renglones.length; i++) {
    if (esAlgunTitulo(renglones[i])) {
      hasta = i;
      break;
    }
  }
  const cuerpo = renglones
    .slice(desde + 1, hasta)
    .join('\n')
    .trim();
  const nuevo = sumarFrase(cuerpo, frase);
  const antes = renglones.slice(0, desde + 1);
  const despues = renglones.slice(hasta);
  return [...antes, nuevo, ...(despues.length ? ['', ...despues] : [''])].join('\n');
}

// ───────── Palabras destacadas ─────────

export interface Trozo {
  texto: string;
  destacada: boolean;
}

/**
 * Parte el texto en trozos para mostrar resaltadas las palabras de la lista del
 * centro (sin importar tildes ni mayúsculas; solo palabras o frases enteras).
 */
export function resaltar(texto: string, lista: readonly string[]): Trozo[] {
  const claves = lista.map((p) => normalizar(p.trim())).filter(Boolean);
  if (!claves.length || !texto) return [{ texto, destacada: false }];
  // Normalizar no cambia el largo (NFD + sacar marcas sí): se trabaja letra por letra.
  const plano = Array.from(texto)
    .map((ch) => normalizar(ch) || ch)
    .join('');
  if (plano.length !== texto.length) return [{ texto, destacada: false }];
  const marcas = new Array<boolean>(texto.length).fill(false);
  const letra = /[\p{L}\p{N}]/u;
  for (const c of claves) {
    let desde = plano.indexOf(c);
    while (desde >= 0) {
      const fin = desde + c.length;
      const bordeIzq = desde === 0 || !letra.test(plano[desde - 1]);
      const bordeDer = fin === plano.length || !letra.test(plano[fin]);
      if (bordeIzq && bordeDer) marcas.fill(true, desde, fin);
      desde = plano.indexOf(c, desde + 1);
    }
  }
  const trozos: Trozo[] = [];
  for (let i = 0; i < texto.length; i++) {
    const ultimo = trozos[trozos.length - 1];
    if (ultimo && ultimo.destacada === marcas[i]) ultimo.texto += texto[i];
    else trozos.push({ texto: texto[i], destacada: marcas[i] });
  }
  return trozos;
}

/** Palabras de la lista que aparecen en el texto (para mostrarlas al revisar). */
export function destacadasEn(texto: string, lista: readonly string[]): string[] {
  const vistas = new Set<string>();
  for (const t of resaltar(texto, lista)) {
    if (t.destacada) vistas.add(t.texto.trim());
  }
  return [...vistas];
}

/** Lista por defecto, si el centro no cargó la suya (la misma que trae la base). */
export const PALABRAS_DESTACADAS_INICIALES = [
  'riesgo',
  'urgente',
  'derivación',
  'medicación',
  'ansiedad',
  'angustia',
  'avance',
  'retroceso',
];
