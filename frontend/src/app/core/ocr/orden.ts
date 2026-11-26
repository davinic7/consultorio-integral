/**
 * Datos de una orden de obra social a partir del texto leído de una foto
 * (portado de referencia-php/public/assets/orden-ocr.js, pensado para el
 * «Comprobante de autorización» de OSEP). Las reglas son tolerantes a los errores
 * del lector: lo que devuelve siempre lo revisa una persona antes de guardar.
 */

export interface OrdenLeida {
  /** Parece una orden (dice «comprobante», «autorización» u «orden»). */
  esOrden: boolean;
  numero: string;
  /** AAAA-MM-DD */
  fechaEmision: string;
  /** AAAA-MM-DD */
  vence: string;
  /** El vencimiento no se leyó: es un mes después de la emisión. */
  venceEstimado: boolean;
  sesiones: number | null;
  /** Código de práctica (NN-NNNNNN-NN), si se leyó. */
  codigo: string;
  /** El DNI o el n.º de afiliado del paciente aparecen en la orden (null: no se sabe). */
  esDelPaciente: boolean | null;
}

export interface PacienteOrden {
  dni: string | null;
  nroAfiliado: string | null;
}

const iso = (d: number, m: number, a: number) =>
  `${a}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const fechaValida = (d: number, m: number, a: number) =>
  d >= 1 && d <= 31 && m >= 1 && m <= 12 && a >= 2020 && a <= 2099;
const unMesDespues = (f: string) => {
  const [a, m, d] = f.split('-').map(Number);
  return new Date(Date.UTC(a, m, d)).toISOString().slice(0, 10);
};
const diasEntre = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 86_400_000;
const digitos = (s: string | null | undefined) => String(s ?? '').replace(/\D/g, '');

/** Difieren en a lo sumo un dígito cambiado, agregado o perdido (errores típicos del lector). */
export function difierenEnUno(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  if (a.length === b.length) return [...a].filter((c, i) => c !== b[i]).length <= 1;
  const [largo, corto] = a.length > b.length ? [a, b] : [b, a];
  for (let i = 0; i < largo.length; i++) {
    if (largo.slice(0, i) + largo.slice(i + 1) === corto) return true;
  }
  return false;
}

/**
 * @param hoy AAAA-MM-DD: descarta fechas imposibles (futuras o de hace más de un año).
 */
export function leerOrden(texto: string, paciente: PacienteOrden, hoy: string): OrdenLeida {
  // El lector confunde la O con el cero entre números.
  const t = texto.replace(/(?<=\d)[Oo]|[Oo](?=\d)/g, '0');
  const esOrden = /COMPROBANTE|AUTORIZACI|ORDEN|OSEP/i.test(t);

  const hoyMs = Date.parse(hoy);
  const tope = new Date(hoyMs + 7 * 86_400_000).toISOString().slice(0, 10);
  const piso = new Date(hoyMs - 365 * 86_400_000).toISOString().slice(0, 10);
  const posible = (f: string) => f >= piso && f <= tope;
  const fechas: string[] = [];
  for (const m of t.matchAll(/(\d{1,2})\s*\/\s*(\d{1,2})\s*\/\s*(\d{4})/g)) {
    const [d, mm, a] = [+m[1], +m[2], +m[3]];
    if (fechaValida(d, mm, a)) fechas.push(iso(d, mm, a));
  }
  const conHora = [
    ...t.matchAll(/(\d{1,2})\s*\/\s*(\d{1,2})\s*\/\s*(\d{4})\s+\d{1,2}\s*:\s*\d{2}/g),
  ]
    .filter((m) => fechaValida(+m[1], +m[2], +m[3]))
    .map((m) => iso(+m[1], +m[2], +m[3]))
    .filter(posible)
    .sort();
  const votos = new Map<string, number>();
  for (const f of fechas.filter(posible)) votos.set(f, (votos.get(f) ?? 0) + 1);
  const ordenadas = [...votos.keys()].sort();
  // Emisión: la fecha que más se repite (la de solicitud es la misma); ante un empate, la más vieja.
  const masVotada = [...ordenadas].sort(
    (a, b) => votos.get(b)! - votos.get(a)! || a.localeCompare(b),
  )[0];
  const fechaEmision =
    (conHora.length && (votos.get(conHora[0]) ?? 0) >= (votos.get(masVotada) ?? 0)
      ? conHora[0]
      : null) ||
    masVotada ||
    '';
  // Vencimiento: una fecha posterior dentro de ~45 días; si no se leyó, un mes después.
  const venceLeido = ordenadas
    .filter((f) => fechaEmision && f > fechaEmision && diasEntre(fechaEmision, f) <= 45)
    .pop();
  const vence = venceLeido || (fechaEmision ? unMesDespues(fechaEmision) : '');

  // Código de práctica: NN-NNNNNN-NN que no sea el n.º de afiliado (tiene la misma forma).
  const digAfiliado = digitos(paciente.nroAfiliado);
  const cod = [...t.matchAll(/(?<!\d)(\d{2})\s*[-.]\s*(\d{6})\s*[-.]\s*(\d{2})(?!\d)/g)].find(
    (m) => !digAfiliado || m[1] + m[2] + m[3] !== digAfiliado,
  );
  const codigo = cod ? `${cod[1]}-${cod[2]}-${cod[3]}` : '';
  const sesiones =
    [...t.matchAll(/(?<![\d$.,])(\d{1,2})[.,]00(?![\d.,])/g)]
      .map((m) => +m[1])
      .find((n) => n >= 1 && n <= 30) ?? null;

  // Números largos: el n.º de orden y el DNI (sin los que son el código de práctica).
  const digCodigo =
    [...t.matchAll(/(?<!\d)\d{2}\s*[-.]\s*\d{6}\s*[-.]?\s*\d{2}(?!\d)/g)]
      .map((m) => digitos(m[0]))
      .join(' ') +
    ' ' +
    digitos(codigo);
  const largos = [...new Set([...t.matchAll(/(?<!\d)\d{7,9}(?!\d)/g)].map((m) => m[0]))].filter(
    (n) => !digCodigo.includes(n),
  );

  const dni = digitos(paciente.dni);
  const dniLeido = dni ? largos.find((n) => n === dni || difierenEnUno(n, dni)) : undefined;
  const afiliado = digAfiliado.match(/^\d{2}(\d{6})\d{2}$/)?.[1];
  const conAfiliado =
    !!afiliado &&
    [...t.matchAll(/(?<!\d)\d{5,6}(?!\d)/g)].some((m) => m[0].padStart(6, '0') === afiliado);
  const esDelPaciente = dniLeido || conAfiliado ? true : dni && largos.length > 1 ? false : null;

  const numero =
    largos.find((n) => n !== dniLeido && n.length === 8) ||
    largos.find((n) => n !== dniLeido) ||
    '';
  return {
    esOrden,
    numero,
    fechaEmision,
    vence,
    venceEstimado: !venceLeido && !!fechaEmision,
    sesiones,
    codigo,
    esDelPaciente,
  };
}
