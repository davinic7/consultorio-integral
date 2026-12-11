import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { mensajeDeError, ObrasSocialesApi } from '../../core/api/api';
import type {
  CruceObraSocial,
  DatosPagoObraSocial,
  EstadoCruce,
  PeriodoCruce,
} from '../../core/api/modelos';
import { AuthService } from '../../core/auth/auth.service';
import { nombreMes, plata } from '../../core/cobros';

export const NOMBRE_CRUCE: Record<EstadoCruce, string> = {
  sin_presentar: 'Sin presentar',
  esperando: 'Esperando el pago',
  atrasado: 'Pago atrasado',
  pagado: 'Pagado',
  pagado_de_menos: 'Pagaron de menos',
  pagado_de_mas: 'Pagaron de más',
};

/** Clase de .oc-estado para cada estado del cruce. */
export const CLASE_CRUCE: Record<EstadoCruce, string> = {
  sin_presentar: 'oc-estado',
  esperando: 'oc-estado oc-estado--info',
  atrasado: 'oc-estado oc-estado--error',
  pagado: 'oc-estado oc-estado--ok',
  pagado_de_menos: 'oc-estado oc-estado--aviso',
  pagado_de_mas: 'oc-estado oc-estado--aviso',
};

const dmy = (f: string) => `${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(0, 4)}`;

/** Una línea con quién paga, cuánto descuenta y cuánto suele tardar. */
export function textoQuienPaga(f: CruceObraSocial['financiador']): string {
  const partes = [`Paga ${f.pagaPor || f.nombre}`];
  if (f.descuentoPago) partes.push(`descuenta el ${f.descuentoPago.toLocaleString('es-AR')}%`);
  if (f.diasEsperaPago !== null)
    partes.push(`suele pagar ${f.diasEsperaPago} días después de terminado el mes`);
  return `${partes.join(', ')}.`;
}

/** Al lado del estado: para cuándo se espera el pago, si ya hay plazo cargado. */
export function textoEspera(estado: EstadoCruce | null, esperadoPara: string | null): string {
  if (!esperadoPara) return '';
  if (estado === 'esperando') return `Se espera para el ${dmy(esperadoPara)}`;
  if (estado === 'atrasado') return `Se esperaba para el ${dmy(esperadoPara)}`;
  return '';
}

/** Pago a registrar para un mes, como lo edita la persona. */
export interface FormPago {
  mes: string;
  profesionalId: string;
  fecha: string;
  montoBruto: number | null;
  descuentos: number | null;
  sesiones: number | null;
  referencia: string;
  observaciones: string;
  darPorCobradas: boolean;
}

export function pagoNuevo(periodo: PeriodoCruce, hoy: string): FormPago {
  return {
    mes: periodo.mes,
    profesionalId: '',
    fecha: hoy,
    montoBruto: null,
    descuentos: null,
    sesiones: null,
    referencia: '',
    observaciones: '',
    darPorCobradas: true,
  };
}

/** Lo que se manda a la API, o un mensaje si falta algo. */
export function datosDePago(f: FormPago): DatosPagoObraSocial | string {
  if (!f.montoBruto || f.montoBruto <= 0) return 'Poné cuánto pagaron, antes de descuentos.';
  if (!f.fecha) return 'Poné la fecha en que llegó el pago.';
  if ((f.descuentos ?? 0) > f.montoBruto)
    return 'Los descuentos no pueden ser más que lo que pagaron.';
  return {
    mes: f.mes,
    profesionalId: f.profesionalId || null,
    fecha: f.fecha,
    montoBruto: f.montoBruto,
    descuentos: f.descuentos ?? 0,
    sesiones: f.sesiones ?? null,
    referencia: f.referencia.trim() || null,
    observaciones: f.observaciones.trim() || null,
    darPorCobradas: f.darPorCobradas,
  };
}

/**
 * Cruce de pagos de una obra social (decisiones.md §29): por mes y profesional,
 * lo atendido y presentado, lo que se esperaba cobrar según los valores
 * cargados y lo que pagó la obra social o quien paga por ella (como el Colegio
 * de Psicólogos con OSEP), que llega meses después.
 */
@Component({
  selector: 'app-cruce-pagos',
  imports: [FormsModule, RouterLink],
  templateUrl: './cruce-pagos.html',
  styleUrl: './cruce-pagos.scss',
})
export class CrucePagos {
  readonly financiadorId = input.required<string>();

  private readonly api = inject(ObrasSocialesApi);
  private readonly auth = inject(AuthService);

  protected readonly esAdmin = computed(() => this.auth.sesion()?.rol === 'admin');
  protected readonly datos = signal<CruceObraSocial | null>(null);
  protected readonly form = signal<FormPago | null>(null);
  protected readonly borrando = signal<string | null>(null);
  protected readonly ocupado = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly ok = signal<string | null>(null);

  protected readonly conDescuento = computed(() => !!this.datos()?.financiador.descuentoPago);
  protected readonly faltaConfigurar = computed(() => {
    const f = this.datos()?.financiador;
    return !!f && !f.pagaPor && f.diasEsperaPago === null;
  });

  protected readonly nombreCruce = NOMBRE_CRUCE;
  protected readonly claseCruce = CLASE_CRUCE;
  protected readonly nombreMes = nombreMes;
  protected readonly plata = plata;
  protected readonly dmy = dmy;
  protected readonly textoQuienPaga = textoQuienPaga;
  protected readonly textoEspera = textoEspera;

  constructor() {
    effect(() => {
      const id = this.financiadorId();
      untracked(() => {
        this.datos.set(null);
        this.form.set(null);
        void this.cargar(id);
      });
    });
  }

  protected abrirPago(p: PeriodoCruce): void {
    this.form.set(pagoNuevo(p, this.datos()?.hoy ?? ''));
    this.error.set(null);
    this.ok.set(null);
  }

  protected async guardarPago(): Promise<void> {
    const f = this.form();
    if (!f) return;
    const datos = datosDePago(f);
    if (typeof datos === 'string') {
      this.error.set(datos);
      return;
    }
    this.ocupado.set(true);
    this.error.set(null);
    try {
      const r = await this.api.registrarPago(this.financiadorId(), datos);
      this.form.set(null);
      this.ok.set(
        r.sesionesCobradas
          ? `Pago guardado. ${r.sesionesCobradas === 1 ? 'Quedó cobrada 1 sesión' : `Quedaron cobradas ${r.sesionesCobradas} sesiones`}.`
          : 'Pago guardado.',
      );
      await this.cargar(this.financiadorId());
    } catch (e) {
      this.error.set(mensajeDeError(e, 'No se pudo guardar el pago.'));
    } finally {
      this.ocupado.set(false);
    }
  }

  protected async borrarPago(id: string): Promise<void> {
    this.ocupado.set(true);
    this.error.set(null);
    try {
      await this.api.borrarPago(id);
      this.borrando.set(null);
      this.ok.set(
        'Pago borrado. Las sesiones que había dado por cobradas vuelven a estar por cobrar.',
      );
      await this.cargar(this.financiadorId());
    } catch (e) {
      this.error.set(mensajeDeError(e, 'No se pudo borrar el pago.'));
    } finally {
      this.ocupado.set(false);
    }
  }

  private async cargar(id: string): Promise<void> {
    try {
      const d = await this.api.cruce(id);
      if (id === this.financiadorId()) this.datos.set(d);
    } catch (e) {
      this.error.set(mensajeDeError(e, 'No se pudo armar el cruce de pagos.'));
    }
  }
}
