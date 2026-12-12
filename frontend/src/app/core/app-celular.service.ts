import { inject, Injectable, signal } from '@angular/core';
import { NotificacionesApi } from './api/api';
import { AuthService } from './auth/auth.service';

/**
 * La app en el celular (PWA) y sus avisos (Web Push). Ver docs/decisiones.md §31.
 *
 * - Registra el service worker (public/sw.js), que muestra los avisos.
 * - Ofrece instalar la app donde el navegador lo permite (Android, Chrome, Edge)
 *   y explica cómo hacerlo en iPhone.
 * - Activa o desactiva los avisos en este equipo. Un equipo recibe los avisos de
 *   una sola cuenta: al cerrar sesión deja de recibirlos.
 */

/** Cómo están los avisos en este equipo. */
export type EstadoEquipo =
  /** El navegador no permite avisos. */
  | 'sin-soporte'
  /** iPhone o iPad: primero hay que agregar la app a la pantalla de inicio. */
  | 'iphone-sin-instalar'
  /** La persona los bloqueó en el navegador. */
  | 'bloqueado'
  | 'inactivo'
  | 'activo';

/** Qué cuenta activó los avisos en este navegador (no guarda datos de pacientes). */
const CLAVE_EQUIPO = 'ci-avisos-equipo';

interface EquipoGuardado {
  usuarioId: string;
  id: string;
}

/** Evento de Chrome/Edge para ofrecer la instalación desde la app. */
interface EventoInstalar extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

/** Clave pública en base64url → bytes, como la pide pushManager.subscribe. */
export function claveABytes(base64url: string): Uint8Array<ArrayBuffer> {
  const b64 = base64url.replace(/-/g, '+').replace(/_/g, '/');
  const texto = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  const bytes = new Uint8Array(new ArrayBuffer(texto.length));
  for (let i = 0; i < texto.length; i++) bytes[i] = texto.charCodeAt(i);
  return bytes;
}

/** ¿La suscripción existente se hizo con esta misma clave del servidor? */
export function mismaClave(actual: ArrayBuffer | null | undefined, clave: Uint8Array): boolean {
  if (!actual) return false;
  const a = new Uint8Array(actual);
  return a.length === clave.length && a.every((b, i) => b === clave[i]);
}

/** iPhone o iPad (el iPad nuevo se presenta como Mac con pantalla táctil). */
export function esIphone(userAgent: string, plataforma = '', toques = 0): boolean {
  return /iPhone|iPad|iPod/.test(userAgent) || (plataforma === 'MacIntel' && toques > 1);
}

/** Estado de los avisos según lo que permite el navegador. */
export function estadoDelEquipo(p: {
  soportaPush: boolean;
  iphone: boolean;
  instalada: boolean;
  permiso: NotificationPermission | 'sin-soporte';
  suscriptoParaEstaCuenta: boolean;
}): EstadoEquipo {
  if (!p.soportaPush || p.permiso === 'sin-soporte') {
    // En iPhone, Safari solo permite avisos a la app agregada a la pantalla de inicio.
    return p.iphone && !p.instalada ? 'iphone-sin-instalar' : 'sin-soporte';
  }
  if (p.permiso === 'denied') return 'bloqueado';
  return p.permiso === 'granted' && p.suscriptoParaEstaCuenta ? 'activo' : 'inactivo';
}

@Injectable({ providedIn: 'root' })
export class AppCelularService {
  private readonly api = inject(NotificacionesApi);
  private readonly auth = inject(AuthService);
  private eventoInstalar: EventoInstalar | null = null;
  private iniciada = false;

  /** Abierta como app (desde el ícono), no en una pestaña del navegador. */
  readonly instalada = signal(enModoApp());
  /** El navegador ofrece instalar la app con un botón. */
  readonly puedeInstalar = signal(false);
  readonly iphone = esIphone(
    globalThis.navigator?.userAgent ?? '',
    globalThis.navigator?.platform ?? '',
    globalThis.navigator?.maxTouchPoints ?? 0,
  );
  readonly estado = signal<EstadoEquipo>('inactivo');
  /** Id de este equipo en la lista de equipos de la cuenta. */
  readonly equipoId = signal<string | null>(null);

  /** Se llama una vez, al arrancar la app (main.ts). */
  iniciar(): void {
    if (this.iniciada || typeof window === 'undefined') return;
    this.iniciada = true;
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      this.eventoInstalar = e as EventoInstalar;
      this.puedeInstalar.set(true);
    });
    window.addEventListener('appinstalled', () => {
      this.eventoInstalar = null;
      this.puedeInstalar.set(false);
    });
    window
      .matchMedia?.('(display-mode: standalone)')
      .addEventListener?.('change', () => this.instalada.set(enModoApp()));
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {
        // Sin service worker la app funciona igual, solo sin avisos ni instalación.
      });
    }
  }

  /** Muestra el cartel del navegador para instalar la app. */
  async instalar(): Promise<boolean> {
    const evento = this.eventoInstalar;
    if (!evento) return false;
    await evento.prompt();
    const { outcome } = await evento.userChoice;
    this.eventoInstalar = null;
    this.puedeInstalar.set(false);
    return outcome === 'accepted';
  }

  /** Recalcula el estado de los avisos en este equipo. */
  async revisar(): Promise<EstadoEquipo> {
    const suscripcion = await this.suscripcionActual();
    const guardado = this.equipoGuardado();
    const propia = !!suscripcion && !!guardado && guardado.usuarioId === this.usuarioId();
    this.equipoId.set(propia ? guardado.id : null);
    const estado = estadoDelEquipo({
      soportaPush: soportaPush(),
      iphone: this.iphone,
      instalada: this.instalada(),
      permiso: permisoActual(),
      suscriptoParaEstaCuenta: propia,
    });
    this.estado.set(estado);
    return estado;
  }

  /**
   * Activa los avisos en este equipo. Llamarlo directo desde el toque de un botón:
   * el navegador solo muestra el pedido de permiso si lo pidió la persona.
   */
  async activar(clavePublica: string): Promise<EstadoEquipo> {
    if (!soportaPush()) return this.revisar();
    const permiso = await Notification.requestPermission();
    if (permiso !== 'granted') return this.revisar();
    const registro = await this.registro();
    const clave = claveABytes(clavePublica);
    let suscripcion = await registro.pushManager.getSubscription();
    if (suscripcion && !mismaClave(suscripcion.options.applicationServerKey, clave)) {
      await suscripcion.unsubscribe();
      suscripcion = null;
    }
    suscripcion ??= await registro.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: clave,
    });
    await this.registrarEnServidor(suscripcion);
    return this.revisar();
  }

  /** Deja de recibir avisos en este equipo. */
  async desactivar(): Promise<EstadoEquipo> {
    const suscripcion = await this.suscripcionActual();
    if (suscripcion) {
      try {
        await this.api.baja(suscripcion.endpoint);
      } finally {
        await suscripcion.unsubscribe().catch(() => false);
      }
    }
    localStorage.removeItem(CLAVE_EQUIPO);
    return this.revisar();
  }

  /**
   * Al entrar con una cuenta: si este equipo ya tenía los avisos de esta misma
   * cuenta, renueva el registro en el servidor (por si cambió la suscripción).
   * Si eran de otra cuenta, los apaga: nadie recibe avisos ajenos sin pedirlos.
   */
  async sincronizar(clavePublica?: string): Promise<void> {
    try {
      const suscripcion = await this.suscripcionActual();
      const guardado = this.equipoGuardado();
      if (!suscripcion) {
        if (guardado) localStorage.removeItem(CLAVE_EQUIPO);
        return;
      }
      if (!guardado || guardado.usuarioId !== this.usuarioId()) {
        await suscripcion.unsubscribe();
        localStorage.removeItem(CLAVE_EQUIPO);
        return;
      }
      if (permisoActual() !== 'granted') return;
      const clave = clavePublica ?? (await this.api.estado()).clavePublica;
      if (
        !mismaClave(
          suscripcion.options.applicationServerKey,
          clave ? claveABytes(clave) : new Uint8Array(),
        )
      ) {
        // Cambió la clave del servidor: la suscripción vieja ya no sirve.
        await suscripcion.unsubscribe();
        await this.activar(clave);
        return;
      }
      await this.registrarEnServidor(suscripcion);
    } catch {
      // Sin conexión o sin permiso: se reintenta la próxima vez que entre.
    } finally {
      await this.revisar().catch(() => undefined);
    }
  }

  /** Al cerrar sesión: este equipo deja de recibir los avisos de la cuenta. */
  async alSalir(): Promise<void> {
    try {
      await this.desactivar();
    } catch {
      // Si falla la red, el servidor la borra cuando el navegador la rechace.
    }
  }

  private async registrarEnServidor(suscripcion: PushSubscription): Promise<void> {
    const usuarioId = this.usuarioId();
    if (!usuarioId) return;
    const { id } = await this.api.suscribir(suscripcion.toJSON());
    localStorage.setItem(CLAVE_EQUIPO, JSON.stringify({ usuarioId, id } satisfies EquipoGuardado));
  }

  private async registro(): Promise<ServiceWorkerRegistration> {
    const existente = await navigator.serviceWorker.getRegistration('/');
    if (existente) return existente;
    await navigator.serviceWorker.register('/sw.js', { scope: '/' });
    return navigator.serviceWorker.ready;
  }

  private async suscripcionActual(): Promise<PushSubscription | null> {
    if (!soportaPush()) return null;
    const registro = await navigator.serviceWorker.getRegistration('/');
    return (await registro?.pushManager.getSubscription()) ?? null;
  }

  private equipoGuardado(): EquipoGuardado | null {
    try {
      const v = JSON.parse(localStorage.getItem(CLAVE_EQUIPO) ?? 'null') as EquipoGuardado | null;
      return v && typeof v.usuarioId === 'string' && typeof v.id === 'string' ? v : null;
    } catch {
      return null;
    }
  }

  private usuarioId(): string | null {
    return this.auth.sesion()?.usuario.id ?? null;
  }
}

function soportaPush(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    'serviceWorker' in navigator &&
    typeof window !== 'undefined' &&
    'PushManager' in window &&
    'Notification' in window
  );
}

function permisoActual(): NotificationPermission | 'sin-soporte' {
  return typeof Notification === 'undefined' ? 'sin-soporte' : Notification.permission;
}

function enModoApp(): boolean {
  if (typeof window === 'undefined') return false;
  const iosStandalone = (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return iosStandalone || window.matchMedia?.('(display-mode: standalone)').matches === true;
}
