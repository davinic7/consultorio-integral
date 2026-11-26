import {
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { CobrosApi, FinanciadoresApi, mensajeDeError, ProfesionalesApi } from '../../core/api/api';
import type {
  CantidadConciliacion,
  ConciliacionMes,
  Financiador,
  Profesional,
  RenglonConciliacion,
} from '../../core/api/modelos';
import { AuthService } from '../../core/auth/auth.service';
import { puede } from '../../core/auth/roles';
import { nombreMes, plata } from '../../core/cobros';
import { ResultadoAccion } from '../../core/formulario/resultado-accion';
import { ahoraEn } from '../../core/fechas';

/**
 * Conciliación del mes (pestaña de Cobros, módulo conciliacion): de las sesiones
 * asistidas, cuántas se facturaron y cuántas se cobraron, por profesional y por
 * cobertura, con las diferencias resaltadas (ámbar: falta facturar; rojo: falta
 * cobrar) y el detalle de lo sin facturar, que se puede marcar facturado desde acá.
 */
@Component({
  selector: 'app-conciliacion-mes',
  imports: [FormsModule, RouterLink, ResultadoAccion],
  templateUrl: './conciliacion-mes.html',
  styleUrl: './conciliacion-mes.scss',
})
export class ConciliacionMesComponente {
  /** Mes "AAAA-MM" que muestra Cobros. */
  readonly mes = input.required<string>();
  /** Se marcaron sesiones como facturadas (para que Cobros recargue). */
  readonly cambio = output<void>();

  private readonly api = inject(CobrosApi);
  private readonly profesionalesApi = inject(ProfesionalesApi);
  private readonly financiadoresApi = inject(FinanciadoresApi);
  private readonly auth = inject(AuthService);

  protected readonly gestiona = computed(() =>
    puede(this.auth.sesion()?.rol, 'admin', 'recepcion'),
  );
  protected readonly esProfesional = computed(() => this.auth.sesion()?.rol === 'profesional');

  protected readonly profesionales = signal<Profesional[]>([]);
  protected readonly financiadores = signal<Financiador[]>([]);
  protected readonly profesionalId = signal('');
  /** '' todas; 'particular' sin cobertura; o el id. */
  protected readonly financiadorId = signal('');

  protected readonly datos = signal<ConciliacionMes | null>(null);
  protected readonly cargando = signal(true);
  protected readonly ocupado = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly mensaje = signal<string | null>(null);
  /** El resultado de «Marcar facturadas» se muestra junto a la tabla de sin facturar. */
  protected readonly enLote = signal(false);

  /** Sesiones sin facturar elegidas para marcar. */
  protected readonly seleccion = signal<Set<string>>(new Set());
  /** Período en que se facturan ("AAAA-MM"); por defecto, el mes actual. */
  protected periodo = ahoraEn(this.auth.sesion()?.centro?.zonaHoraria).fecha.slice(0, 7);

  protected readonly plata = plata;
  protected readonly nombreMes = nombreMes;
  protected readonly diaMes = (f: string) => `${f.slice(8, 10)}/${f.slice(5, 7)}`;

  /** Las que se pueden marcar: las registradas (las sin registrar no tienen prestación). */
  protected readonly marcables = computed(
    () => this.datos()?.sinFacturar.filter((r) => r.prestacionId) ?? [],
  );
  protected readonly todasElegidas = computed(
    () =>
      this.marcables().length > 0 &&
      this.marcables().every((r) => this.seleccion().has(r.prestacionId!)),
  );

  constructor() {
    effect(() => {
      const mes = this.mes();
      const prof = this.profesionalId();
      const fin = this.financiadorId();
      untracked(() => void this.cargar(mes, prof, fin));
    });
    void this.cargarListas();
  }

  protected hay(c: CantidadConciliacion): boolean {
    return c.sesiones > 0;
  }

  protected alternar(r: RenglonConciliacion): void {
    if (!r.prestacionId) return;
    const id = r.prestacionId;
    this.seleccion.update((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }

  protected alternarTodas(): void {
    this.seleccion.set(
      this.todasElegidas() ? new Set() : new Set(this.marcables().map((r) => r.prestacionId!)),
    );
  }

  protected async marcarFacturadas(): Promise<void> {
    this.enLote.set(true);
    if (!this.periodo) {
      this.mensaje.set(null);
      this.error.set('Elegí el período de facturación.');
      return;
    }
    const ids = [...this.seleccion()];
    this.ocupado.set(true);
    this.error.set(null);
    this.mensaje.set(null);
    try {
      const r = await this.api.facturar(ids, this.periodo);
      this.mensaje.set(
        `${r.actualizadas} ${r.actualizadas === 1 ? 'sesión marcada' : 'sesiones marcadas'} como facturadas en ${nombreMes(this.periodo)}.`,
      );
      this.seleccion.set(new Set());
      this.cambio.emit();
      await this.cargar(this.mes(), this.profesionalId(), this.financiadorId());
    } catch (e) {
      this.error.set(mensajeDeError(e));
    } finally {
      this.ocupado.set(false);
    }
  }

  private async cargarListas(): Promise<void> {
    try {
      const [profesionales, financiadores] = await Promise.all([
        this.esProfesional() ? Promise.resolve([]) : this.profesionalesApi.listar(),
        this.financiadoresApi.listar(),
      ]);
      this.profesionales.set(profesionales);
      this.financiadores.set(financiadores);
    } catch {
      // Sin listas, los filtros quedan en "todos".
    }
  }

  private async cargar(mes: string, profesionalId: string, financiadorId: string): Promise<void> {
    this.cargando.set(true);
    this.error.set(null);
    try {
      const d = await this.api.conciliacionMes(mes, {
        profesionalId: profesionalId || undefined,
        financiadorId: financiadorId || undefined,
      });
      if (mes !== this.mes()) return;
      this.datos.set(d);
      this.seleccion.set(new Set());
    } catch (e) {
      this.enLote.set(false);
      this.error.set(mensajeDeError(e, 'No se pudo cargar la conciliación del mes.'));
    } finally {
      this.cargando.set(false);
    }
  }
}
