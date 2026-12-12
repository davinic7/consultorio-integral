import { Injectable, signal } from '@angular/core';
import type { AppConfig, InitProgressReport, WebWorkerMLCEngine } from '@mlc-ai/web-llm';
import {
  esquemaRespuesta,
  INSTRUCCIONES,
  leerRespuesta,
  mismasPalabras,
  ordenarConClasificador,
  type Parte,
  pedidoParaLote,
} from './ordenar';

/**
 * IA que corre en el celular (Talita Note): Qwen2.5-1.5B-Instruct con WebLLM y
 * WebGPU. El modelo se baja una sola vez desde /ia/ del propio servidor y queda
 * guardado en el navegador; después funciona sin internet y el texto no sale del
 * celular (decisiones §33).
 */

/** Lo que deja el servidor al armarse (ia-local/bajar-modelo.mjs). */
export interface ManifiestoIa {
  version: 1;
  modelo: string;
  revision: string;
  /** Carpeta del modelo dentro de /ia/, terminada en resolve/main/. */
  base: string;
  /** Biblioteca WebGPU del modelo dentro de /ia/. */
  biblioteca: string;
  /** Lo que baja el celular la primera vez. */
  bytes: number;
  licencia: string;
  vramMB: number;
  contexto: number;
  integridad: { config: string; biblioteca: string; tokenizer: Record<string, string> };
}

export type EstadoIa =
  /** Todavía no se miró si este celular puede. */
  | 'sin-revisar'
  /** Este celular o este navegador no puede: se ordena por palabras clave. */
  | 'no-disponible'
  /** Puede, pero el modelo no está bajado. */
  | 'sin-bajar'
  /** Bajado y guardado en el navegador, sin cargar todavía. */
  | 'bajada'
  /** Bajando o cargando en la memoria del celular. */
  | 'cargando'
  /** Cargada, lista para ordenar. */
  | 'lista'
  | 'ordenando';

const MANIFIESTO = '/ia/ia.json';
/** El modelo ocupa unos 1,6 GB de la memoria del celular mientras trabaja. */
const MEMORIA_MINIMA_GB = 4;
/** La parte más grande del modelo (las palabras) pide un bloque de unos 117 MB. */
const BLOQUE_MINIMO = 120 * 1024 * 1024;

/** «890 MB» o «1,2 GB», como se lee en pantalla. */
export function tamanoLegible(bytes: number): string {
  const mb = bytes / 1024 / 1024;
  if (mb < 1000) return `${Math.round(mb)} MB`;
  return `${(mb / 1024).toLocaleString('es-AR', { maximumFractionDigits: 1 })} GB`;
}

export function esManifiesto(x: unknown): x is ManifiestoIa {
  const m = x as Partial<ManifiestoIa> | null;
  return (
    !!m &&
    m.version === 1 &&
    typeof m.modelo === 'string' &&
    typeof m.base === 'string' &&
    m.base.endsWith('/resolve/main/') &&
    typeof m.biblioteca === 'string' &&
    typeof m.bytes === 'number' &&
    m.bytes > 0 &&
    !!m.integridad
  );
}

export function configuracion(m: ManifiestoIa, origen: string): AppConfig {
  return {
    model_list: [
      {
        model: new URL(`/ia/${m.base}`, origen).href,
        model_id: m.modelo,
        model_lib: new URL(`/ia/${m.biblioteca}`, origen).href,
        vram_required_MB: m.vramMB,
        low_resource_required: true,
        required_features: ['shader-f16'],
        overrides: { context_window_size: m.contexto },
        integrity: {
          config: m.integridad.config,
          model_lib: m.integridad.biblioteca,
          tokenizer: m.integridad.tokenizer,
          onFailure: 'error',
        },
      },
    ],
  };
}

interface NavegadorConGpu {
  gpu?: {
    requestAdapter(o?: { powerPreference?: string }): Promise<{
      features: { has(f: string): boolean };
      limits: { maxStorageBufferBindingSize: number; maxBufferSize: number };
    } | null>;
  };
  deviceMemory?: number;
}

/** ¿Este navegador puede correr el modelo? Devuelve el motivo si no. */
export async function motivoSinIa(nav: NavegadorConGpu): Promise<string | null> {
  if (!nav.gpu) return 'este navegador no tiene WebGPU (en Android hace falta Chrome actualizado)';
  if (nav.deviceMemory !== undefined && nav.deviceMemory < MEMORIA_MINIMA_GB) {
    return 'este celular tiene poca memoria para el modelo';
  }
  let adaptador;
  try {
    adaptador = await nav.gpu.requestAdapter({ powerPreference: 'high-performance' });
  } catch {
    adaptador = null;
  }
  if (!adaptador) return 'el navegador no deja usar la placa de video de este celular';
  if (!adaptador.features.has('shader-f16'))
    return 'la placa de video de este celular no es compatible';
  if (
    adaptador.limits.maxStorageBufferBindingSize < BLOQUE_MINIMO ||
    adaptador.limits.maxBufferSize < BLOQUE_MINIMO
  ) {
    return 'la placa de video de este celular no tiene memoria suficiente';
  }
  return null;
}

@Injectable({ providedIn: 'root' })
export class IaLocalService {
  readonly estado = signal<EstadoIa>('sin-revisar');
  /** Por qué no se puede usar, para mostrar. */
  readonly motivo = signal<string | null>(null);
  /** 0 a 1 mientras baja o carga. */
  readonly avance = signal(0);
  readonly bytes = signal<number | null>(null);

  private manifiesto: ManifiestoIa | null = null;
  private motor: WebWorkerMLCEngine | null = null;
  private worker: Worker | null = null;

  /** Mira si este celular puede y si el modelo ya está bajado. No baja nada. */
  async revisar(): Promise<EstadoIa> {
    if (this.estado() !== 'sin-revisar') return this.estado();
    const motivo = await motivoSinIa(navigator as unknown as NavegadorConGpu);
    if (motivo) return this.noDisponible(motivo);
    let m: unknown = null;
    try {
      const r = await fetch(MANIFIESTO, { cache: 'no-cache' });
      if (r.ok) m = await r.json();
    } catch {
      m = null;
    }
    if (!esManifiesto(m)) return this.noDisponible('el servidor todavía no tiene el modelo');
    this.manifiesto = m;
    this.bytes.set(m.bytes);
    let bajada: boolean;
    try {
      const webllm = await import('@mlc-ai/web-llm');
      bajada = await webllm.hasModelInCache(m.modelo, configuracion(m, location.origin));
    } catch {
      bajada = false;
    }
    this.estado.set(bajada ? 'bajada' : 'sin-bajar');
    return this.estado();
  }

  /** Baja el modelo si hace falta (solo cuando la persona lo pidió) y lo carga. */
  async preparar(): Promise<boolean> {
    if (this.motor) return true;
    const m = this.manifiesto;
    if (!m) return false;
    this.estado.set('cargando');
    this.avance.set(0);
    try {
      const webllm = await import('@mlc-ai/web-llm');
      this.worker = new Worker(new URL('./ia.worker', import.meta.url), { type: 'module' });
      this.motor = await webllm.CreateWebWorkerMLCEngine(this.worker, m.modelo, {
        appConfig: configuracion(m, location.origin),
        initProgressCallback: (p: InitProgressReport) => this.avance.set(p.progress),
      });
      this.estado.set('lista');
      return true;
    } catch {
      this.cerrar();
      // Sin memoria o sin placa compatible: no se insiste en este celular.
      this.noDisponible('el celular no pudo cargar el modelo');
      return false;
    }
  }

  /**
   * Ordena el texto con la IA. Devuelve null si la IA no contestó bien: quien
   * llama usa el orden por palabras clave.
   */
  async ordenar(texto: string): Promise<string | null> {
    if (!this.motor && !(await this.preparar())) return null;
    const motor = this.motor!;
    this.estado.set('ordenando');
    try {
      const resultado = await ordenarConClasificador(texto, (oraciones) =>
        this.clasificar(motor, oraciones),
      );
      return resultado && mismasPalabras(texto, resultado) ? resultado : null;
    } catch {
      return null;
    } finally {
      if (this.motor) this.estado.set('lista');
    }
  }

  private async clasificar(
    motor: WebWorkerMLCEngine,
    oraciones: string[],
  ): Promise<Parte[] | null> {
    const r = await motor.chat.completions.create({
      messages: [
        { role: 'system', content: INSTRUCCIONES },
        { role: 'user', content: pedidoParaLote(oraciones) },
      ],
      temperature: 0,
      max_tokens: 16 + oraciones.length * 8,
      response_format: {
        type: 'json_object',
        schema: JSON.stringify(esquemaRespuesta(oraciones.length)),
      },
    });
    return leerRespuesta(r.choices[0]?.message?.content ?? '', oraciones.length);
  }

  /** Borra el modelo del celular para liberar espacio. Se puede volver a bajar. */
  async borrar(): Promise<void> {
    const m = this.manifiesto;
    this.cerrar();
    if (!m) return;
    try {
      const webllm = await import('@mlc-ai/web-llm');
      await webllm.deleteModelAllInfoInCache(m.modelo, configuracion(m, location.origin));
    } finally {
      this.estado.set('sin-bajar');
    }
  }

  private cerrar(): void {
    void this.motor?.unload().catch(() => undefined);
    this.motor = null;
    this.worker?.terminate();
    this.worker = null;
  }

  private noDisponible(motivo: string): EstadoIa {
    this.motivo.set(motivo);
    this.estado.set('no-disponible');
    return 'no-disponible';
  }
}
