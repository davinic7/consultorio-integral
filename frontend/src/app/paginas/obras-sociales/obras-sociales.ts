import { Component, computed, effect, inject, OnDestroy, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { mensajeDeError, ObrasSocialesApi, OrdenesApi } from '../../core/api/api';
import type {
  CargaObraSocial,
  EstadoCarga,
  ObraSocialTablero,
  PedidoMes,
  PlazoCarga,
  ResumenProfesionalCarga,
  SesionCarga,
} from '../../core/api/modelos';
import { AuthService } from '../../core/auth/auth.service';
import { nombreMes, sumarMes } from '../../core/cobros';
import { ahoraEn } from '../../core/fechas';
import { AyudanteOsep, listasParaAyudante, paraAyudante } from './ayudante-osep';
import { CrucePagos } from './cruce-pagos';
import { LectorOrdenes } from './lector-ordenes';
import { LectorTokens } from './lector-tokens';

type Pestana = 'carga' | 'pedidos' | 'resumen' | 'cruce';

/** Grupo de la carga: las sesiones del mes de un paciente con un profesional. */
export interface GrupoCarga {
  clave: string;
  paciente: SesionCarga['paciente'];
  profesional: SesionCarga['profesional'];
  sesiones: SesionCarga[];
}

/** "AAAA-MM-DD" → "DD/MM/AAAA", como se escribe en el sistema de la obra social. */
export function fechaParaCargar(f: string | null): string {
  if (!f) return '';
  const [a, m, d] = f.slice(0, 10).split('-');
  return `${d}/${m}/${a}`;
}

/** Aviso de plazo para el mes, o null cuando todavía no hace falta avisar. */
export function textoPlazo(p: PlazoCarga, pendientes: number): string | null {
  if (!pendientes || !p.limite) return null;
  const limite = fechaParaCargar(p.limite);
  const faltan =
    pendientes === 1 ? 'Falta cargar 1 sesión' : `Faltan cargar ${pendientes} sesiones`;
  switch (p.estado) {
    case 'cierra_pronto':
      return `${faltan}. El mes se cierra en ${p.diasRestantes} días y se aceptan hasta el ${limite}.`;
    case 'ultimos_dias':
      return p.diasRestantes === 0
        ? `${faltan}. Hoy es el último día para cargarlas.`
        : `${faltan}. Se aceptan solo hasta el ${limite}.`;
    case 'vencido':
      return `${faltan} y el plazo terminó el ${limite}.`;
    default:
      return null;
  }
}

/** Agrupa por paciente y profesional, en el orden en que llegan (apellido y fecha). */
export function agruparCarga(sesiones: SesionCarga[]): GrupoCarga[] {
  const grupos = new Map<string, GrupoCarga>();
  for (const s of sesiones) {
    const clave = `${s.paciente.id}|${s.profesional.id}`;
    const g = grupos.get(clave) ?? {
      clave,
      paciente: s.paciente,
      profesional: s.profesional,
      sesiones: [],
    };
    g.sesiones.push(s);
    grupos.set(clave, g);
  }
  return [...grupos.values()];
}

const NOMBRE_PEDIDO: Record<PedidoMes['estado'], string> = {
  pedir: 'Pedir orden',
  esperando: 'Pedida, sin número',
  agotada: 'Orden usada',
  lista: 'Con orden',
};

/**
 * Obras sociales: cada una con lo que falta cargar del mes y su plazo. Las que se
 * cargan sesión por sesión en su sistema (OSEP la primera) tienen la carga
 * asistida, los pedidos de orden del mes y el resumen por profesional.
 */
@Component({
  selector: 'app-obras-sociales',
  imports: [FormsModule, RouterLink, LectorOrdenes, LectorTokens, CrucePagos],
  templateUrl: './obras-sociales.html',
  styleUrl: './obras-sociales.scss',
})
export class ObrasSociales implements OnDestroy {
  private readonly api = inject(ObrasSocialesApi);
  private readonly ordenes = inject(OrdenesApi);
  private readonly auth = inject(AuthService);
  private readonly ayudante = inject(AyudanteOsep);
  /** La extensión "Ayudante de carga OSEP" está instalada en este navegador. */
  protected readonly hayAyudante = this.ayudante.instalado;

  private readonly hoy = ahoraEn(this.auth.sesion()?.centro?.zonaHoraria).fecha;
  protected readonly hoyFecha = this.hoy;
  /** Foto de orden o captura de token abierta para ver. */
  protected readonly fotoAbierta = signal<{ url: string; titulo: string } | null>(null);
  protected readonly esAdmin = computed(() => this.auth.sesion()?.rol === 'admin');
  protected readonly mes = signal(this.hoy.slice(0, 7));
  protected readonly titulo = computed(() => nombreMes(this.mes()));
  protected readonly tablero = signal<ObraSocialTablero[] | null>(null);
  protected readonly elegidaId = signal<string | null>(null);
  protected readonly elegida = computed(
    () => this.tablero()?.find((f) => f.id === this.elegidaId()) ?? null,
  );
  protected readonly pestana = signal<Pestana>('carga');

  protected readonly carga = signal<CargaObraSocial | null>(null);
  protected readonly pedidos = signal<PedidoMes[] | null>(null);
  protected readonly resumen = signal<ResumenProfesionalCarga[] | null>(null);

  protected readonly profesionalId = signal('');
  protected readonly ocultarCargadas = signal(true);
  protected readonly copiado = signal<string | null>(null);
  protected readonly rechazando = signal<string | null>(null);
  protected motivo = '';
  /** Número y fecha de la orden que llegó, por id de orden pedida. */
  protected readonly llegadas: Record<string, { numero: string; fecha: string }> = {};

  protected readonly error = signal<string | null>(null);
  protected readonly ok = signal<string | null>(null);
  protected readonly ocupado = signal(false);

  protected readonly nombrePedido = NOMBRE_PEDIDO;
  protected readonly fechaParaCargar = fechaParaCargar;
  protected readonly dmy = (f: string | null) => (f ? `${f.slice(8, 10)}/${f.slice(5, 7)}` : '—');

  /** Avisos de plazo de todas las obras sociales con sesiones sin cargar. */
  protected readonly alertas = computed(() =>
    (this.tablero() ?? [])
      .map((f) => ({ f, texto: textoPlazo(f.plazo, f.sesiones.pendientes) }))
      .filter((a) => a.texto)
      .map((a) => ({
        nombre: a.f.nombre,
        texto: a.texto!,
        fuerte: a.f.plazo.estado !== 'cierra_pronto',
      })),
  );

  protected readonly profesionales = computed(() => {
    const vistos = new Map<string, SesionCarga['profesional']>();
    for (const s of this.carga()?.sesiones ?? []) vistos.set(s.profesional.id, s.profesional);
    return [...vistos.values()].sort((a, b) => a.apellido.localeCompare(b.apellido, 'es'));
  });

  protected readonly grupos = computed(() => {
    const prof = this.profesionalId();
    const ocultar = this.ocultarCargadas();
    const visibles = (this.carga()?.sesiones ?? []).filter(
      (s) => (!prof || s.profesional.id === prof) && (!ocultar || s.estadoCarga !== 'cargada'),
    );
    return agruparCarga(visibles);
  });

  /** Sesiones visibles que se pueden pasar al ayudante (sin cargar y sin bloqueos). */
  protected readonly paraAyudante = computed(() =>
    listasParaAyudante(this.grupos().flatMap((g) => g.sesiones)),
  );

  protected readonly haySinToken = computed(() =>
    (this.carga()?.sesiones ?? []).some((s) => s.sinToken),
  );

  constructor() {
    effect(() => {
      const mes = this.mes();
      untracked(() => void this.cargarTablero(mes));
    });
    effect(() => {
      const id = this.elegidaId();
      const mes = this.mes();
      const pestana = this.pestana();
      untracked(() => void this.cargarPestana(id, mes, pestana));
    });
  }

  protected moverMes(n: number): void {
    this.mes.update((m) => sumarMes(m, n));
    this.limpiarMensajes();
  }

  protected elegir(id: string): void {
    if (this.elegidaId() === id) return;
    this.carga.set(null);
    this.pedidos.set(null);
    this.resumen.set(null);
    this.profesionalId.set('');
    this.pestana.set('carga');
    this.elegidaId.set(id);
    this.limpiarMensajes();
  }

  protected async copiar(clave: string, texto: string | null | undefined): Promise<void> {
    if (!texto) return;
    try {
      await navigator.clipboard.writeText(texto);
      this.copiado.set(clave);
      setTimeout(() => {
        if (this.copiado() === clave) this.copiado.set(null);
      }, 1500);
    } catch {
      this.error.set('No se pudo copiar. Seleccioná el texto y copialo a mano.');
    }
  }

  /** Pasa sesiones al ayudante de carga, que completa los campos en la pestaña de OSEP. */
  protected async pasarAlAyudante(sesiones: SesionCarga[]): Promise<void> {
    const listas = listasParaAyudante(sesiones);
    const obra = this.elegida()?.nombre ?? '';
    this.limpiarMensajes();
    if (!listas.length) {
      this.error.set(
        'No hay sesiones listas para pasar: están cargadas o tienen algo por revisar.',
      );
      return;
    }
    const n = await this.ayudante.pasar(listas.map((s) => paraAyudante(s, obra)));
    if (!n) {
      this.error.set(
        'El ayudante no contestó. Fijate que esté instalado y prendido, y recargá esta página.',
      );
      return;
    }
    this.ok.set(
      `${n === 1 ? 'Pasé 1 sesión' : `Pasé ${n} sesiones`} al ayudante. Abrí ${obra || 'la obra social'} en otra pestaña y tocá el ícono del ayudante.`,
    );
  }

  protected guardarToken(s: SesionCarga, valor: string): Promise<void> | undefined {
    const token = valor.trim().toUpperCase();
    if ((s.token ?? '') === token) return;
    return this.marcar(s, { token: token || null });
  }

  protected marcarEstado(s: SesionCarga, estadoCarga: EstadoCarga): Promise<void> {
    return this.marcar(s, { estadoCarga });
  }

  protected abrirRechazo(s: SesionCarga): void {
    this.motivo = s.motivoRechazo ?? '';
    this.rechazando.set(s.prestacionId);
  }

  protected async confirmarRechazo(s: SesionCarga): Promise<void> {
    await this.marcar(s, { estadoCarga: 'rechazada', motivoRechazo: this.motivo.trim() || null });
    this.rechazando.set(null);
  }

  /** Deja anotado que se pidió la orden (todavía sin número). */
  protected pedirOrden(p: PedidoMes): Promise<void> {
    const f = this.elegida();
    if (!f) return Promise.resolve();
    return this.hacer(async () => {
      await this.ordenes.crear({
        pacienteId: p.paciente.id,
        financiadorId: f.id,
        numero: null,
        fechaEmision: this.hoy,
        profesionalId: p.profesionales.length === 1 ? p.profesionales[0]!.id : null,
      });
      this.ok.set(`Orden de ${p.paciente.nombre} ${p.paciente.apellido} marcada como pedida.`);
    });
  }

  protected llegada(p: PedidoMes): { numero: string; fecha: string } {
    const id = p.orden!.id;
    return (this.llegadas[id] ??= { numero: '', fecha: p.orden!.fechaEmision ?? this.hoy });
  }

  /** La orden pedida llegó: guarda su número y la fecha de emisión. */
  protected guardarNumero(p: PedidoMes): Promise<void> {
    const datos = this.llegada(p);
    if (!datos.numero.trim() || !datos.fecha) {
      this.error.set('Completá el número de autorización y la fecha de la orden.');
      return Promise.resolve();
    }
    return this.hacer(async () => {
      await this.ordenes.actualizar(p.orden!.id, {
        numero: datos.numero.trim(),
        fechaEmision: datos.fecha,
      });
      delete this.llegadas[p.orden!.id];
      this.ok.set(`Orden de ${p.paciente.nombre} ${p.paciente.apellido} guardada.`);
    });
  }

  /** Abre la foto de una orden o la captura de un token. */
  protected async verFoto(id: string, titulo: string): Promise<void> {
    this.limpiarMensajes();
    try {
      const blob = await this.api.foto(id);
      this.cerrarFoto();
      this.fotoAbierta.set({ url: URL.createObjectURL(blob), titulo });
    } catch (e) {
      this.error.set(mensajeDeError(e, 'No se pudo abrir la foto.'));
    }
  }

  protected cerrarFoto(): void {
    const v = this.fotoAbierta();
    if (v) URL.revokeObjectURL(v.url);
    this.fotoAbierta.set(null);
  }

  ngOnDestroy(): void {
    this.cerrarFoto();
  }

  /** Después de guardar fotos: vuelve a traer el mes. */
  protected async recargar(): Promise<void> {
    await Promise.all([
      this.cargarTablero(this.mes()),
      this.cargarPestana(this.elegidaId(), this.mes(), this.pestana()),
    ]);
  }

  protected async verPlanilla(): Promise<void> {
    const f = this.elegida();
    if (!f) return;
    this.limpiarMensajes();
    try {
      const blob = await this.api.planilla(f.id, this.mes(), this.profesionalId() || undefined);
      window.open(URL.createObjectURL(blob), '_blank');
    } catch (e) {
      this.error.set(mensajeDeError(e, 'No se pudo abrir la planilla.'));
    }
  }

  private async marcar(
    s: SesionCarga,
    datos: { estadoCarga?: EstadoCarga; motivoRechazo?: string | null; token?: string | null },
  ): Promise<void> {
    await this.hacer(() => this.api.marcar(s.prestacionId, datos));
  }

  private async hacer(op: () => Promise<unknown>): Promise<void> {
    this.ocupado.set(true);
    this.limpiarMensajes();
    try {
      await op();
    } catch (e) {
      this.error.set(mensajeDeError(e));
    } finally {
      this.ocupado.set(false);
      await Promise.all([
        this.cargarTablero(this.mes()),
        this.cargarPestana(this.elegidaId(), this.mes(), this.pestana()),
      ]);
    }
  }

  private limpiarMensajes(): void {
    this.error.set(null);
    this.ok.set(null);
  }

  private async cargarTablero(mes: string): Promise<void> {
    try {
      const lista = await this.api.tablero(mes);
      if (mes !== this.mes()) return;
      this.tablero.set(lista);
      if (!this.elegidaId() || !lista.some((f) => f.id === this.elegidaId())) {
        // Primero la que se carga sesión por sesión (como OSEP).
        const preferida = lista.find((f) => f.cargaAsistida) ?? lista[0];
        this.elegidaId.set(preferida?.id ?? null);
      }
    } catch (e) {
      this.error.set(mensajeDeError(e, 'No se pudieron cargar las obras sociales.'));
    }
  }

  private async cargarPestana(id: string | null, mes: string, pestana: Pestana): Promise<void> {
    const f = this.tablero()?.find((t) => t.id === id);
    if (!id || !f?.cargaAsistida) return;
    const vigente = () =>
      id === this.elegidaId() && mes === this.mes() && pestana === this.pestana();
    try {
      if (pestana === 'carga') {
        const d = await this.api.carga(id, mes);
        if (vigente()) this.carga.set(d);
      } else if (pestana === 'pedidos') {
        const d = await this.api.pedidos(id, mes);
        if (vigente()) this.pedidos.set(d);
      } else if (pestana === 'resumen') {
        const d = await this.api.resumen(id, mes);
        if (vigente()) this.resumen.set(d);
      }
    } catch (e) {
      this.error.set(mensajeDeError(e));
    }
  }
}
