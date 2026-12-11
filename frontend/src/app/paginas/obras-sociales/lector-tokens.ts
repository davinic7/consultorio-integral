import { Component, computed, inject, input, OnDestroy, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { mensajeDeError, ObrasSocialesApi } from '../../core/api/api';
import type { SesionCarga } from '../../core/api/modelos';
import {
  leerToken,
  limpiarToken,
  ubicarCapturas,
  type CapturaUbicada,
  type EstadoCaptura,
  type LecturaToken,
} from './lectura';
import { achicarFoto, LectorOcr, masViejasPrimero } from './ocr';

/** Una captura de token subida, con lo leído y lo que la persona corrige. */
export interface CapturaToken {
  clave: string;
  foto: Blob | null;
  url: string | null;
  leyendo: boolean;
  aviso: string;
  lectura: LecturaToken;
  /** Elegidos a mano (vacío: los que se reconocen solos). */
  pacienteId: string;
  prestacionId: string;
  guardada: boolean;
  error: string | null;
}

export const NOMBRE_ESTADO: Record<EstadoCaptura, string> = {
  ok: 'Lista',
  duplicado: 'Ya estaba cargado',
  sin_paciente: 'Elegí el paciente',
  sin_sesion: 'Sobra: no hay sesión sin token',
  invalido: 'Revisá el token',
};

let siguiente = 0;

/**
 * Capturas del token de OSEP desde la galería del celular (varias a la vez). Cada
 * captura se lee en el navegador; el token va a la primera sesión del mes sin
 * token del paciente (por afiliado o DNI). Se puede corregir el token, el
 * paciente y la sesión antes de guardar; la captura queda junto a la sesión.
 */
@Component({
  selector: 'app-lector-tokens',
  imports: [FormsModule],
  templateUrl: './lector-tokens.html',
  styleUrl: './lectores.scss',
})
export class LectorTokens implements OnDestroy {
  private readonly api = inject(ObrasSocialesApi);

  readonly sesiones = input.required<SesionCarga[]>();
  readonly guardado = output<void>();

  protected readonly capturas = signal<CapturaToken[]>([]);
  protected readonly ocupado = signal(false);
  protected readonly nombreEstado = NOMBRE_ESTADO;
  private readonly lector = new LectorOcr('eng');

  /** Pacientes del mes que usan token. */
  protected readonly pacientes = computed(() => {
    const vistos = new Map<string, SesionCarga['paciente']>();
    for (const s of this.sesiones()) if (!s.sinToken) vistos.set(s.paciente.id, s.paciente);
    return [...vistos.values()].sort((a, b) =>
      `${a.apellido} ${a.nombre}`.localeCompare(`${b.apellido} ${b.nombre}`, 'es'),
    );
  });

  /** Dónde va cada captura (se recalcula con cada corrección). */
  protected readonly ubicadas = computed<(CapturaUbicada | undefined)[]>(() => {
    const pendientes = this.capturas().filter((c) => !c.leyendo && !c.guardada);
    const r = ubicarCapturas(
      pendientes.map((c) => ({
        token: c.lectura.token,
        afiliado: c.lectura.afiliado,
        dni: c.lectura.dni,
        pacienteId: c.pacienteId || null,
        prestacionId: c.prestacionId || null,
      })),
      this.pacientes().map((p) => ({ id: p.id, dni: p.dni, nroAfiliado: p.nroAfiliado })),
      this.sesiones().map((s) => ({
        prestacionId: s.prestacionId,
        fecha: s.fecha,
        pacienteId: s.paciente.id,
        token: s.token,
        sinToken: s.sinToken,
        estadoCarga: s.estadoCarga,
      })),
    );
    return this.capturas().map((c) => r[pendientes.indexOf(c)]);
  });

  protected readonly listas = computed(
    () =>
      this.capturas().filter((c, i) => !c.guardada && this.ubicadas()[i]?.estado === 'ok').length,
  );

  ngOnDestroy(): void {
    for (const c of this.capturas()) if (c.url) URL.revokeObjectURL(c.url);
    void this.lector.terminar();
  }

  protected async elegir(ev: Event): Promise<void> {
    const campo = ev.target as HTMLInputElement;
    const archivos = masViejasPrimero([...(campo.files ?? [])]);
    campo.value = '';
    if (!archivos.length) return;
    const nuevas: CapturaToken[] = archivos.map(() => ({
      clave: `ct${++siguiente}`,
      foto: null,
      url: null,
      leyendo: true,
      aviso: 'En espera…',
      lectura: { token: '', afiliado: '', dni: '', nombre: '' },
      pacienteId: '',
      prestacionId: '',
      guardada: false,
      error: null,
    }));
    this.capturas.update((l) => [...l, ...nuevas]);
    for (const [i, archivo] of archivos.entries()) await this.leer(nuevas[i]!.clave, archivo);
  }

  private async leer(clave: string, archivo: File): Promise<void> {
    const cambiar = (c: Partial<CapturaToken>) =>
      this.capturas.update((l) => l.map((x) => (x.clave === clave ? { ...x, ...c } : x)));
    try {
      cambiar({ aviso: 'Leyendo la captura…' });
      // Se lee la original (en una captura el texto es nítido) y se sube achicada.
      const { texto, palabras } = await this.lector.leerCaptura(archivo);
      const foto = await achicarFoto(archivo);
      cambiar({
        foto,
        url: URL.createObjectURL(foto),
        leyendo: false,
        aviso: '',
        lectura: leerToken(texto, palabras),
      });
    } catch (e) {
      const foto = await achicarFoto(archivo).catch(() => null);
      cambiar({
        foto,
        url: foto ? URL.createObjectURL(foto) : null,
        leyendo: false,
        aviso: '',
        error: !foto
          ? 'No se pudo abrir la imagen.'
          : e instanceof Error && /fetch|network|load/i.test(e.message)
            ? 'No se pudo cargar el lector (hace falta internet la primera vez). Escribí el token a mano.'
            : 'No se pudo leer la captura. Escribí el token a mano.',
      });
    }
  }

  protected cambiar(c: CapturaToken, cambios: Partial<CapturaToken>): void {
    this.capturas.update((l) => l.map((x) => (x.clave === c.clave ? { ...x, ...cambios } : x)));
  }

  protected cambiarToken(c: CapturaToken, valor: string): void {
    this.cambiar(c, { lectura: { ...c.lectura, token: limpiarToken(valor) } });
  }

  protected cambiarPaciente(c: CapturaToken, pacienteId: string): void {
    this.cambiar(c, { pacienteId, prestacionId: '' });
  }

  protected quitar(c: CapturaToken): void {
    if (c.url) URL.revokeObjectURL(c.url);
    this.capturas.update((l) => l.filter((x) => x.clave !== c.clave));
  }

  protected nombrePaciente(id: string | null): string {
    const p = this.pacientes().find((x) => x.id === id);
    return p ? `${p.apellido}, ${p.nombre}` : '';
  }

  /** Sesiones del paciente que puede tomar la captura: sin token y sin cargar, o la elegida. */
  protected sesionesDe(c: CapturaToken, u: CapturaUbicada | undefined) {
    const pacienteId = u?.pacienteId;
    if (!pacienteId) return [];
    return this.sesiones().filter(
      (s) =>
        s.paciente.id === pacienteId &&
        !s.sinToken &&
        ((!s.token && s.estadoCarga !== 'cargada') ||
          s.prestacionId === (c.prestacionId || u.prestacionId)),
    );
  }

  protected readonly dmy = (f: string | null) =>
    f ? `${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(0, 4)}` : '';

  /** Guarda el token en cada sesión y le deja la captura. */
  protected async guardarTodas(): Promise<void> {
    this.ocupado.set(true);
    let alguna = false;
    try {
      const lista = this.capturas().map((c, i) => [c, this.ubicadas()[i]] as const);
      for (const [c, u] of lista) {
        if (c.guardada || !c.foto || u?.estado !== 'ok' || !u.prestacionId) continue;
        try {
          await this.api.marcar(u.prestacionId, { token: u.token });
          await this.api.subirCaptura(u.prestacionId, c.foto);
          // Fija la sesión: al recargar, la sesión ya tiene token y no se reubica.
          this.cambiar(c, { guardada: true, error: null, prestacionId: u.prestacionId });
          alguna = true;
        } catch (e) {
          this.cambiar(c, { error: mensajeDeError(e, 'No se pudo guardar.') });
        }
      }
    } finally {
      this.ocupado.set(false);
      if (alguna) this.guardado.emit();
    }
  }

  protected readonly hayGuardadas = computed(() => this.capturas().some((c) => c.guardada));

  protected limpiarGuardadas(): void {
    for (const c of this.capturas()) if (c.guardada && c.url) URL.revokeObjectURL(c.url);
    this.capturas.update((l) => l.filter((c) => !c.guardada));
  }
}
