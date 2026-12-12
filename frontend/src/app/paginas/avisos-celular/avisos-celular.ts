import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { NotificacionesApi, mensajeDeError } from '../../core/api/api';
import type { EquipoAvisos, PreferenciasAvisos } from '../../core/api/modelos';
import { AppCelularService } from '../../core/app-celular.service';
import { AuthService } from '../../core/auth/auth.service';
import { esIndividual } from '../../core/auth/modulos';
import { puede } from '../../core/auth/roles';

/** Minutos antes de la consulta que se pueden elegir. */
export const OPCIONES_MINUTOS = [5, 10, 15, 30, 45, 60, 90, 120];

/** "Hace un rato" legible para la lista de equipos. */
export function ultimoUso(iso: string | null, ahora = new Date()): string {
  if (!iso) return 'Todavía no recibió avisos';
  const min = Math.round((ahora.getTime() - new Date(iso).getTime()) / 60_000);
  if (min < 1) return 'Último aviso: recién';
  if (min < 60) return `Último aviso: hace ${min} min`;
  const horas = Math.round(min / 60);
  if (horas < 24) return `Último aviso: hace ${horas} h`;
  const dias = Math.round(horas / 24);
  return `Último aviso: hace ${dias} ${dias === 1 ? 'día' : 'días'}`;
}

/**
 * App en el celular y avisos (decisiones.md §31): instalar la app, activar los
 * avisos en este equipo y elegir cuáles llegan y cuándo.
 */
@Component({
  selector: 'app-avisos-celular',
  templateUrl: './avisos-celular.html',
  styleUrl: './avisos-celular.scss',
})
export class AvisosCelular implements OnInit {
  private readonly api = inject(NotificacionesApi);
  private readonly auth = inject(AuthService);
  protected readonly celular = inject(AppCelularService);

  protected readonly opcionesMinutos = OPCIONES_MINUTOS;
  protected readonly ultimoUso = ultimoUso;

  /** Plan Individual (Talita Note): la pantalla se llama Recordatorios. */
  protected readonly talita = computed(() => esIndividual(this.auth.sesion()));
  protected readonly cargando = signal(true);
  protected readonly ocupado = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly mensaje = signal<string | null>(null);
  protected readonly clavePublica = signal<string | null>(null);
  protected readonly equipos = signal<EquipoAvisos[]>([]);
  protected readonly prefs = signal<PreferenciasAvisos | null>(null);
  protected readonly atiende = signal(false);
  protected readonly guardando = signal(false);
  protected readonly guardado = signal(false);

  /** Admin y recepción reciben los avisos de la campana (cambios de agenda, CUD). */
  protected readonly recibeCampana = computed(() =>
    puede(this.auth.sesion()?.rol, 'admin', 'recepcion'),
  );
  protected readonly otrosEquipos = computed(() =>
    this.equipos().filter((e) => e.id !== this.celular.equipoId()),
  );

  ngOnInit(): void {
    void this.cargar();
  }

  protected async cargar(): Promise<void> {
    this.cargando.set(true);
    try {
      const [estado, prefs] = await Promise.all([
        this.api.estado(),
        this.api.preferencias(),
        this.celular.revisar(),
      ]);
      this.clavePublica.set(estado.clavePublica);
      this.equipos.set(estado.equipos);
      const { atiende, ...resto } = prefs;
      this.atiende.set(atiende);
      this.prefs.set(resto);
    } catch (e) {
      this.error.set(mensajeDeError(e, 'No se pudo cargar la configuración de avisos.'));
    } finally {
      this.cargando.set(false);
    }
  }

  protected async instalar(): Promise<void> {
    await this.celular.instalar();
  }

  protected async activar(): Promise<void> {
    const clave = this.clavePublica();
    if (!clave) return;
    this.error.set(null);
    this.mensaje.set(null);
    this.ocupado.set(true);
    try {
      // Primero el permiso, en el mismo toque del botón (Safari lo exige).
      const estado = await this.celular.activar(clave);
      if (estado === 'activo') {
        this.mensaje.set('Listo: este equipo va a recibir los avisos.');
        this.equipos.set((await this.api.estado()).equipos);
      }
    } catch (e) {
      this.error.set(mensajeDeError(e, 'No se pudieron activar los avisos en este equipo.'));
    } finally {
      this.ocupado.set(false);
    }
  }

  protected async desactivar(): Promise<void> {
    this.error.set(null);
    this.mensaje.set(null);
    this.ocupado.set(true);
    try {
      await this.celular.desactivar();
      this.equipos.set((await this.api.estado()).equipos);
    } catch (e) {
      this.error.set(mensajeDeError(e, 'No se pudieron desactivar los avisos.'));
    } finally {
      this.ocupado.set(false);
    }
  }

  protected async probar(): Promise<void> {
    this.error.set(null);
    this.mensaje.set(null);
    try {
      const { enviados } = await this.api.prueba();
      this.mensaje.set(
        enviados
          ? `Mandamos un aviso de prueba a ${enviados === 1 ? 'tu equipo' : `tus ${enviados} equipos`}.`
          : 'No se pudo entregar el aviso de prueba. Probá desactivar y activar de nuevo.',
      );
    } catch (e) {
      this.error.set(mensajeDeError(e));
    }
  }

  protected async quitar(e: EquipoAvisos): Promise<void> {
    if (!confirm(`¿Dejar de mandar avisos a ${e.dispositivo ?? 'ese equipo'}?`)) return;
    try {
      await this.api.quitarEquipo(e.id);
      this.equipos.update((lista) => lista.filter((x) => x.id !== e.id));
    } catch (err) {
      this.error.set(mensajeDeError(err));
    }
  }

  protected cambiar<K extends keyof PreferenciasAvisos>(campo: K, valor: PreferenciasAvisos[K]) {
    this.prefs.update((p) => (p ? { ...p, [campo]: valor } : p));
    this.guardado.set(false);
  }

  protected async guardar(): Promise<void> {
    const p = this.prefs();
    if (!p) return;
    this.error.set(null);
    this.guardando.set(true);
    try {
      const { atiende, ...resto } = await this.api.guardarPreferencias(p);
      this.atiende.set(atiende);
      this.prefs.set(resto);
      this.guardado.set(true);
    } catch (e) {
      this.error.set(mensajeDeError(e, 'No se pudieron guardar las preferencias.'));
    } finally {
      this.guardando.set(false);
    }
  }
}
