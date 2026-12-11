/**
 * Lectura de fotos de obras sociales (decisiones.md §28): la orden autorizada de
 * OSEP ("Comprobante Autorización") y la captura del token de la credencial
 * virtual. El texto lo saca el OCR en el navegador; acá se interpreta con reglas
 * tolerantes, portadas del sistema anterior. Todo lo leído es una propuesta que
 * la persona revisa antes de guardar.
 */

export interface PacienteParaLeer {
  id: string;
  dni: string | null;
  nroAfiliado: string | null;
}

export interface LecturaOrden {
  /** Parece una orden (dice comprobante, autorización u OSEP). */
  esOrden: boolean;
  pacienteId: string | null;
  /** Cómo se reconoció al paciente. */
  por: 'dni' | 'dni_aproximado' | 'afiliado' | null;
  /** N.º de comprobante (el de autorización que se carga). Vacío: no se leyó. */
  numero: string;
  /** Fecha de emisión (AAAA-MM-DD). Vacía: no se leyó. */
  fechaEmision: string;
  vence: string;
  /** No se leyó el vencimiento: se calculó un mes después de la emisión. */
  venceEstimado: boolean;
  /** Código de práctica (ej. 33-020200-01). */
  codigo: string;
  sesiones: number | null;
  /** El DNI tal como se leyó, para no confundirlo con el comprobante. */
  dniLeido: string;
}

const iso = (d: number, m: number, a: number) =>
  `${a}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const valida = (d: number, m: number, a: number) =>
  d >= 1 && d <= 31 && m >= 1 && m <= 12 && a >= 2020 && a <= 2099;
const sumarDiasIso = (f: string, n: number) => {
  const [a, m, d] = f.split('-').map(Number);
  return new Date(Date.UTC(a!, m! - 1, d! + n)).toISOString().slice(0, 10);
};
const unMesDespues = (f: string) => {
  const [a, m, d] = f.split('-').map(Number);
  return new Date(Date.UTC(a!, m!, d!)).toISOString().slice(0, 10);
};
const diasEntre = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 86_400_000;
export const digitos = (s: string | null | undefined) => (s ?? '').replace(/\D/g, '');

/** El OCR cambió, agregó o perdió un dígito. */
function unaDiferencia(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  if (a.length === b.length) return [...a].filter((c, i) => c !== b[i]).length <= 1;
  const [largo, corto] = a.length > b.length ? [a, b] : [b, a];
  for (let i = 0; i < largo.length; i++) {
    if (largo.slice(0, i) + largo.slice(i + 1) === corto) return true;
  }
  return false;
}

/**
 * Saca los datos de la orden del texto leído. `hoy` (AAAA-MM-DD) acota las fechas
 * posibles: no futuras (una semana de margen) y de menos de un año.
 */
export function leerOrden(texto: string, pacientes: PacienteParaLeer[], hoy: string): LecturaOrden {
  const t = texto.replace(/(?<=\d)[Oo]|[Oo](?=\d)/g, '0');
  const esOrden = /COMPROBANTE|AUTORIZACI|OSEP/i.test(t);

  const tope = sumarDiasIso(hoy, 7);
  const piso = sumarDiasIso(hoy, -365);
  const posible = (f: string) => f >= piso && f <= tope;
  const fechas: string[] = [];
  for (const m of t.matchAll(/(\d{1,2})\s*\/\s*(\d{1,2})\s*\/\s*(\d{4})/g)) {
    const [d, mm, a] = [+m[1]!, +m[2]!, +m[3]!];
    if (valida(d, mm, a)) fechas.push(iso(d, mm, a));
  }
  const conHora = [
    ...t.matchAll(/(\d{1,2})\s*\/\s*(\d{1,2})\s*\/\s*(\d{4})\s+\d{1,2}\s*:\s*\d{2}/g),
  ]
    .filter((m) => valida(+m[1]!, +m[2]!, +m[3]!))
    .map((m) => iso(+m[1]!, +m[2]!, +m[3]!))
    .filter(posible)
    .sort();
  const votos = new Map<string, number>();
  for (const f of fechas.filter(posible)) votos.set(f, (votos.get(f) ?? 0) + 1);
  const ordenadas = [...votos.keys()].sort();
  // Emisión: la de solicitud, que es la más vieja y la que más se repite.
  const masVotada = [...ordenadas].sort(
    (a, b) => votos.get(b)! - votos.get(a)! || a.localeCompare(b),
  )[0];
  const fechaEmision =
    (conHora.length && votos.get(conHora[0]!)! >= (votos.get(masVotada ?? '') ?? 0)
      ? conHora[0]
      : null) ??
    masVotada ??
    '';
  // Vencimiento: posterior a la emisión, dentro de ~45 días (puede ser futura); si
  // no, un mes después.
  const venc = [...new Set(fechas)]
    .sort()
    .filter((f) => fechaEmision && f > fechaEmision && diasEntre(fechaEmision, f) <= 45)
    .pop();
  const vence = venc ?? (fechaEmision ? unMesDespues(fechaEmision) : '');

  const cod = t.match(/(?<!\d)(\d{2})\s*[-.]\s*(\d{6})\s*[-.]\s*(\d{2})(?!\d)/);
  const codigo = cod ? `${cod[1]}-${cod[2]}-${cod[3]}` : '';
  const sesiones =
    [...t.matchAll(/(?<![\d$.,])(\d{1,2})[.,]00(?![\d.,])/g)]
      .map((m) => +m[1]!)
      .find((n) => n >= 1 && n <= 30) ?? null;

  // Números largos: comprobante y DNI (sin el código de práctica leído sin guiones).
  const digCodigo =
    [...t.matchAll(/(?<!\d)\d{2}\s*[-.]\s*\d{6}\s*[-.]?\s*\d{2}(?!\d)/g)]
      .map((m) => digitos(m[0]))
      .join(' ') +
    ' ' +
    digitos(codigo);
  const largos = [...new Set([...t.matchAll(/(?<!\d)\d{7,9}(?!\d)/g)].map((m) => m[0]))].filter(
    (n) => !digCodigo.includes(n),
  );

  let paciente = pacientes.find((p) => digitos(p.dni) && largos.includes(digitos(p.dni)));
  let por: LecturaOrden['por'] = paciente ? 'dni' : null;
  let dniLeido = paciente ? digitos(paciente.dni) : '';
  if (!paciente) {
    const candidatos: [PacienteParaLeer, string][] = [];
    for (const p of pacientes) {
      const d = digitos(p.dni);
      const n = d && largos.find((x) => unaDiferencia(x, d));
      if (n) candidatos.push([p, n]);
    }
    if (candidatos.length === 1) {
      [paciente, dniLeido] = candidatos[0]!;
      por = 'dni_aproximado';
    }
  }
  if (!paciente) {
    // Por el n.º de afiliado (la parte del medio, 6 dígitos), si es de uno solo.
    const seis = [...t.matchAll(/(?<!\d)\d{5,6}(?!\d)/g)].map((m) => m[0].padStart(6, '0'));
    const candidatos = pacientes.filter((p) => {
      const m = digitos(p.nroAfiliado).match(/^\d{2}(\d{6})\d{2}$/);
      return m && seis.includes(m[1]!);
    });
    if (candidatos.length === 1) {
      paciente = candidatos[0];
      por = 'afiliado';
    }
  }
  const numero =
    largos.find((n) => n !== dniLeido && n.length === 8) ??
    largos.find((n) => n !== dniLeido) ??
    '';
  return {
    esOrden,
    pacienteId: paciente?.id ?? null,
    por,
    numero,
    fechaEmision,
    vence,
    venceEstimado: !venc && !!fechaEmision,
    codigo,
    sesiones,
    dniLeido,
  };
}

export interface PalabraLeida {
  text: string;
  bbox: { y0: number; y1: number };
}

export interface LecturaToken {
  token: string;
  afiliado: string;
  dni: string;
  nombre: string;
}

/**
 * Saca token, afiliado, DNI y nombre de la captura de la credencial virtual. El
 * token son 6 caracteres hexadecimales (ej. 9BF208) y es el texto más grande:
 * se descartan los números del afiliado, del DNI y de la fecha de nacimiento.
 */
export function leerToken(texto: string, palabras: PalabraLeida[]): LecturaToken {
  const af = texto.match(/(\d{2})\s*-\s*(\d{4,8})\s*-\s*(\d{2})/);
  const dni = texto.match(/Documento\D{0,4}(\d[\d.]{6,10})/i);
  const nom = texto.match(/Nombre\s+([^\n]+?)(\s+segundos)?\s*$/im);
  const dniTxt = dni ? digitos(dni[1]) : '';
  const otros = `${af?.[0] ?? ''} ${dniTxt} ${digitos(texto.match(/\d{2}\/\d{2}\/\d{4}/)?.[0])}`;
  const candidatos = palabras
    .map((w) => ({
      t: w.text
        .replace(/[^0-9A-Za-z]/g, '')
        .toUpperCase()
        .replace(/O/g, '0'),
      h: w.bbox.y1 - w.bbox.y0,
    }))
    .filter((w) => /^[0-9A-F]{6}$/.test(w.t) && !(/^\d+$/.test(w.t) && otros.includes(w.t)))
    .sort((a, b) => b.h - a.h);
  return {
    token: candidatos[0]?.t ?? '',
    afiliado: af ? `${af[1]}-${af[2]}-${af[3]}` : '',
    dni: dniTxt,
    nombre: nom ? nom[1]!.replace(/;/g, ',').trim() : '',
  };
}

export interface SesionParaToken {
  prestacionId: string;
  fecha: string;
  pacienteId: string;
  token: string | null;
  /** El paciente no usa token (por edad): no se le asigna. */
  sinToken: boolean;
  estadoCarga: string;
}

export type EstadoCaptura = 'ok' | 'duplicado' | 'sin_paciente' | 'sin_sesion' | 'invalido';

export interface CapturaParaUbicar {
  token: string;
  afiliado?: string | null;
  dni?: string | null;
  /** Elegido a mano. */
  pacienteId?: string | null;
  /** Sesión elegida a mano. */
  prestacionId?: string | null;
}

export interface CapturaUbicada {
  token: string;
  pacienteId: string | null;
  por: 'manual' | 'afiliado' | 'dni' | null;
  prestacionId: string | null;
  fecha: string | null;
  estado: EstadoCaptura;
}

export const limpiarToken = (t: string | null | undefined) =>
  (t ?? '').replace(/[^0-9A-Za-z]/g, '').toUpperCase();

/**
 * Ubica cada captura en una sesión: busca al paciente por n.º de afiliado (solo
 * dígitos), si no por DNI, y le da el token a su primera sesión del mes sin token
 * y sin cargar. Las capturas llegan de la más vieja a la más nueva. Un token que
 * el paciente ya tiene se marca repetido. Igual que el emparejamiento del servidor
 * para tokens pegados como texto (presentacion-reglas.ts).
 */
export function ubicarCapturas(
  capturas: CapturaParaUbicar[],
  pacientes: PacienteParaLeer[],
  sesiones: SesionParaToken[],
): CapturaUbicada[] {
  const porAfiliado = new Map<string, string>();
  const porDni = new Map<string, string>();
  for (const p of pacientes) {
    if (digitos(p.nroAfiliado)) porAfiliado.set(digitos(p.nroAfiliado), p.id);
    if (digitos(p.dni)) porDni.set(digitos(p.dni), p.id);
  }
  const ids = new Set(pacientes.map((p) => p.id));
  const usados = new Map<string, Set<string>>();
  for (const s of sesiones) {
    if (!s.token) continue;
    const u = usados.get(s.pacienteId) ?? new Set<string>();
    u.add(limpiarToken(s.token));
    usados.set(s.pacienteId, u);
  }
  // Las elegidas a mano no se le ofrecen a otra captura.
  const tomadas = new Set(capturas.map((c) => c.prestacionId).filter(Boolean));
  const libres = new Map<string, SesionParaToken[]>();
  for (const s of [...sesiones].sort((a, b) => a.fecha.localeCompare(b.fecha))) {
    if (s.token || s.sinToken || s.estadoCarga === 'cargada' || tomadas.has(s.prestacionId))
      continue;
    libres.set(s.pacienteId, [...(libres.get(s.pacienteId) ?? []), s]);
  }
  const porId = new Map(sesiones.map((s) => [s.prestacionId, s]));

  return capturas.map((c) => {
    const token = limpiarToken(c.token);
    let pacienteId = c.pacienteId ?? null;
    let por: CapturaUbicada['por'] = pacienteId ? 'manual' : null;
    const manual = c.prestacionId ? porId.get(c.prestacionId) : undefined;
    if (manual) {
      pacienteId = manual.pacienteId;
      por = 'manual';
    }
    if (!pacienteId && porAfiliado.has(digitos(c.afiliado))) {
      pacienteId = porAfiliado.get(digitos(c.afiliado))!;
      por = 'afiliado';
    }
    if (!pacienteId && porDni.has(digitos(c.dni))) {
      pacienteId = porDni.get(digitos(c.dni))!;
      por = 'dni';
    }
    const r: CapturaUbicada = {
      token,
      pacienteId,
      por,
      prestacionId: null,
      fecha: null,
      estado: 'ok',
    };
    if (!/^[0-9A-Z]{4,12}$/.test(token)) return { ...r, estado: 'invalido' };
    if (!pacienteId || !ids.has(pacienteId)) return { ...r, estado: 'sin_paciente' };
    const suyos = usados.get(pacienteId) ?? new Set<string>();
    usados.set(pacienteId, suyos);
    if (suyos.has(token)) return { ...r, estado: 'duplicado' };
    suyos.add(token);
    const sesion = manual ?? libres.get(pacienteId)?.shift();
    if (!sesion) return { ...r, estado: 'sin_sesion' };
    return { ...r, prestacionId: sesion.prestacionId, fecha: sesion.fecha };
  });
}
