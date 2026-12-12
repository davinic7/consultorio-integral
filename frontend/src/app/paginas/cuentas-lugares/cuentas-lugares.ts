import { Component, inject, OnInit, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { LugaresApi, mensajeDeError } from '../../core/api/api';
import type {
  ConvenioLugar,
  CuentaLugar,
  DatosConvenio,
  FrecuenciaPago,
  PeriodoLugar,
} from '../../core/api/modelos';
import { plata } from '../../core/cobros';
import { hoyEn, rangoLegible } from '../../core/fechas';
import { ResultadoAccion } from '../../core/formulario/resultado-accion';

const NOMBRE_FRECUENCIA: Record<FrecuenciaPago, string> = {
  semanal: 'por semana',
  quincenal: 'por quincena',
  mensual: 'por mes',
};

/** Número del formulario: vacío es «no se usa». */
function numero(texto: string): number | null {
  const limpio = texto.trim().replace(',', '.');
  return limpio === '' ? null : Number(limpio);
}

/**
 * Talita Note: lo que se le pasa a cada lugar donde atiende el profesional. Cada lugar
 * tiene su convenio (porcentaje, monto fijo, monto por sesión o el valor de N
 * sesiones, semanal, quincenal o mensual) y la cuenta del período en curso y del
 * anterior, con la marca de pagado.
 */
@Component({
  selector: 'app-cuentas-lugares',
  imports: [ReactiveFormsModule, RouterLink, ResultadoAccion],
  templateUrl: './cuentas-lugares.html',
  styleUrl: './cuentas-lugares.scss',
})
export class CuentasLugares implements OnInit {
  private readonly api = inject(LugaresApi);

  protected readonly cuentas = signal<CuentaLugar[]>([]);
  protected readonly cargando = signal(true);
  protected readonly error = signal<string | null>(null);
  /** Lugar cuyo convenio se está cargando o cambiando. */
  protected readonly editando = signal<string | null>(null);
  protected readonly guardando = signal(false);
  protected readonly errorForm = signal<string | null>(null);
  protected readonly guardado = signal<string | null>(null);

  protected readonly plata = plata;
  protected readonly rango = rangoLegible;

  protected readonly form = inject(NonNullableFormBuilder).group({
    vigenteDesde: [hoyEn(), Validators.required],
    porcentaje: ['', Validators.pattern(/^\s*\d{1,3}([.,]\d{1,2})?\s*$/)],
    montoFijo: ['', Validators.pattern(/^\s*\d+([.,]\d{1,2})?\s*$/)],
    montoPorSesion: ['', Validators.pattern(/^\s*\d+([.,]\d{1,2})?\s*$/)],
    sesionesEquivalentes: ['', Validators.pattern(/^\s*\d{1,3}\s*$/)],
    frecuencia: ['mensual' as FrecuenciaPago],
    nota: ['', Validators.maxLength(200)],
  });

  async ngOnInit(): Promise<void> {
    await this.cargar();
  }

  private async cargar(): Promise<void> {
    try {
      this.cuentas.set(await this.api.cuentas());
      this.error.set(null);
    } catch (e) {
      this.error.set(mensajeDeError(e, 'No se pudieron cargar las cuentas.'));
    } finally {
      this.cargando.set(false);
    }
  }

  /** «20 % de lo cobrado + $ 5.000 fijos, por mes». */
  protected resumen(c: ConvenioLugar): string {
    const partes: string[] = [];
    if (c.porcentaje) partes.push(`${c.porcentaje} % de lo cobrado`);
    if (c.montoFijo) partes.push(`${plata(c.montoFijo)} fijos`);
    if (c.montoPorSesion) partes.push(`${plata(c.montoPorSesion)} por sesión`);
    if (c.sesionesEquivalentes)
      partes.push(
        c.sesionesEquivalentes === 1
          ? 'el valor de 1 sesión'
          : `el valor de ${c.sesionesEquivalentes} sesiones`,
      );
    const que = partes.length ? partes.join(' + ') : 'nada';
    return `${que}, ${NOMBRE_FRECUENCIA[c.frecuencia]}`;
  }

  protected editar(cuenta: CuentaLugar): void {
    const c = cuenta.convenio;
    this.form.setValue({
      vigenteDesde: hoyEn(),
      porcentaje: c?.porcentaje?.toString() ?? '',
      montoFijo: c?.montoFijo?.toString() ?? '',
      montoPorSesion: c?.montoPorSesion?.toString() ?? '',
      sesionesEquivalentes: c?.sesionesEquivalentes?.toString() ?? '',
      frecuencia: c?.frecuencia ?? 'mensual',
      nota: c?.nota ?? '',
    });
    this.errorForm.set(null);
    this.editando.set(cuenta.lugar.id);
  }

  protected cancelar(): void {
    this.editando.set(null);
    this.errorForm.set(null);
  }

  protected async guardar(salaId: string): Promise<void> {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.errorForm.set('Revisá los números: sin letras ni símbolos.');
      return;
    }
    const v = this.form.getRawValue();
    const datos: DatosConvenio = {
      porcentaje: numero(v.porcentaje),
      montoFijo: numero(v.montoFijo),
      montoPorSesion: numero(v.montoPorSesion),
      sesionesEquivalentes: numero(v.sesionesEquivalentes),
      frecuencia: v.frecuencia,
      nota: v.nota.trim() || null,
    };
    if (
      !datos.porcentaje &&
      !datos.montoFijo &&
      !datos.montoPorSesion &&
      !datos.sesionesEquivalentes
    ) {
      this.errorForm.set('Cargá al menos una forma de pago.');
      return;
    }
    this.guardando.set(true);
    this.errorForm.set(null);
    try {
      await this.api.guardarConvenio(salaId, v.vigenteDesde, datos);
      this.editando.set(null);
      this.guardado.set('Convenio guardado.');
      await this.cargar();
    } catch (e) {
      this.errorForm.set(mensajeDeError(e));
    } finally {
      this.guardando.set(false);
    }
  }

  protected async quitarConvenio(cuenta: CuentaLugar): Promise<void> {
    const c = cuenta.convenio;
    if (!c) return;
    if (!confirm(`¿Quitar el convenio con ${cuenta.lugar.nombre}? Los pagos marcados quedan.`))
      return;
    try {
      await this.api.borrarConvenio(cuenta.lugar.id, c.vigenteDesde);
      this.editando.set(null);
      await this.cargar();
    } catch (e) {
      this.error.set(mensajeDeError(e));
    }
  }

  protected async marcarPagado(salaId: string, p: PeriodoLugar): Promise<void> {
    try {
      await this.api.marcarPagado(salaId, { desde: p.desde, hasta: p.hasta, monto: p.aPasar });
      await this.cargar();
    } catch (e) {
      this.error.set(mensajeDeError(e));
    }
  }

  protected async desmarcar(p: PeriodoLugar): Promise<void> {
    if (!p.pago) return;
    try {
      await this.api.desmarcarPago(p.pago.id);
      await this.cargar();
    } catch (e) {
      this.error.set(mensajeDeError(e));
    }
  }
}
