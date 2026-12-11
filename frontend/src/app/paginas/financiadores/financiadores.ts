import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { FinanciadoresApi, mensajeDeError, PreciosApi } from '../../core/api/api';
import type { DatosFinanciador, Financiador, Precio, TipoFinanciador } from '../../core/api/modelos';
import { AuthService } from '../../core/auth/auth.service';
import { tieneModulo } from '../../core/auth/modulos';
import { puede } from '../../core/auth/roles';
import { plata } from '../../core/cobros';
import { ahoraEn } from '../../core/fechas';
import { CampoFormato } from '../../core/formulario/campo-formato';
import { ResultadoAccion } from '../../core/formulario/resultado-accion';

export const NOMBRE_TIPO: Record<TipoFinanciador, string> = {
  obra_social: 'Obra social',
  prepaga: 'Prepaga',
  particular: 'Particular',
};

const nuloSiVacio = (v: number | null | string) =>
  v === null || v === '' || Number.isNaN(Number(v)) ? null : Number(v);

/**
 * Obras sociales y prepagas del centro con sus reglas, y el valor de la
 * sesión de cada una (y de particular) con su historial. Las ven todos; las
 * administra el admin. Las órdenes y los tokens se cargan en cobros y en la ficha.
 */
@Component({
  selector: 'app-financiadores',
  imports: [ReactiveFormsModule, RouterLink, CampoFormato, ResultadoAccion],
  templateUrl: './financiadores.html',
  styles: `
    .reglas {
      display: flex;
      flex-wrap: wrap;
      gap: 0.375rem;
      margin-top: 0.375rem;
    }
    .item {
      flex-wrap: wrap;
    }
    .item__datos {
      flex: 1 1 260px;
      min-width: 0;
    }
    .item__nombre {
      font-weight: 600;
    }
    .opciones {
      display: flex;
      flex-wrap: wrap;
      gap: 0 1.5rem;
    }
    .form {
      display: flex;
      flex-direction: column;
      gap: 1rem;
    }
    .tarifas {
      display: flex;
      flex-direction: column;
      gap: 0.75rem;
    }
    .num {
      text-align: right !important;
      white-space: nowrap;
    }
    .form-precio {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
      align-items: end;
      gap: 0.75rem;
    }
    .form-precio .acciones {
      grid-column: 1 / -1;
    }
  `,
})
export class Financiadores implements OnInit {
  private readonly api = inject(FinanciadoresApi);
  private readonly auth = inject(AuthService);

  private readonly preciosApi = inject(PreciosApi);
  protected readonly esAdmin = computed(() => this.auth.sesion()?.rol === 'admin');
  protected readonly vePrecios = computed(
    () =>
      puede(this.auth.sesion()?.rol, 'admin', 'recepcion') &&
      tieneModulo(this.auth.sesion(), 'cobros'),
  );
  protected readonly precios = signal<Precio[]>([]);
  protected readonly errorPrecio = signal<string | null>(null);
  protected readonly avisoPrecio = signal<string | null>(null);
  protected readonly plata = plata;
  protected readonly fechaCorta = (f: string) => f.split('-').reverse().join('/');
  /** Valor vigente y próximo aumento de cada cobertura (particular primero). */
  protected readonly tarifas = computed(() => {
    const coberturas = [
      { id: null as string | null, nombre: 'Particular' },
      ...this.financiadores().filter((f) => f.activo).map((f) => ({ id: f.id as string | null, nombre: f.nombre })),
    ];
    return coberturas.map((c) => {
      const suyos = this.precios().filter((p) => (p.financiador?.id ?? null) === c.id);
      return {
        ...c,
        vigente: suyos.find((p) => p.vigente) ?? null,
        proximos: suyos.filter((p) => p.futuro).reverse(),
        historial: suyos.filter((p) => !p.vigente && !p.futuro),
      };
    });
  });
  protected readonly formPrecio = inject(NonNullableFormBuilder).group({
    financiadorId: [''],
    monto: [null as number | null, [Validators.required, Validators.min(0)]],
    vigenteDesde: [ahoraEn(this.auth.sesion()?.centro?.zonaHoraria).fecha, Validators.required],
  });
  protected readonly financiadores = signal<Financiador[]>([]);
  protected readonly verInactivos = signal(false);
  protected readonly editando = signal<Financiador | null>(null);
  protected readonly guardando = signal(false);
  protected readonly error = signal<string | null>(null);
  /** Resultado del formulario de alta/edición, junto a su botón. */
  protected readonly errorForm = signal<string | null>(null);
  protected readonly guardado = signal<string | null>(null);
  protected readonly nombreTipo = NOMBRE_TIPO;
  protected readonly tipos = Object.keys(NOMBRE_TIPO) as TipoFinanciador[];

  protected readonly form = inject(NonNullableFormBuilder).group({
    nombre: ['', [Validators.required, Validators.maxLength(120)]],
    tipo: ['obra_social' as TipoFinanciador],
    codigoPrestacion: ['', Validators.maxLength(40)],
    requiereOrden: [false],
    requiereToken: [false],
    maxSesionesSemana: [null as number | null, [Validators.min(1), Validators.max(14)]],
    diasValidezOrden: [null as number | null, [Validators.min(1), Validators.max(365)]],
    sesionesSemanaIdeal: [null as number | null, [Validators.min(1), Validators.max(14)]],
    maxSesionesMes: [null as number | null, [Validators.min(1), Validators.max(62)]],
    sesionesPorOrden: [null as number | null, [Validators.min(1), Validators.max(100)]],
    edadSinToken: [null as number | null, [Validators.min(1), Validators.max(120)]],
    diasGraciaCarga: [null as number | null, [Validators.min(0), Validators.max(28)]],
    corteAutorizacion: [null as number | null, [Validators.min(1), Validators.max(39)]],
    cargaAsistida: [false],
    instruccionesCarga: ['', Validators.maxLength(500)],
    pagaPor: ['', Validators.maxLength(120)],
    descuentoPago: [null as number | null, [Validators.min(0), Validators.max(99.99)]],
    diasEsperaPago: [null as number | null, [Validators.min(0), Validators.max(365)]],
    observaciones: ['', Validators.maxLength(500)],
  });

  ngOnInit(): void {
    void this.cargar();
    if (this.vePrecios()) void this.cargarPrecios();
  }

  protected async agregarPrecio(): Promise<void> {
    if (this.formPrecio.invalid) {
      this.formPrecio.markAllAsTouched();
      return;
    }
    const v = this.formPrecio.getRawValue();
    this.errorPrecio.set(null);
    this.avisoPrecio.set(null);
    try {
      const r = await this.preciosApi.crear({
        financiadorId: v.financiadorId || null,
        monto: Number(v.monto),
        vigenteDesde: v.vigenteDesde,
      });
      this.formPrecio.patchValue({ monto: null });
      this.avisoPrecio.set(
        r.recalculadas
          ? `Valor guardado. Se actualizaron ${r.recalculadas} sesiones sin cobrar desde esa fecha.`
          : 'Valor guardado.',
      );
      await this.cargarPrecios();
    } catch (e) {
      this.errorPrecio.set(mensajeDeError(e));
    }
  }

  protected async borrarPrecio(p: Precio): Promise<void> {
    this.errorPrecio.set(null);
    try {
      await this.preciosApi.borrar(p.id);
      await this.cargarPrecios();
    } catch (e) {
      this.errorPrecio.set(mensajeDeError(e));
    }
  }

  private async cargarPrecios(): Promise<void> {
    try {
      this.precios.set(await this.preciosApi.listar());
    } catch (e) {
      this.errorPrecio.set(mensajeDeError(e, 'No se pudieron cargar los valores de la sesión.'));
    }
  }

  protected alternarInactivos(): void {
    this.verInactivos.update((v) => !v);
    void this.cargar();
  }

  protected editar(f: Financiador): void {
    this.editando.set(f);
    this.form.reset({
      nombre: f.nombre,
      tipo: f.tipo,
      codigoPrestacion: f.codigoPrestacion ?? '',
      requiereOrden: f.requiereOrden,
      requiereToken: f.requiereToken,
      maxSesionesSemana: f.maxSesionesSemana,
      diasValidezOrden: f.diasValidezOrden,
      sesionesSemanaIdeal: f.sesionesSemanaIdeal,
      maxSesionesMes: f.maxSesionesMes,
      sesionesPorOrden: f.sesionesPorOrden,
      edadSinToken: f.edadSinToken,
      diasGraciaCarga: f.diasGraciaCarga,
      corteAutorizacion: f.corteAutorizacion,
      cargaAsistida: f.cargaAsistida,
      instruccionesCarga: f.instruccionesCarga ?? '',
      pagaPor: f.pagaPor ?? '',
      descuentoPago: f.descuentoPago,
      diasEsperaPago: f.diasEsperaPago,
      observaciones: f.observaciones ?? '',
    });
    this.error.set(null);
  }

  protected cancelar(): void {
    this.editando.set(null);
    this.form.reset();
  }

  protected async guardar(): Promise<void> {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const v = this.form.getRawValue();
    const datos: DatosFinanciador = {
      nombre: v.nombre.trim(),
      tipo: v.tipo,
      codigoPrestacion: v.codigoPrestacion.trim() || null,
      requiereOrden: v.requiereOrden,
      requiereToken: v.requiereToken,
      maxSesionesSemana: nuloSiVacio(v.maxSesionesSemana),
      diasValidezOrden: nuloSiVacio(v.diasValidezOrden),
      sesionesSemanaIdeal: nuloSiVacio(v.sesionesSemanaIdeal),
      maxSesionesMes: nuloSiVacio(v.maxSesionesMes),
      sesionesPorOrden: nuloSiVacio(v.sesionesPorOrden),
      edadSinToken: nuloSiVacio(v.edadSinToken),
      diasGraciaCarga: nuloSiVacio(v.diasGraciaCarga),
      corteAutorizacion: nuloSiVacio(v.corteAutorizacion),
      cargaAsistida: v.cargaAsistida,
      instruccionesCarga: v.instruccionesCarga.trim() || null,
      pagaPor: v.pagaPor.trim() || null,
      descuentoPago: nuloSiVacio(v.descuentoPago),
      diasEsperaPago: nuloSiVacio(v.diasEsperaPago),
      observaciones: v.observaciones.trim() || null,
    };
    this.guardando.set(true);
    this.errorForm.set(null);
    this.guardado.set(null);
    try {
      const actual = this.editando();
      if (actual) await this.api.actualizar(actual.id, datos);
      else await this.api.crear(datos);
      this.cancelar();
      this.guardado.set(actual ? 'Cambios guardados.' : 'Obra social agregada.');
      await this.cargar();
    } catch (e) {
      this.errorForm.set(mensajeDeError(e));
    } finally {
      this.guardando.set(false);
    }
  }

  protected async alternarActivo(f: Financiador): Promise<void> {
    try {
      await this.api.actualizar(f.id, { activo: !f.activo });
      await this.cargar();
    } catch (e) {
      this.error.set(mensajeDeError(e));
    }
  }

  private async cargar(): Promise<void> {
    try {
      this.financiadores.set(await this.api.listar(this.verInactivos()));
    } catch (e) {
      this.error.set(mensajeDeError(e, 'No se pudieron cargar las obras sociales.'));
    }
  }
}
