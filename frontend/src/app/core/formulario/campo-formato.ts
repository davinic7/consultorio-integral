import { Directive, ElementRef, forwardRef, inject, input } from '@angular/core';
import {
  type AbstractControl,
  type ControlValueAccessor,
  NG_VALIDATORS,
  NG_VALUE_ACCESSOR,
  type ValidationErrors,
  type Validator,
} from '@angular/forms';
import {
  cuitValido,
  esSignificativo,
  formatear,
  posicionTras,
  significativosAntes,
  soloDigitos,
  type TipoFormato,
  valorDe,
  visibleDe,
} from './formato';

const MODO_TECLADO: Record<TipoFormato, string> = {
  cuit: 'numeric',
  dni: 'numeric',
  telefono: 'tel',
  monto: 'decimal',
};

/**
 * Formatea el campo mientras se escribe: `<input appFormato="cuit" formControlName="cuit">`.
 * Funciona con formControlName y con ngModel. Lo que se ve lleva guiones y puntos;
 * al formulario llega el valor limpio (ver `formato.ts`). El cursor queda donde
 * estaba aunque se agreguen separadores.
 *
 * También valida: CUIT con dígito verificador ({ cuit: true }) y DNI de 6 a 10
 * dígitos ({ dni: true }). Un campo vacío no da error (para eso, `required`).
 */
@Directive({
  selector: 'input[appFormato]',
  host: {
    '[attr.inputmode]': 'modoTeclado()',
    autocomplete: 'off',
    '(input)': 'alEscribir($event)',
    '(keydown)': 'alTeclear($event)',
    '(blur)': 'alSalir()',
  },
  providers: [
    { provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => CampoFormato), multi: true },
    { provide: NG_VALIDATORS, useExisting: forwardRef(() => CampoFormato), multi: true },
  ],
})
export class CampoFormato implements ControlValueAccessor, Validator {
  readonly appFormato = input.required<TipoFormato>();

  private readonly el = inject<ElementRef<HTMLInputElement>>(ElementRef).nativeElement;
  private avisar: (v: unknown) => void = () => undefined;
  private tocado: () => void = () => undefined;

  protected modoTeclado(): string {
    return MODO_TECLADO[this.appFormato()];
  }

  writeValue(valor: unknown): void {
    this.el.value = visibleDe(this.appFormato(), valor);
  }

  registerOnChange(fn: (v: unknown) => void): void {
    this.avisar = fn;
  }

  registerOnTouched(fn: () => void): void {
    this.tocado = fn;
  }

  setDisabledState(deshabilitado: boolean): void {
    this.el.disabled = deshabilitado;
  }

  validate(control: AbstractControl): ValidationErrors | null {
    const v = control.value;
    if (v === null || v === undefined || v === '') return null;
    switch (this.appFormato()) {
      case 'cuit':
        return cuitValido(String(v)) ? null : { cuit: true };
      case 'dni': {
        const n = soloDigitos(String(v)).length;
        return n >= 6 && n <= 10 ? null : { dni: true };
      }
      default:
        return null;
    }
  }

  protected alTeclear(e: KeyboardEvent): void {
    // Borrar sobre un separador ("30.|111"): se salta el separador y borra el dígito.
    if (e.key === 'Backspace' || e.key === 'Delete') {
      const pos = this.el.selectionStart;
      if (pos === null || pos !== this.el.selectionEnd) return;
      const tipo = this.appFormato();
      const atras = e.key === 'Backspace';
      let p = pos;
      const separador = (i: number) =>
        i >= 0 && i < this.el.value.length && !esSignificativo(this.el.value[i], tipo);
      while (separador(atras ? p - 1 : p)) p += atras ? -1 : 1;
      if (p !== pos) this.el.setSelectionRange(p, p);
      return;
    }
    // En montos, el punto del teclado numérico se toma como coma decimal.
    if (this.appFormato() !== 'monto' || e.key !== '.' || e.code !== 'NumpadDecimal') return;
    e.preventDefault();
    const ini = this.el.selectionStart ?? this.el.value.length;
    const fin = this.el.selectionEnd ?? ini;
    this.el.setRangeText(',', ini, fin, 'end');
    this.aplicar();
  }

  protected alEscribir(e: Event): void {
    const tipo = this.appFormato();
    // Pegado de un monto con punto decimal ("12500.50", de una planilla).
    if (
      tipo === 'monto' &&
      (e as InputEvent).inputType === 'insertFromPaste' &&
      /^\s*\$?\s*\d+\.\d{1,2}\s*$/.test(this.el.value)
    ) {
      this.el.value = this.el.value.replace('.', ',');
    }
    this.aplicar();
  }

  protected alSalir(): void {
    // Al salir se deja la forma final: "12," → "12", "12,5" → "12,50".
    if (this.appFormato() === 'monto') this.writeValue(valorDe('monto', this.el.value));
    this.tocado();
  }

  private aplicar(): void {
    const tipo = this.appFormato();
    const crudo = this.el.value;
    const cursor = this.el.selectionStart ?? crudo.length;
    let n = significativosAntes(crudo, cursor, tipo);
    const visible = formatear(tipo, crudo);
    // ",5" se muestra "0,5": el cero agregado también cuenta para el cursor.
    if (tipo === 'monto' && visible.startsWith('0,') && !/^\s*\d/.test(crudo)) n++;
    if (visible !== crudo) {
      this.el.value = visible;
      if (document.activeElement === this.el) {
        const pos = posicionTras(visible, n, tipo);
        this.el.setSelectionRange(pos, pos);
      }
    }
    this.avisar(valorDe(tipo, visible));
  }
}
