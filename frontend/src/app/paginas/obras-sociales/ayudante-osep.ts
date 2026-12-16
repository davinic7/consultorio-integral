import { Injectable, signal } from '@angular/core';
import type { SesionCarga } from '../../core/api/modelos';

/** Lo que recibe el ayudante de carga por cada sesión: solo lo que se escribe en OSEP. */
export interface SesionParaAyudante {
  id: string;
  apellido: string;
  nombre: string;
  afiliado: string;
  dni: string;
  /** DD/MM/AAAA, la fecha a declarar. */
  fecha: string;
  token: string;
  autorizacion: string;
  profesional: string;
  obraSocial: string;
}

/** "AAAA-MM-DD" → "DD/MM/AAAA". */
function dmyCompleta(f: string): string {
  const [a, m, d] = f.slice(0, 10).split('-');
  return `${d}/${m}/${a}`;
}

export function paraAyudante(s: SesionCarga, obraSocial: string): SesionParaAyudante {
  return {
    id: s.prestacionId,
    apellido: s.paciente.apellido,
    nombre: s.paciente.nombre,
    afiliado: s.paciente.nroAfiliado ?? '',
    dni: s.paciente.dni ?? '',
    fecha: dmyCompleta(s.fecha),
    token: s.token ?? '',
    autorizacion: s.orden?.numero ?? '',
    profesional: [s.profesional.nombre, s.profesional.apellido].filter(Boolean).join(' '),
    obraSocial,
  };
}

/** Sesiones que se pueden pasar: sin cargar y sin nada que bloquee la carga. */
export function listasParaAyudante(sesiones: SesionCarga[]): SesionCarga[] {
  return sesiones.filter(
    (s) => s.estadoCarga === 'pendiente' && !s.avisos.some((a) => a.nivel === 'bloquea'),
  );
}

const ESPERA_MS = 3000;

/**
 * Puente con la extensión "Ayudante de carga OSEP" (carpeta ayudante-osep del repositorio).
 * La extensión marca la página al instalarse; las sesiones se le pasan por mensaje dentro
 * del mismo navegador. No sale nada a internet: la extensión las guarda en la memoria del
 * navegador y completa los campos de OSEP cuando el profesional se lo pide.
 */
@Injectable({ providedIn: 'root' })
export class AyudanteOsep {
  readonly instalado = signal(Boolean(document.documentElement.dataset['ayudanteOsep']));

  /** Pasa las sesiones. Devuelve cuántas recibió el ayudante (0 si no contestó). */
  pasar(sesiones: SesionParaAyudante[]): Promise<number> {
    if (!sesiones.length) return Promise.resolve(0);
    return new Promise((resolver) => {
      const fin = (n: number) => {
        clearTimeout(reloj);
        window.removeEventListener('message', escuchar);
        resolver(n);
      };
      const escuchar = (e: MessageEvent) => {
        if (e.source !== window || e.origin !== location.origin) return;
        const d = e.data as { origen?: string; tipo?: string; ok?: boolean; cantidad?: number };
        if (d?.origen !== 'ayudante-osep' || d.tipo !== 'recibido') return;
        fin(d.ok ? (d.cantidad ?? 0) : 0);
      };
      const reloj = setTimeout(() => fin(0), ESPERA_MS);
      window.addEventListener('message', escuchar);
      window.postMessage(
        { origen: 'centro-integral', tipo: 'cola-osep', version: 1, sesiones },
        location.origin,
      );
    });
  }
}
