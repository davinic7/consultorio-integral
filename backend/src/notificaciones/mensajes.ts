import { TipoAviso } from '../generated/prisma/client.js';

/**
 * Textos de los avisos al celular (decisiones.md §31). Se ven en la pantalla
 * bloqueada, así que por defecto no llevan el nombre del paciente: solo si la
 * persona lo pide en sus preferencias, y aun así abreviado ("Juan P.").
 */
export interface AvisoCelular {
  titulo: string;
  cuerpo: string;
  /** Pantalla de la app que se abre al tocar el aviso (siempre una ruta propia). */
  url: string;
  /** Avisos con la misma etiqueta se reemplazan en el celular en vez de apilarse. */
  etiqueta: string;
}

export function nombreCorto(nombre: string, apellido: string): string {
  const inicial = apellido.trim().charAt(0).toUpperCase();
  const primero = nombre.trim().split(/\s+/)[0] ?? '';
  return inicial ? `${primero} ${inicial}.` : primero;
}

function enMinutos(min: number): string {
  if (min <= 1) return 'Ya empieza';
  if (min < 60) return `En ${min} minutos`;
  const h = Math.floor(min / 60);
  const resto = min % 60;
  const horas = h === 1 ? '1 hora' : `${h} horas`;
  return resto ? `En ${horas} y ${resto} min` : `En ${horas}`;
}

export function avisoProximaConsulta(datos: {
  turnoId: string;
  hora: string;
  minutosQueFaltan: number;
  lugar: string | null;
  paciente: string | null;
}): AvisoCelular {
  const partes = [enMinutos(datos.minutosQueFaltan)];
  if (datos.paciente) partes[0] += ` con ${datos.paciente}`;
  if (datos.lugar) partes.push(datos.lugar);
  return {
    titulo: `Consulta a las ${datos.hora}`,
    cuerpo: partes.join(' · '),
    url: '/asistencia',
    etiqueta: `consulta-${datos.turnoId}`,
  };
}

export function avisoResumenDelDia(
  fecha: string,
  consultas: { hora: string; paciente: string | null }[],
): AvisoCelular {
  const n = consultas.length;
  const titulo = n === 1 ? 'Hoy tenés 1 consulta' : `Hoy tenés ${n} consultas`;
  let cuerpo: string;
  if (consultas.some((c) => c.paciente)) {
    cuerpo = consultas
      .map((c) => (c.paciente ? `${c.hora} ${c.paciente}` : c.hora))
      .join(' · ');
  } else if (n === 1) {
    cuerpo = `A las ${consultas[0].hora}.`;
  } else {
    cuerpo = `La primera a las ${consultas[0].hora} y la última a las ${consultas[n - 1].hora}.`;
  }
  return {
    titulo,
    cuerpo: recortar(cuerpo),
    url: '/asistencia',
    etiqueta: `resumen-${fecha}`,
  };
}

const TITULO_CAMPANA: Record<TipoAviso, string> = {
  [TipoAviso.turno_creado]: 'Turno nuevo en tu agenda',
  [TipoAviso.turno_movido]: 'Cambio en tu agenda',
  [TipoAviso.turno_cancelado]: 'Turno cancelado',
  [TipoAviso.cud_por_vencer]: 'Un CUD está por vencer',
  [TipoAviso.cud_vencido]: 'Un CUD venció',
};

/** Aviso de la campana. Sin nombres, el texto completo queda solo dentro de la app. */
export function avisoDeCampana(
  aviso: { id: string; tipo: TipoAviso; mensaje: string },
  mostrarDetalle: boolean,
): AvisoCelular {
  return {
    titulo: TITULO_CAMPANA[aviso.tipo] ?? 'Aviso nuevo',
    cuerpo: mostrarDetalle
      ? recortar(aviso.mensaje)
      : 'Abrí Avisos para ver el detalle.',
    url: '/avisos',
    etiqueta: `aviso-${aviso.id}`,
  };
}

export function avisoDePrueba(): AvisoCelular {
  return {
    titulo: 'Avisos activados',
    cuerpo: 'Así vas a ver los avisos de Centro Integral en este equipo.',
    url: '/avisos',
    etiqueta: 'prueba',
  };
}

function recortar(texto: string, max = 240): string {
  return texto.length > max ? `${texto.slice(0, max - 1)}…` : texto;
}

/** "Android · Chrome", "iPhone · Safari"… a partir del user agent, para la lista de equipos. */
export function nombreDispositivo(
  userAgent: string | undefined,
): string | null {
  if (!userAgent) return null;
  const ua = userAgent;
  const sistema = /iPhone/.test(ua)
    ? 'iPhone'
    : /iPad/.test(ua)
      ? 'iPad'
      : /Android/.test(ua)
        ? 'Android'
        : /Windows/.test(ua)
          ? 'Windows'
          : /Mac OS X|Macintosh/.test(ua)
            ? 'Mac'
            : /Linux/.test(ua)
              ? 'Linux'
              : null;
  const navegador = /SamsungBrowser/.test(ua)
    ? 'Samsung Internet'
    : /Edg\//.test(ua)
      ? 'Edge'
      : /OPR\//.test(ua)
        ? 'Opera'
        : /Firefox|FxiOS/.test(ua)
          ? 'Firefox'
          : /Chrome|CriOS/.test(ua)
            ? 'Chrome'
            : /Safari/.test(ua)
              ? 'Safari'
              : null;
  const partes = [sistema, navegador].filter(Boolean);
  return partes.length ? partes.join(' · ') : null;
}
