import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  CobrosApi,
  FinanciadoresApi,
  JornadaApi,
  mensajeDeError,
  NotasApi,
  PacientesApi,
  ProfesionalesApi,
  TurnosApi,
} from '../../core/api/api';
import type {
  EstadoMarcable,
  EstadoTurno,
  Financiador,
  Jornada,
  PendienteJornada,
  Profesional,
  RenglonJornada,
} from '../../core/api/modelos';
import { NOMBRE_ESTADO, preguntarAvisoTarde, sePuedeMarcar } from '../../core/asistencia';
import { AuthService } from '../../core/auth/auth.service';
import { colorDisciplina, iniciales } from '../../core/disciplina';
import { ahoraEn, diaSemana, NOMBRE_DIA, sumarDias } from '../../core/fechas';

type Filtro = 'todos' | 'pendiente' | 'presente' | 'ausentes';

const MESES = [
  'ENERO',
  'FEBRERO',
  'MARZO',
  'ABRIL',
  'MAYO',
  'JUNIO',
  'JULIO',
  'AGOSTO',
  'SEPTIEMBRE',
  'OCTUBRE',
  'NOVIEMBRE',
  'DICIEMBRE',
];

/** Botones de la lista: "Llegó", "Ausente" y "Justificada". */
const BOTONES: { estado: EstadoMarcable; texto: string }[] = [
  { estado: 'presente', texto: 'Llegó' },
  { estado: 'ausente_sin_aviso', texto: 'Ausente' },
  { estado: 'ausente_con_aviso', texto: 'Justificada' },
];

const CLASE: Record<EstadoTurno, string> = {
  pendiente: '',
  presente: 'oc-estado--ok',
  ausente_sin_aviso: 'oc-estado--error',
  ausente_con_aviso: 'oc-estado--info',
  cancelado_profesional: '',
};

/** Nota que se está escribiendo en un renglón. */
interface EditorNota {
  turnoId: string;
  pacienteId: string;
  notaId: string | null;
  texto: string;
  compartida: boolean;
  cargando: boolean;
  guardando: boolean;
  error: string | null;
}

/**
 * Registro de asistencia del día, o "Mi jornada" para el profesional
 * (docs/diseno/referencia/Asistencia.dc.html). Un toque marca; tocar de nuevo el
 * botón activo vuelve el turno a "Por llegar". Cada renglón suma la cobertura
 * (corregible ahí por admin y recepción) y la nota de la sesión (la escribe el
 * profesional; los demás ven solo si tiene). Arriba, las sesiones sin cargar de
 * días anteriores.
 */
@Component({
  selector: 'app-asistencia',
  imports: [RouterLink],
  templateUrl: './asistencia.html',
  styleUrl: './asistencia.scss',
})
export class Asistencia {
  private readonly api = inject(TurnosApi);
  private readonly jornadaApi = inject(JornadaApi);
  private readonly notasApi = inject(NotasApi);
  private readonly cobrosApi = inject(CobrosApi);
  private readonly pacientesApi = inject(PacientesApi);
  private readonly financiadoresApi = inject(FinanciadoresApi);
  private readonly profesionalesApi = inject(ProfesionalesApi);
  /** Para saber si la regla de faltazo de cada uno está activa. */
  private readonly profesionales = signal<Profesional[]>([]);
  private readonly auth = inject(AuthService);
  private readonly zona = computed(() => this.auth.sesion()?.centro?.zonaHoraria);

  protected readonly esProfesional = computed(() => this.auth.sesion()?.rol === 'profesional');
  protected readonly puedeCorregir = computed(() => {
    const rol = this.auth.sesion()?.rol;
    return rol === 'admin' || rol === 'recepcion';
  });

  protected readonly fecha = signal(ahoraEn(this.zona()).fecha);
  protected readonly jornada = signal<Jornada | null>(null);
  protected readonly turnos = computed(() => this.jornada()?.turnos ?? []);
  protected readonly financiadores = signal<Financiador[]>([]);
  protected readonly filtro = signal<Filtro>('todos');
  protected readonly cargando = signal(true);
  protected readonly error = signal<string | null>(null);
  /** Turno que se está guardando (para desactivar sus botones). */
  protected readonly guardando = signal<string | null>(null);
  protected readonly editor = signal<EditorNota | null>(null);
  protected readonly verPendientes = signal(false);

  protected readonly botones = BOTONES;
  protected readonly nombreEstado = NOMBRE_ESTADO;
  protected readonly clase = CLASE;
  protected readonly sePuedeMarcar = sePuedeMarcar;

  protected readonly esHoy = computed(() => this.fecha() === ahoraEn(this.zona()).fecha);
  protected readonly titulo = computed(() => {
    const f = this.fecha();
    return `${NOMBRE_DIA[diaSemana(f) - 1].toUpperCase()} ${f.slice(8)} · ${MESES[Number(f.slice(5, 7)) - 1]}`;
  });

  protected readonly conteo = computed(() => {
    const c = { todos: 0, pendiente: 0, presente: 0, ausentes: 0, justificadas: 0, sinAviso: 0 };
    for (const t of this.turnos()) {
      c.todos++;
      if (t.estado === 'pendiente') c.pendiente++;
      else if (t.estado === 'presente') c.presente++;
      else {
        c.ausentes++;
        if (t.estado === 'ausente_con_aviso') c.justificadas++;
        else c.sinAviso++;
      }
    }
    return c;
  });
  protected readonly porcentaje = computed(() => {
    const c = this.conteo();
    const marcados = c.presente + c.ausentes;
    return marcados ? Math.round((c.presente * 100) / marcados) : null;
  });
  protected readonly arco = computed(() => ((this.porcentaje() ?? 0) * 113.1) / 100);

  protected readonly pestanas = computed(() => {
    const c = this.conteo();
    return [
      { id: 'todos' as Filtro, texto: 'Todos', n: c.todos },
      { id: 'pendiente' as Filtro, texto: 'Por llegar', n: c.pendiente },
      { id: 'presente' as Filtro, texto: 'Llegaron', n: c.presente },
      { id: 'ausentes' as Filtro, texto: 'Ausentes', n: c.ausentes },
    ];
  });

  protected readonly filas = computed(() => {
    const f = this.filtro();
    return this.turnos()
      .filter((t) =>
        f === 'todos'
          ? true
          : f === 'ausentes'
            ? t.estado === 'ausente_con_aviso' || t.estado === 'ausente_sin_aviso'
            : t.estado === f,
      )
      .map((t) => ({
        turno: t,
        iniciales: iniciales(t.paciente.nombre, t.paciente.apellido),
        color: colorDisciplina(t.profesional.disciplina),
      }));
  });

  /** Sesiones sin cargar de días anteriores, agrupadas por día (del más nuevo al más viejo). */
  protected readonly pendientes = computed(() => {
    const p = this.jornada()?.pendientes;
    if (!p) return { total: 0, dias: [] as { fecha: string; items: { tipo: string; p: PendienteJornada }[] }[] };
    const porDia = new Map<string, { tipo: string; p: PendienteJornada }[]>();
    for (const [tipo, lista] of [
      ['Sin asistencia', p.sinAsistencia],
      ['Sin nota', p.sinNota],
    ] as const) {
      for (const x of lista) porDia.set(x.fecha, [...(porDia.get(x.fecha) ?? []), { tipo, p: x }]);
    }
    const dias = [...porDia.entries()]
      .sort(([a], [b]) => b.localeCompare(a))
      .map(([fecha, items]) => ({
        fecha,
        items: items.sort((a, b) => a.p.hora.localeCompare(b.p.hora)),
      }));
    return { total: p.total, dias };
  });

  constructor() {
    this.profesionalesApi
      .listar()
      .then((p) => this.profesionales.set(p))
      .catch(() => this.profesionales.set([]));
    if (this.puedeCorregir()) {
      this.financiadoresApi
        .listar()
        .then((f) => this.financiadores.set(f))
        .catch(() => this.financiadores.set([]));
    }
    effect(() => {
      const fecha = this.fecha();
      if (this.auth.sesion()?.centro) untracked(() => void this.cargar(fecha));
    });
  }

  protected moverDia(dias: number): void {
    this.fecha.update((f) => sumarDias(f, dias));
  }

  protected irAHoy(): void {
    this.fecha.set(ahoraEn(this.zona()).fecha);
  }

  protected irA(fecha: string): void {
    this.verPendientes.set(false);
    this.fecha.set(fecha);
  }

  /** La cobertura actual sigue en la lista (si se dio de baja, igual se muestra). */
  protected enLista(id: string): boolean {
    return this.financiadores().some((f) => f.id === id);
  }

  /** "2026-05-13" → "mié 13/05". */
  protected diaCorto(f: string): string {
    return `${NOMBRE_DIA[diaSemana(f) - 1].slice(0, 3).toLowerCase()} ${f.slice(8)}/${f.slice(5, 7)}`;
  }

  /** Un toque marca; tocar el estado activo lo vuelve a "Por llegar". */
  protected async marcar(t: RenglonJornada, estado: EstadoMarcable): Promise<void> {
    const nuevo: EstadoMarcable = t.estado === estado ? 'pendiente' : estado;
    this.guardando.set(t.id);
    this.error.set(null);
    try {
      const regla = this.profesionales().find((p) => p.id === t.profesional.id)?.faltazo;
      await this.api.marcarAsistencia(t.id, nuevo, preguntarAvisoTarde(nuevo, regla));
      // Al marcar presente la sesión se registra: la cobertura pasa a ser la de la sesión.
      await this.cargar(this.fecha(), false);
    } catch (e) {
      this.error.set(mensajeDeError(e));
    } finally {
      this.guardando.set(null);
    }
  }

  /**
   * Corrige la cobertura: la de la sesión si ya está registrada; si no, la del
   * paciente (cambia su ficha, y con eso sus próximas sesiones).
   */
  protected async corregirCobertura(t: RenglonJornada, valor: string): Promise<void> {
    const financiadorId = valor || null;
    if (financiadorId === (t.cobertura.financiador?.id ?? null)) return;
    const c = t.cobertura;
    if (
      c.origen === 'paciente' &&
      !this.confirmar(
        `Todavía no hay sesión registrada: se cambia la cobertura de ${t.paciente.nombre} ${t.paciente.apellido} en su ficha. ¿Seguir?`,
      )
    ) {
      await this.cargar(this.fecha(), false); // vuelve el selector a como estaba
      return;
    }
    this.guardando.set(t.id);
    this.error.set(null);
    try {
      if (c.origen === 'sesion' && c.prestacionId) {
        await this.cobrosApi.actualizar(c.prestacionId, { financiadorId });
      } else {
        await this.pacientesApi.actualizar(t.paciente.id, { financiadorId });
      }
      await this.cargar(this.fecha(), false);
    } catch (e) {
      await this.cargar(this.fecha(), false); // vuelve el selector a como estaba
      this.error.set(mensajeDeError(e));
    } finally {
      this.guardando.set(null);
    }
  }

  /** Abre (o cierra) el editor de la nota de la sesión. */
  protected async alternarNota(t: RenglonJornada): Promise<void> {
    if (this.editor()?.turnoId === t.id) {
      this.editor.set(null);
      return;
    }
    const base: EditorNota = {
      turnoId: t.id,
      pacienteId: t.paciente.id,
      notaId: null,
      texto: '',
      compartida: false,
      cargando: t.nota?.tiene ?? false,
      guardando: false,
      error: null,
    };
    this.editor.set(base);
    if (!t.nota?.tiene) return;
    try {
      const r = await this.notasApi.deTurno(t.id);
      if (this.editor()?.turnoId !== t.id) return;
      this.editor.set({
        ...base,
        cargando: false,
        notaId: r.nota?.id ?? null,
        texto: r.nota?.texto ?? '',
        compartida: r.nota?.compartida ?? false,
      });
    } catch (e) {
      this.editor.update((ed) =>
        ed ? { ...ed, cargando: false, error: mensajeDeError(e, 'No se pudo abrir la nota.') } : ed,
      );
    }
  }

  protected editarNota(cambio: Partial<Pick<EditorNota, 'texto' | 'compartida'>>): void {
    this.editor.update((ed) => (ed ? { ...ed, ...cambio } : ed));
  }

  protected async guardarNota(): Promise<void> {
    const ed = this.editor();
    if (!ed || !ed.texto.trim()) return;
    this.editor.set({ ...ed, guardando: true, error: null });
    try {
      if (ed.notaId) {
        await this.notasApi.editar(ed.notaId, { texto: ed.texto, compartida: ed.compartida });
      } else {
        await this.notasApi.crear(ed.pacienteId, {
          texto: ed.texto,
          compartida: ed.compartida,
          turnoId: ed.turnoId,
        });
      }
      this.editor.set(null);
      await this.cargar(this.fecha(), false);
    } catch (e) {
      this.editor.update((x) =>
        x ? { ...x, guardando: false, error: mensajeDeError(e, 'No se pudo guardar la nota.') } : x,
      );
    }
  }

  /** Para los tests se reemplaza. */
  protected confirmar = (texto: string): boolean => confirm(texto);

  private async cargar(fecha: string, conAviso = true): Promise<void> {
    if (conAviso) this.cargando.set(true);
    this.error.set(null);
    try {
      this.jornada.set(await this.jornadaApi.dia(fecha));
    } catch (e) {
      this.jornada.set(null);
      this.error.set(mensajeDeError(e, 'No se pudieron cargar los turnos.'));
    } finally {
      this.cargando.set(false);
    }
  }
}
