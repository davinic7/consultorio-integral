import { Component, DestroyRef, effect, inject, input, signal } from '@angular/core';

/** Cuánto queda a la vista el «guardado» antes de desaparecer solo. */
export const MS_VISIBLE_OK = 4000;

/**
 * Resultado de una acción al lado de su botón: «Cambios guardados» en verde (se va
 * solo a los pocos segundos) o el error en rojo (queda hasta la próxima acción).
 * Va dentro de un `.oc-acciones`, junto al botón:
 *
 *   <div class="oc-acciones">
 *     <button type="submit" …>Guardar</button>
 *     <app-resultado [ok]="guardado() && 'Cambios guardados.'" [error]="error()" />
 *   </div>
 *
 * Nunca solo el color: lleva ícono y texto, y lo anuncia el lector de pantalla.
 */
@Component({
  selector: 'app-resultado',
  template: `
    @if (error(); as e) {
      <span class="res res--error" role="alert"><span aria-hidden="true">✕</span>{{ e }}</span>
    } @else if (okVisible(); as m) {
      <span class="res res--ok" role="status"><span aria-hidden="true">✓</span>{{ m }}</span>
    }
  `,
  styles: `
    :host {
      display: contents;
    }
    .res {
      display: inline-flex;
      align-items: baseline;
      gap: 0.375rem;
      font-size: 0.8125rem;
      line-height: 1.4;
      animation: entra var(--oc-rapido, 0.15s) ease-out;
    }
    .res--ok {
      color: var(--oc-ok-texto);
    }
    .res--error {
      color: var(--oc-error-texto);
    }
    @keyframes entra {
      from {
        opacity: 0;
        transform: translateX(-4px);
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .res {
        animation: none;
      }
    }
  `,
})
export class ResultadoAccion {
  /** Texto de éxito; false/null/'' no muestra nada. */
  readonly ok = input<string | false | null | undefined>(null);
  readonly error = input<string | null | undefined>(null);

  protected readonly okVisible = signal<string | null>(null);
  private reloj: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    effect(() => {
      const m = this.ok() || null;
      clearTimeout(this.reloj);
      this.okVisible.set(m);
      if (m) this.reloj = setTimeout(() => this.okVisible.set(null), MS_VISIBLE_OK);
    });
    inject(DestroyRef).onDestroy(() => clearTimeout(this.reloj));
  }
}
