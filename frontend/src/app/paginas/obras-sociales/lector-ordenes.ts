import { Component, computed, inject, input, OnDestroy, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { mensajeDeError, ObrasSocialesApi, OrdenesApi } from '../../core/api/api';
import type { PedidoMes } from '../../core/api/modelos';
import { leerOrden, type LecturaOrden } from './lectura';
import { achicarFoto, LectorOcr } from './ocr';

type EstadoFoto = 'leyendo' | 'revisar' | 'guardando' | 'guardada' | 'error';

/** Una foto de orden subida, con lo que se leyó y lo que la persona corrige. */
export interface FotoOrden {
  clave: string;
  nombreArchivo: string;
  /** La foto ya achicada (la que se sube). */
  foto: Blob | null;
  url: string | null;
  estado: EstadoFoto;
  aviso: string;
  lectura: LecturaOrden | null;
  pacienteId: string;
  numero: string;
  fechaEmision: string;
  sesiones: number | null;
  error: string | null;
}

/** Qué se va a hacer con la orden al guardar. */
export function destinoOrden(
  f: Pick<FotoOrden, 'pacienteId' | 'numero'>,
  pedidos: PedidoMes[],
): { tipo: 'completar' | 'misma' | 'nueva'; ordenId: string | null } | null {
  const p = pedidos.find((x) => x.paciente.id === f.pacienteId);
  if (!p) return null;
  const numero = f.numero.trim();
  if (p.orden && numero && p.orden.numero === numero) return { tipo: 'misma', ordenId: p.orden.id };
  if (p.orden && !p.orden.numero) return { tipo: 'completar', ordenId: p.orden.id };
  return { tipo: 'nueva', ordenId: null };
}

let siguiente = 0;

/**
 * Fotos de órdenes autorizadas desde la galería del celular (varias a la vez).
 * Cada foto se lee en el navegador y propone paciente, número, fecha y sesiones;
 * al guardar completa la orden pedida (o crea una) y le deja la foto.
 */
@Component({
  selector: 'app-lector-ordenes',
  imports: [FormsModule],
  templateUrl: './lector-ordenes.html',
  styleUrl: './lectores.scss',
})
export class LectorOrdenes implements OnDestroy {
  private readonly api = inject(ObrasSocialesApi);
  private readonly ordenes = inject(OrdenesApi);

  readonly financiadorId = input.required<string>();
  readonly nombreFinanciador = input.required<string>();
  readonly pedidos = input.required<PedidoMes[]>();
  readonly hoy = input.required<string>();
  readonly guardado = output<void>();

  protected readonly fotos = signal<FotoOrden[]>([]);
  protected readonly ocupado = signal(false);
  protected readonly pacientes = computed(() =>
    [...this.pedidos()].sort((a, b) =>
      `${a.paciente.apellido} ${a.paciente.nombre}`.localeCompare(
        `${b.paciente.apellido} ${b.paciente.nombre}`,
        'es',
      ),
    ),
  );
  protected readonly paraGuardar = computed(
    () => this.fotos().filter((f) => f.estado === 'revisar' && this.completa(f)).length,
  );
  private readonly lector = new LectorOcr('spa');

  ngOnDestroy(): void {
    for (const f of this.fotos()) if (f.url) URL.revokeObjectURL(f.url);
    void this.lector.terminar();
  }

  protected async elegir(ev: Event): Promise<void> {
    const campo = ev.target as HTMLInputElement;
    const archivos = [...(campo.files ?? [])];
    campo.value = '';
    if (!archivos.length) return;
    const nuevas: FotoOrden[] = archivos.map((a) => ({
      clave: `fo${++siguiente}`,
      nombreArchivo: a.name,
      foto: null,
      url: null,
      estado: 'leyendo',
      aviso: 'En espera…',
      lectura: null,
      pacienteId: '',
      numero: '',
      fechaEmision: '',
      sesiones: null,
      error: null,
    }));
    this.fotos.update((l) => [...l, ...nuevas]);
    // De a una: el lector usa bastante memoria en el celular.
    for (const [i, archivo] of archivos.entries()) await this.leer(nuevas[i]!.clave, archivo);
  }

  private async leer(clave: string, archivo: File): Promise<void> {
    const cambiar = (c: Partial<FotoOrden>) =>
      this.fotos.update((l) => l.map((f) => (f.clave === clave ? { ...f, ...c } : f)));
    try {
      const foto = await achicarFoto(archivo);
      cambiar({ foto, url: URL.createObjectURL(foto), aviso: 'Preparando el lector…' });
      const { texto } = await this.lector.leerOrden(foto, (aviso) => cambiar({ aviso }));
      const pacientes = this.pedidos().map((p) => ({
        id: p.paciente.id,
        dni: p.paciente.dni,
        nroAfiliado: p.paciente.nroAfiliado,
      }));
      const lectura = leerOrden(texto, pacientes, this.hoy());
      cambiar({
        estado: 'revisar',
        aviso: '',
        lectura,
        pacienteId: lectura.pacienteId ?? '',
        numero: lectura.numero,
        fechaEmision: lectura.fechaEmision,
        sesiones: lectura.sesiones,
      });
    } catch (e) {
      cambiar({
        estado: 'revisar',
        aviso: '',
        error:
          e instanceof Error && /fetch|network|load/i.test(e.message)
            ? 'No se pudo cargar el lector (hace falta internet la primera vez). Completá los datos a mano.'
            : 'No se pudo leer la foto. Completá los datos a mano.',
      });
    }
  }

  protected cambiar(f: FotoOrden, c: Partial<FotoOrden>): void {
    this.fotos.update((l) => l.map((x) => (x.clave === f.clave ? { ...x, ...c } : x)));
  }

  protected quitar(f: FotoOrden): void {
    if (f.url) URL.revokeObjectURL(f.url);
    this.fotos.update((l) => l.filter((x) => x.clave !== f.clave));
  }

  protected completa(f: FotoOrden): boolean {
    return !!(f.foto && f.pacienteId && f.numero.trim() && f.fechaEmision);
  }

  protected destino(f: FotoOrden) {
    return destinoOrden(f, this.pedidos());
  }

  protected textoDestino(f: FotoOrden): string {
    const d = this.destino(f);
    if (!d) return '';
    if (d.tipo === 'misma') return 'Se agrega la foto a la orden que ya tiene ese número.';
    if (d.tipo === 'completar') return 'Completa la orden que estaba pedida.';
    return 'Se crea una orden nueva.';
  }

  protected reconocido(f: FotoOrden): string {
    const por = f.lectura?.pacienteId === f.pacienteId ? f.lectura.por : null;
    if (por === 'dni') return 'Reconocido por el DNI';
    if (por === 'dni_aproximado') return 'Reconocido por el DNI (con un dígito distinto)';
    if (por === 'afiliado') return 'Reconocido por el n.º de afiliado';
    return '';
  }

  /** Guarda todas las que están completas, de a una. */
  protected async guardarTodas(): Promise<void> {
    this.ocupado.set(true);
    let alguna = false;
    try {
      for (const f of this.fotos()) {
        if (f.estado !== 'revisar' || !this.completa(f)) continue;
        if (await this.guardar(f)) alguna = true;
      }
    } finally {
      this.ocupado.set(false);
      if (alguna) this.guardado.emit();
    }
  }

  private async guardar(f: FotoOrden): Promise<boolean> {
    const d = this.destino(f);
    if (!d || !f.foto) return false;
    this.cambiar(f, { estado: 'guardando', error: null });
    try {
      const numero = f.numero.trim();
      const sesiones = f.sesiones && f.sesiones > 0 ? f.sesiones : undefined;
      let ordenId = d.ordenId;
      if (d.tipo === 'completar') {
        await this.ordenes.actualizar(ordenId!, {
          numero,
          fechaEmision: f.fechaEmision,
          ...(sesiones ? { sesiones } : {}),
        });
      } else if (d.tipo === 'nueva') {
        const p = this.pedidos().find((x) => x.paciente.id === f.pacienteId)!;
        const orden = await this.ordenes.crear({
          pacienteId: f.pacienteId,
          financiadorId: this.financiadorId(),
          numero,
          fechaEmision: f.fechaEmision,
          profesionalId: p.profesionales.length === 1 ? p.profesionales[0]!.id : null,
          ...(sesiones ? { sesiones } : {}),
        });
        ordenId = orden.id;
      }
      await this.api.subirFotoOrden(ordenId!, f.foto);
      this.cambiar(f, { estado: 'guardada' });
      return true;
    } catch (e) {
      this.cambiar(f, { estado: 'revisar', error: mensajeDeError(e, 'No se pudo guardar.') });
      return false;
    }
  }

  protected limpiarGuardadas(): void {
    for (const f of this.fotos()) if (f.estado === 'guardada' && f.url) URL.revokeObjectURL(f.url);
    this.fotos.update((l) => l.filter((f) => f.estado !== 'guardada'));
  }

  protected readonly hayGuardadas = computed(() =>
    this.fotos().some((f) => f.estado === 'guardada'),
  );
}
