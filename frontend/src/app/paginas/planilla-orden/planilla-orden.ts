import { Component, effect, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  CobrosApi,
  FinanciadoresApi,
  mensajeDeError,
  OrdenesApi,
  PacientesApi,
  ProfesionalesApi,
} from '../../core/api/api';
import type { Orden, Paciente } from '../../core/api/modelos';

const fechaCorta = (f: string | null) => (f ? f.split('-').reverse().join('/') : '');

interface Fila {
  numero: number;
  codigo: string;
  fecha: string;
  hora: string;
}

interface Datos {
  paciente: Paciente;
  orden: Orden;
  profesionales: string[];
  filas: Fila[];
}

/**
 * Planilla de sesiones de una orden, para que firmen el paciente y el profesional
 * (la que pide la obra social cuando el paciente no usa token). Una fila por
 * sesión que cubre la orden, con la fecha declarada; las que faltan quedan en
 * blanco para completar a mano. Se imprime o se guarda en PDF desde el navegador.
 */
@Component({
  selector: 'app-planilla-orden',
  imports: [RouterLink],
  styles: `
    .planilla {
      max-width: 72rem;
      margin: 0 auto;
    }
    .datos {
      display: grid;
      grid-template-columns: max-content 1fr max-content 1fr;
      gap: 0.25rem 1rem;
      margin: 0 0 1rem;
    }
    .datos dt {
      font-weight: 600;
    }
    .datos dd {
      margin: 0;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      background: var(--oc-panel);
    }
    th,
    td {
      border: 1px solid var(--oc-borde);
      padding: 0.45rem 0.5rem;
      text-align: center;
    }
    td {
      height: 3.25rem;
    }
    .firma {
      width: 26%;
    }
    @media (max-width: 640px) {
      .datos {
        grid-template-columns: max-content 1fr;
      }
    }
    @media print {
      @page {
        size: A4 landscape;
      }
      .planilla {
        max-width: none;
      }
      th,
      td {
        border-color: #000;
      }
    }
  `,
  template: `
    <main class="oc-contenido planilla">
      <div class="no-imprimir acciones">
        <a [routerLink]="['/pacientes', id()]" [queryParams]="{ pestana: 'pagos' }" class="volver"
          >← Ficha del paciente</a
        >
        <button
          type="button"
          class="oc-btn oc-btn--primario"
          (click)="imprimir()"
          [disabled]="!datos()"
        >
          Imprimir o guardar en PDF
        </button>
      </div>

      @if (cargando()) {
        <p class="oc-suave">Cargando…</p>
      } @else if (error(); as mensaje) {
        <p class="oc-alerta oc-alerta--error" role="alert">{{ mensaje }}</p>
      } @else if (datos(); as d) {
        <h1>Planilla de sesiones · {{ d.orden.financiador.nombre }}</h1>
        <dl class="datos">
          <dt>Paciente</dt>
          <dd>{{ d.paciente.apellido }}, {{ d.paciente.nombre }}</dd>
          <dt>N.º de afiliado</dt>
          <dd>{{ d.paciente.nroAfiliado ?? '—' }}</dd>
          <dt>Profesional</dt>
          <dd>{{ d.profesionales.join(' · ') || '—' }}</dd>
          <dt>N.º de orden</dt>
          <dd class="oc-mono">{{ d.orden.numero }}</dd>
          <dt>DNI</dt>
          <dd>{{ d.paciente.dni ?? '—' }}</dd>
          <dt>Emitida</dt>
          <dd>
            {{ fechaCorta(d.orden.fechaEmision)
            }}{{ d.orden.vence ? ' · vence ' + fechaCorta(d.orden.vence) : '' }}
          </dd>
        </dl>
        <div class="oc-tabla-caja">
          <table>
            <thead>
              <tr>
                <th>N.º de sesión</th>
                <th>Código</th>
                <th>Fecha</th>
                <th>Hora</th>
                <th class="firma">Firma del paciente</th>
                <th class="firma">Firma del profesional</th>
              </tr>
            </thead>
            <tbody>
              @for (f of d.filas; track f.numero) {
                <tr>
                  <td>{{ f.numero }}</td>
                  <td class="oc-mono">{{ f.codigo }}</td>
                  <td>{{ f.fecha }}</td>
                  <td>{{ f.hora }}</td>
                  <td></td>
                  <td></td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    </main>
  `,
})
export class PlanillaOrden {
  /** De la ruta: /pacientes/:id/ordenes/:ordenId/planilla */
  readonly id = input.required<string>();
  readonly ordenId = input.required<string>();

  private readonly pacientes = inject(PacientesApi);
  private readonly ordenes = inject(OrdenesApi);
  private readonly cobros = inject(CobrosApi);
  private readonly financiadores = inject(FinanciadoresApi);
  private readonly profesionalesApi = inject(ProfesionalesApi);

  protected readonly datos = signal<Datos | null>(null);
  protected readonly cargando = signal(true);
  protected readonly error = signal<string | null>(null);
  protected readonly fechaCorta = fechaCorta;

  constructor() {
    effect(() => {
      void this.cargar(this.id(), this.ordenId());
    });
  }

  protected imprimir(): void {
    window.print();
  }

  private async cargar(pacienteId: string, ordenId: string): Promise<void> {
    this.cargando.set(true);
    this.error.set(null);
    try {
      const [paciente, ordenes, prestaciones, financiadores, profesionales] = await Promise.all([
        this.pacientes.obtener(pacienteId),
        this.ordenes.listar(pacienteId),
        this.cobros.prestaciones({ pacienteId }),
        this.financiadores.listar(true).catch(() => []),
        this.profesionalesApi.listar().catch(() => []),
      ]);
      const orden = ordenes.find((o) => o.id === ordenId);
      if (!orden) throw new Error('No se encontró la orden.');
      const codigo =
        financiadores.find((f) => f.id === orden.financiador.id)?.codigoPrestacion ?? '';
      const sesiones = prestaciones
        .filter((p) => p.orden?.id === ordenId && !p.anulada)
        .map((p) => ({ ...p, fechaPlanilla: p.fechaDeclarada ?? p.fecha }))
        .sort(
          (a, b) => a.fechaPlanilla.localeCompare(b.fechaPlanilla) || a.hora.localeCompare(b.hora),
        );
      const nombres = new Map<string, string>();
      for (const s of sesiones) {
        const matricula = profesionales.find((p) => p.id === s.profesional.id)?.matricula;
        nombres.set(
          s.profesional.id,
          `${s.profesional.apellido}, ${s.profesional.nombre}${matricula ? ` (M.P. ${matricula})` : ''}`,
        );
      }
      const filas: Fila[] = Array.from(
        { length: Math.max(orden.sesiones, sesiones.length, 1) },
        (_, i) => {
          const s = sesiones[i];
          return {
            numero: i + 1,
            codigo: s ? codigo : '',
            fecha: s ? fechaCorta(s.fechaPlanilla) : '',
            hora: s?.hora ?? '',
          };
        },
      );
      this.datos.set({ paciente, orden, profesionales: [...nombres.values()], filas });
    } catch (e) {
      this.datos.set(null);
      this.error.set(
        e instanceof Error && e.message === 'No se encontró la orden.'
          ? e.message
          : mensajeDeError(e, 'No se pudo armar la planilla.'),
      );
    } finally {
      this.cargando.set(false);
    }
  }
}
