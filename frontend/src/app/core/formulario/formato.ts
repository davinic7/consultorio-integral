/**
 * Formatos de carga: cómo se ve un dato mientras se escribe y qué valor llega al
 * formulario. Son funciones puras; la directiva `appFormato` las usa en los campos.
 *
 * - CUIT: 20-12345678-3 (al formulario: solo los 11 dígitos).
 * - DNI: 12.345.678 (al formulario: solo dígitos).
 * - Teléfono: 383 412-3456 / 11 4123-4567 (al formulario: el texto formateado, el
 *   backend lo guarda como texto libre y WhatsApp toma solo los dígitos).
 * - Monto: 12.500,50 (al formulario: el número 12500.5, o null si está vacío).
 */

export type TipoFormato = 'cuit' | 'dni' | 'telefono' | 'monto';

export const soloDigitos = (s: string | null | undefined): string => (s ?? '').replace(/\D/g, '');

/** Puntos de miles sobre una tira de dígitos: "1234567" → "1.234.567". */
function miles(d: string): string {
  return d.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

export function formatearCuit(texto: string): string {
  const d = soloDigitos(texto).slice(0, 11);
  if (d.length <= 2) return d;
  if (d.length <= 10) return `${d.slice(0, 2)}-${d.slice(2)}`;
  return `${d.slice(0, 2)}-${d.slice(2, 10)}-${d.slice(10)}`;
}

/** Dígito verificador del CUIT/CUIL (módulo 11). */
export function cuitValido(texto: string | null | undefined): boolean {
  const d = soloDigitos(texto);
  if (d.length !== 11) return false;
  const pesos = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  const suma = pesos.reduce((s, p, i) => s + p * Number(d[i]), 0);
  let dv = 11 - (suma % 11);
  if (dv === 11) dv = 0;
  if (dv === 10) dv = 9;
  return dv === Number(d[10]);
}

export function formatearDni(texto: string): string {
  return miles(
    soloDigitos(texto)
      .replace(/^0+(?=\d)/, '')
      .slice(0, 10),
  );
}

/**
 * Teléfono argentino, para leerlo de un vistazo. Respeta un "+" inicial y no
 * corta números largos o raros: si no reconoce la forma, agrupa de a bloques.
 * Código de área: 11 (AMBA) de 2 dígitos; el resto se muestra con 3 (383, 351…).
 */
export function formatearTelefono(texto: string): string {
  const conMas = texto.trimStart().startsWith('+');
  let d = soloDigitos(texto).slice(0, 15);
  if (!d) return conMas ? '+' : '';
  let prefijo = '';
  if (conMas || d.startsWith('54')) {
    if (d.startsWith('549')) {
      prefijo = '+54 9 ';
      d = d.slice(3);
    } else if (d.startsWith('54')) {
      prefijo = '+54 ';
      d = d.slice(2);
    } else {
      return `+${d}`;
    }
  }
  if (!d) return prefijo.trimEnd();
  // Número de abonado: 412-3456 (y 4123-4567 si tiene 8). Estable mientras se escribe.
  const abonado = (n: string): string => {
    if (n.length <= 4) return n;
    if (n.length === 8) return `${n.slice(0, 4)}-${n.slice(4)}`;
    return `${n.slice(0, 3)}-${n.slice(3)}`;
  };
  const con15 = (n: string): string =>
    n.startsWith('15') && n.length > 2 ? `15 ${abonado(n.slice(2))}` : abonado(n);
  // Sin prefijo, un número que no empieza con 1, 2 o 3 es local (sin código de área).
  if (!prefijo && /^[4-9]/.test(d)) return abonado(d);
  if (!prefijo && d.startsWith('15')) return con15(d);
  const area = d.startsWith('11') ? 2 : 3;
  if (d.length <= area) return prefijo + d;
  return `${prefijo}${d.slice(0, area)} ${con15(d.slice(area))}`;
}

/**
 * Monto en pesos al estilo argentino: puntos de miles, coma decimal, hasta dos
 * decimales. Mientras se escribe se respeta la coma final ("12,") y los ceros
 * decimales ("12,50").
 */
export function formatearMonto(texto: string): string {
  const limpio = texto.replace(/[^\d,]/g, '');
  const coma = limpio.indexOf(',');
  const entero = (coma === -1 ? limpio : limpio.slice(0, coma))
    .replace(/^0+(?=\d)/, '')
    .slice(0, 12);
  if (coma === -1) return miles(entero);
  const decimales = limpio
    .slice(coma + 1)
    .replace(/,/g, '')
    .slice(0, 2);
  return `${miles(entero || '0')},${decimales}`;
}

/** "12.500,5" → 12500.5; vacío → null. */
export function leerMonto(texto: string): number | null {
  const f = formatearMonto(texto);
  if (!f) return null;
  const n = Number(f.replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

/** 12500.5 → "12.500,50"; los enteros quedan sin decimales ("12.500"). */
export function mostrarMonto(valor: number | string | null | undefined): string {
  if (valor === null || valor === undefined || valor === '') return '';
  const n = typeof valor === 'number' ? valor : Number(valor);
  if (!Number.isFinite(n)) return '';
  const [entero, dec] = Math.abs(n).toFixed(2).split('.');
  const signo = n < 0 ? '-' : '';
  return `${signo}${miles(entero)}${dec === '00' ? '' : ',' + dec}`;
}

export function formatear(tipo: TipoFormato, texto: string): string {
  switch (tipo) {
    case 'cuit':
      return formatearCuit(texto);
    case 'dni':
      return formatearDni(texto);
    case 'telefono':
      return formatearTelefono(texto);
    case 'monto':
      return formatearMonto(texto);
  }
}

/** Valor que recibe el formulario a partir de lo que se ve en el campo. */
export function valorDe(tipo: TipoFormato, visible: string): string | number | null {
  switch (tipo) {
    case 'cuit':
    case 'dni':
      return soloDigitos(visible);
    case 'telefono':
      return visible.trim();
    case 'monto':
      return leerMonto(visible);
  }
}

/** Texto que se muestra a partir del valor del formulario. */
export function visibleDe(tipo: TipoFormato, valor: unknown): string {
  if (valor === null || valor === undefined) return '';
  if (tipo === 'monto') return mostrarMonto(valor as number | string);
  return formatear(tipo, String(valor));
}

/** Dígitos (y la coma en montos): lo que escribe la persona; el resto son separadores. */
export function esSignificativo(c: string, tipo: TipoFormato): boolean {
  return tipo === 'monto' ? /[\d,]/.test(c) : /\d/.test(c);
}

/**
 * Cuántos caracteres significativos hay antes de una posición: sirve para dejar el
 * cursor en el mismo lugar después de formatear.
 */
export function significativosAntes(texto: string, pos: number, tipo: TipoFormato): number {
  let n = 0;
  for (let i = 0; i < pos && i < texto.length; i++) if (esSignificativo(texto[i], tipo)) n++;
  return n;
}

/** Posición en el texto formateado que deja `n` caracteres significativos antes. */
export function posicionTras(texto: string, n: number, tipo: TipoFormato): number {
  if (n <= 0) return texto.startsWith('+') ? 1 : 0;
  let vistos = 0;
  for (let i = 0; i < texto.length; i++) {
    if (esSignificativo(texto[i], tipo)) vistos++;
    if (vistos === n) return i + 1;
  }
  return texto.length;
}
