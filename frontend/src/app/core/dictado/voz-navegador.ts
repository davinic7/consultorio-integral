import { inject, Injectable, InjectionToken, signal } from '@angular/core';

/**
 * Dictado con el reconocimiento de voz del navegador (Web Speech API). Decisión del
 * responsable del proyecto (decisiones.md §19): Chrome manda el audio a Google y
 * Safari a Apple para pasarlo a texto. El texto llega acá y se suma al borrador
 * como si se hubiera escrito; el audio no pasa por nuestro servidor.
 *
 * Es uno de los motores del dictado: lo elige el servidor con DICTADO_MOTOR
 * (`navegador`). Para volver al servicio propio (Whisper) alcanza con cambiar esa
 * variable: la pantalla usa el motor que diga `GET /dictados/estado`.
 */

/** Lo mínimo del SpeechRecognition del navegador que usamos (no está en los tipos de TS). */
export interface ReconocimientoVoz {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: ResultadoVoz) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

export interface ResultadoVoz {
  resultIndex: number;
  results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
}

type CrearReconocimiento = () => ReconocimientoVoz;

/** Cómo se crea el reconocimiento; null si el navegador no lo tiene (ej. Firefox). */
export const RECONOCIMIENTO_DE_VOZ = new InjectionToken<CrearReconocimiento | null>(
  'RECONOCIMIENTO_DE_VOZ',
  {
    providedIn: 'root',
    factory: () => {
      if (typeof window === 'undefined') return null;
      const w = window as unknown as Record<string, unknown>;
      const Clase = (w['SpeechRecognition'] ?? w['webkitSpeechRecognition']) as
        (new () => ReconocimientoVoz) | undefined;
      return Clase ? () => new Clase() : null;
    },
  },
);

export type FaseVoz = 'inactivo' | 'escuchando';

/** Idioma del reconocimiento: castellano de Argentina. */
export const IDIOMA_VOZ = 'es-AR';

/** Error del navegador → mensaje para la pantalla. Null: no es un error para mostrar. */
export function mensajeErrorVoz(codigo: string): string | null {
  switch (codigo) {
    case 'no-speech':
    case 'aborted':
      return null;
    case 'not-allowed':
    case 'service-not-allowed':
      return 'El navegador no tiene permiso para usar el micrófono. Habilitalo en la configuración del sitio.';
    case 'audio-capture':
      return 'No se encontró un micrófono.';
    case 'network':
      return 'Sin conexión: el reconocimiento de voz del navegador necesita internet.';
    case 'language-not-supported':
      return 'Este navegador no reconoce voz en castellano.';
    default:
      return 'El navegador dejó de reconocer la voz. Probá de nuevo.';
  }
}

/** Errores después de los cuales no tiene sentido volver a escuchar solo. */
const ERRORES_FINALES = new Set([
  'not-allowed',
  'service-not-allowed',
  'audio-capture',
  'language-not-supported',
]);

@Injectable({ providedIn: 'root' })
export class VozNavegadorService {
  private readonly crear = inject(RECONOCIMIENTO_DE_VOZ);

  /** El navegador tiene reconocimiento de voz. */
  readonly soportado = this.crear !== null;
  readonly fase = signal<FaseVoz>('inactivo');
  /** Lo que se está escuchando y todavía no es definitivo. */
  readonly parcial = signal('');
  readonly error = signal<string | null>(null);

  private rec: ReconocimientoVoz | null = null;
  private alTexto: ((texto: string) => void) | null = null;
  /** La persona no pidió parar: si el navegador corta (silencio largo), se vuelve a escuchar. */
  private seguir = false;

  /** Empieza a escuchar; cada frase reconocida llega a `alTexto`. */
  empezar(alTexto: (texto: string) => void): void {
    if (!this.crear) return;
    this.detener();
    this.error.set(null);
    this.alTexto = alTexto;
    this.seguir = true;
    const rec = this.crear();
    rec.lang = IDIOMA_VOZ;
    rec.continuous = true;
    rec.interimResults = true;
    rec.onresult = (e) => this.alResultado(e);
    rec.onerror = (e) => this.alError(e.error);
    rec.onend = () => this.alTerminar(rec);
    this.rec = rec;
    try {
      rec.start();
      this.fase.set('escuchando');
    } catch {
      this.seguir = false;
      this.rec = null;
      this.error.set(mensajeErrorVoz(''));
    }
  }

  /** Deja de escuchar. Lo que ya se reconoció ya llegó. */
  detener(): void {
    this.seguir = false;
    const rec = this.rec;
    this.rec = null;
    this.alTexto = null;
    this.parcial.set('');
    this.fase.set('inactivo');
    if (rec) {
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      try {
        rec.stop();
      } catch {
        // Ya estaba parado.
      }
    }
  }

  private alResultado(e: ResultadoVoz): void {
    let parcial = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i];
      const texto = r[0].transcript;
      if (r.isFinal) {
        const limpio = texto.trim();
        if (limpio) this.alTexto?.(limpio);
      } else {
        parcial += texto;
      }
    }
    this.parcial.set(parcial.trim());
  }

  private alError(codigo: string): void {
    const mensaje = mensajeErrorVoz(codigo);
    if (mensaje) this.error.set(mensaje);
    if (ERRORES_FINALES.has(codigo) || codigo === 'network') this.seguir = false;
  }

  private alTerminar(rec: ReconocimientoVoz): void {
    if (this.rec !== rec) return;
    this.parcial.set('');
    if (this.seguir) {
      try {
        rec.start();
        return;
      } catch {
        // No se pudo volver a escuchar: queda parado.
      }
    }
    this.rec = null;
    this.seguir = false;
    this.fase.set('inactivo');
  }
}

/**
 * Suma una frase dictada al final del texto, como si se siguiera escribiendo: con un
 * espacio en el medio y en mayúscula si empieza una oración o un renglón.
 */
export function sumarFrase(texto: string, frase: string): string {
  const f = frase.trim();
  if (!f) return texto;
  if (!texto.trim()) return mayuscula(f);
  const empiezaOracion = /[.!?:]\s*$/.test(texto) || /\n\s*$/.test(texto);
  const separador = /\s$/.test(texto) ? '' : ' ';
  return texto + separador + (empiezaOracion ? mayuscula(f) : f);
}

function mayuscula(t: string): string {
  return t.charAt(0).toLocaleUpperCase('es') + t.slice(1);
}
