import { Component, computed, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import {
  HorariosApi,
  mensajeDeError,
  PacientesApi,
  ProfesionalesApi,
  SalasApi,
  TurnosApi,
} from '../../core/api/api';
import type {
  EstadoMarcable,
  HorarioAtencion,
  Ocupacion,
  Paciente,
  Profesional,
  Sala,
  Turno,
} from '../../core/api/modelos';
import {
  ESTADOS_MARCABLES,
  NOMBRE_ESTADO,
  sePuedeMarcar,
  preguntarAvisoTarde,
} from '../../core/asistencia';
import { colorDisciplina, type ColorDisciplina } from '../../core/disciplina';
import { AuthService } from '../../core/auth/auth.service';
import { nombreSalas, tieneModulo } from '../../core/auth/modulos';
import { lugarSugerido } from '../../core/horario-semanal';
import {
  ahoraEn,
  diaSemana,
  diasDesde,
  minutos,
  etiquetaDia,
  fechaLarga,
  hoyEn,
  lunesDe,
  NOMBRE_DIA,
  rangoLegible,
  sumarDias,
} from '../../core/fechas';
import {
  Bloque,
  HORA_FIN,
  HORA_INICIO,
  horaAlSoltar,
  horaEnPosicion,
  PX_POR_HORA,
  ubicarBloques,
} from './bloques';
import { enlaceRecordatorio } from '../../core/recordatorio';

type Vista = 'semana' | 'dia' | 'salas';

/** Elemento dibujable en una columna: un turno con datos o una ocupación anónima. */
interface Item {
  hora: string;
  horaFin: string;
  turno: Turno | null;
}

interface Columna {
  clave: string;
  titulo: string;
  /** Fecha del alta rápida al tocar un hueco. */
  fecha: string;
  salaId: string | null;
  esHoy: boolean;
  bloques: Bloque<Item>[];
}

interface FormTurno {
  pacienteId: string;
  profesionalId: string;
  salaId: string;
  fecha: string;
  hora: string;
  duracionMin: number;
  observaciones: string;
  repetir: boolean;
  repetirHasta: string;
}

@Component({
  selector: 'app-agenda',
  imports: [FormsModule, RouterLink],
  templateUrl: './agenda.html',
  styleUrl: './agenda.scss',
})
export class Agenda implements OnInit {
  private readonly turnosApi = inject(TurnosApi);
  private readonly profesionalesApi = inject(ProfesionalesApi);
  private readonly salasApi = inject(SalasApi);
  private readonly horariosApi = inject(HorariosApi);
  private readonly pacientesApi = inject(PacientesApi);
  private readonly auth = inject(AuthService);

  private readonly zona = computed(() => this.auth.sesion()?.centro?.zonaHoraria);
  protected readonly rol = computed(() => this.auth.sesion()?.rol ?? null);
  protected readonly esProfesional = computed(() => this.rol() === 'profesional');
  /** El plan incluye salas (un consultorio individual no las usa). */
  protected readonly conSalas = computed(() => tieneModulo(this.auth.sesion(), 'salas'));
  /** "Salas" en un centro; "Lugares" para quien trabaja solo. */
  protected readonly nombres = computed(() => {
    const n = nombreSalas(this.auth.sesion());
    const lugar = n.singular === 'Lugar';
    return {
      ...n,
      todas: lugar ? 'Todos los lugares' : 'Todas las salas',
      ninguna: lugar ? 'Sin lugar' : 'Sin sala',
      vacio: lugar ? 'No hay lugares cargados.' : 'No hay salas cargadas.',
    };
  });

  protected readonly vista = signal<Vista>('semana');
  protected readonly fecha = signal(hoyEn(this.zona()));
  protected readonly filtroProfesional = signal('');
  protected readonly filtroSala = signal('');

  protected readonly turnos = signal<Turno[]>([]);
  protected readonly ocupacion = signal<Ocupacion[]>([]);
  protected readonly profesionales = signal<Profesional[]>([]);
  protected readonly salas = signal<Sala[]>([]);
  /** Horario semanal de los profesionales: sugiere el lugar del turno nuevo. */
  protected readonly horarios = signal<HorarioAtencion[]>([]);
  /** Franja del horario que corresponde al turno nuevo (para mostrarla). */
  protected readonly sugerencia = signal<HorarioAtencion | null>(null);
  /** Sala que puso la sugerencia; si la persona elige otra, no se la pisa. */
  private salaAutomatica = '';
  protected readonly pacientes = signal<Paciente[]>([]);
  protected readonly cargando = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly aviso = signal<string | null>(null);

  /** Panel lateral: alta, detalle o edición de un turno. */
  protected readonly panel = signal<'nuevo' | 'detalle' | 'editar' | null>(null);
  protected readonly seleccionado = signal<Turno | null>(null);
  /** Turno que se está arrastrando y a qué altura del turno se lo agarró. */
  private arrastrado: { turno: Turno; yAgarre: number } | null = null;
  /** Columna sobre la que se está por soltar (para resaltarla). */
  protected readonly columnaDestino = signal<string | null>(null);
  /** Recordatorios de mañana: turnos pendientes y el enlace de cada uno (null: sin teléfono). */
  protected readonly recordatorios = signal<
    { turno: Turno; enlace: string | null; enviado: boolean }[] | null
  >(null);
  protected readonly guardando = signal(false);
  protected readonly errorPanel = signal<string | null>(null);
  protected form: FormTurno = this.formVacio();
  protected motivoCancelacion = '';
  protected busquedaPaciente = '';

  protected readonly horas = Array.from(
    { length: HORA_FIN - HORA_INICIO },
    (_, i) => `${String(HORA_INICIO + i).padStart(2, '0')}:00`,
  );
  protected readonly altoGrilla = (HORA_FIN - HORA_INICIO) * PX_POR_HORA;
  protected readonly nombreDia = NOMBRE_DIA;

  /** Ficha de profesional de la cuenta logueada (si es profesional). */
  protected readonly miProfesional = computed(() => {
    const usuarioId = this.auth.sesion()?.usuario.id;
    return this.profesionales().find((p) => p.usuarioId === usuarioId) ?? null;
  });
  /** Si el centro tiene un solo profesional (quien trabaja solo), el turno nuevo ya lo trae. */
  private unicoProfesional(): string {
    const activos = this.profesionales().filter((p) => p.activo !== false);
    return activos.length === 1 ? activos[0]!.id : '';
  }
  protected readonly puedeCrear = computed(
    () => !this.esProfesional() || this.miProfesional() !== null,
  );

  protected readonly dias = computed(() =>
    this.vista() === 'semana' ? diasDesde(lunesDe(this.fecha()), 7) : [this.fecha()],
  );
  protected readonly titulo = computed(() => {
    const d = this.dias();
    return d.length > 1 ? rangoLegible(d[0], d[d.length - 1]) : fechaLarga(d[0]);
  });

  protected readonly columnas = computed<Columna[]>(() => {
    const hoy = hoyEn(this.zona());
    if (this.vista() === 'salas') {
      const fecha = this.fecha();
      return this.salas().map((sala) => ({
        clave: sala.id,
        titulo: sala.nombre,
        fecha,
        salaId: sala.id,
        esHoy: fecha === hoy,
        bloques: ubicarBloques(this.itemsDeSala(sala.id, fecha)),
      }));
    }
    return this.dias().map((fecha) => ({
      clave: fecha,
      titulo: etiquetaDia(fecha),
      fecha,
      salaId: this.filtroSala() || null,
      esHoy: fecha === hoy,
      bloques: ubicarBloques(
        this.turnos()
          .filter((t) => t.fecha === fecha)
          .map((t) => ({ hora: t.hora, horaFin: t.horaFin, turno: t })),
      ),
    }));
  });

  protected readonly pacientesFiltrados = computed(() => this.pacientes());

  async ngOnInit(): Promise<void> {
    if (typeof window !== 'undefined' && window.innerWidth < 720) this.vista.set('dia');
    try {
      const [profesionales, salas] = await Promise.all([
        this.profesionalesApi.listar(),
        this.salasApi.listar(),
      ]);
      this.profesionales.set(profesionales);
      this.salas.set(salas);
    } catch (e) {
      this.error.set(mensajeDeError(e, 'No se pudieron cargar profesionales y salas.'));
    }
    if (this.conSalas()) {
      // Sin horario la agenda funciona igual: solo no sugiere el lugar.
      this.horariosApi.listar().then(
        (h) => this.horarios.set(h),
        () => this.horarios.set([]),
      );
    }
    await this.cargar();
  }

  // ───────── Navegación y filtros ─────────

  protected cambiarVista(v: Vista): void {
    this.vista.set(v);
    void this.cargar();
  }

  protected mover(direccion: -1 | 1): void {
    this.fecha.update((f) => sumarDias(f, direccion * (this.vista() === 'semana' ? 7 : 1)));
    void this.cargar();
  }

  protected irAHoy(): void {
    this.fecha.set(hoyEn(this.zona()));
    void this.cargar();
  }

  protected irAFecha(fecha: string): void {
    if (!fecha) return;
    this.fecha.set(fecha);
    void this.cargar();
  }

  protected filtrar(): void {
    void this.cargar();
  }

  protected async cargar(): Promise<void> {
    const dias = this.dias();
    this.cargando.set(true);
    this.error.set(null);
    try {
      const [turnos, ocupacion] = await Promise.all([
        this.turnosApi.listar({
          desde: dias[0],
          hasta: dias[dias.length - 1],
          profesionalId:
            this.vista() === 'salas' ? undefined : this.filtroProfesional() || undefined,
          salaId: this.vista() === 'salas' ? undefined : this.filtroSala() || undefined,
        }),
        // Un profesional solo recibe sus turnos: para ver las salas libres usa la ocupación anónima.
        this.vista() === 'salas' && this.esProfesional()
          ? this.turnosApi.ocupacion(dias[0], dias[dias.length - 1])
          : Promise.resolve([]),
      ]);
      this.turnos.set(turnos);
      this.ocupacion.set(ocupacion);
    } catch (e) {
      this.error.set(mensajeDeError(e, 'No se pudo cargar la agenda.'));
    } finally {
      this.cargando.set(false);
    }
  }

  private itemsDeSala(salaId: string, fecha: string): Item[] {
    const propios = this.turnos().filter((t) => t.fecha === fecha && t.sala?.id === salaId);
    if (!this.esProfesional()) {
      return propios.map((t) => ({ hora: t.hora, horaFin: t.horaFin, turno: t }));
    }
    const yo = this.miProfesional()?.id;
    const ajenos = this.ocupacion()
      .filter((o) => o.fecha === fecha && o.salaId === salaId && o.profesionalId !== yo)
      .map((o) => ({ hora: o.hora, horaFin: o.horaFin, turno: null }));
    return [...propios.map((t) => ({ hora: t.hora, horaFin: t.horaFin, turno: t })), ...ajenos];
  }

  // ───────── Panel ─────────

  /** Fecha y minuto actuales del centro (línea "ahora" y turnos en curso). */
  protected readonly ahora = signal(ahoraEn(this.zona()));
  protected readonly lineaAhora = computed(() => {
    const m = this.ahora().minutos;
    if (m < HORA_INICIO * 60 || m > HORA_FIN * 60) return null;
    return ((m - HORA_INICIO * 60) / 60) * PX_POR_HORA;
  });
  private readonly reloj = (() => {
    const id = setInterval(() => this.ahora.set(ahoraEn(this.zona())), 30_000);
    inject(DestroyRef).onDestroy(() => clearInterval(id));
    return id;
  })();

  protected color(t: Turno): ColorDisciplina {
    return colorDisciplina(t.profesional.disciplina);
  }

  protected enCurso(t: Turno): boolean {
    const a = this.ahora();
    return t.fecha === a.fecha && minutos(t.hora) <= a.minutos && a.minutos < minutos(t.horaFin);
  }

  protected readonly nombreEstado = NOMBRE_ESTADO;
  protected readonly estadosMarcables = ESTADOS_MARCABLES;
  protected readonly sePuedeMarcar = sePuedeMarcar;

  /** Admin y recepción marcan cualquier turno; el profesional, los suyos. */
  protected puedeMarcar(t: Turno): boolean {
    if (t.estado === 'cancelado_profesional') return false;
    return !this.esProfesional() || t.profesional.id === this.miProfesional()?.id;
  }

  /** Marcado en un clic; tocar el estado elegido de nuevo no hace nada. */
  protected async marcar(estado: EstadoMarcable): Promise<void> {
    const t = this.seleccionado();
    if (!t || t.estado === estado) return;
    this.guardando.set(true);
    this.errorPanel.set(null);
    try {
      const regla = this.profesionales().find((p) => p.id === t.profesional.id)?.faltazo;
      const actualizado = await this.turnosApi.marcarAsistencia(
        t.id,
        estado,
        preguntarAvisoTarde(estado, regla),
      );
      this.seleccionado.set(actualizado);
      this.turnos.update((lista) => lista.map((x) => (x.id === t.id ? actualizado : x)));
    } catch (e) {
      this.errorPanel.set(mensajeDeError(e));
    } finally {
      this.guardando.set(false);
    }
  }

  protected puedeGestionar(t: Turno): boolean {
    if (t.estado !== 'pendiente') return false;
    return !this.esProfesional() || t.profesional.id === this.miProfesional()?.id;
  }

  // ───────── Arrastrar y soltar ─────────

  protected arrastrar(t: Turno, evento: DragEvent): void {
    if (!this.puedeGestionar(t)) {
      evento.preventDefault();
      return;
    }
    const caja = (evento.currentTarget as HTMLElement).getBoundingClientRect();
    this.arrastrado = { turno: t, yAgarre: evento.clientY - caja.top };
    evento.dataTransfer?.setData('text/plain', t.id);
    if (evento.dataTransfer) evento.dataTransfer.effectAllowed = 'move';
  }

  protected sobreColumna(col: Columna, evento: DragEvent): void {
    if (!this.arrastrado) return;
    evento.preventDefault();
    if (evento.dataTransfer) evento.dataTransfer.dropEffect = 'move';
    this.columnaDestino.set(col.clave);
  }

  protected terminarArrastre(): void {
    this.arrastrado = null;
    this.columnaDestino.set(null);
  }

  /** Suelta el turno: misma duración, nuevo día y hora (y sala, en la vista por sala). */
  protected async soltar(col: Columna, evento: DragEvent): Promise<void> {
    const a = this.arrastrado;
    this.terminarArrastre();
    if (!a) return;
    evento.preventDefault();
    const caja = (evento.currentTarget as HTMLElement).getBoundingClientRect();
    const hora = horaAlSoltar(evento.clientY - caja.top, a.yAgarre);
    const t = a.turno;
    const salaId = this.vista() === 'salas' ? col.salaId : (t.sala?.id ?? null);
    if (col.fecha === t.fecha && hora === t.hora && salaId === (t.sala?.id ?? null)) return;
    const sala = salaId ? this.salas().find((s) => s.id === salaId)?.nombre : null;
    const destino = `${etiquetaDia(col.fecha)} ${hora}${sala ? ' · ' + sala : ''}`;
    if (!confirm(`¿Mover el turno de ${t.paciente.apellido}, ${t.paciente.nombre} al ${destino}?`))
      return;
    this.error.set(null);
    try {
      await this.turnosApi.mover(t.id, {
        fecha: col.fecha,
        hora,
        duracionMin: t.duracionMin,
        salaId,
      });
      this.aviso.set(`Turno movido al ${destino}.`);
      await this.cargar();
    } catch (e) {
      this.error.set(mensajeDeError(e, 'No se pudo mover el turno.'));
    }
  }

  // ───────── Recordatorios por WhatsApp ─────────

  /** Abre WhatsApp con el recordatorio del turno elegido (lo manda quien lo abre). */
  protected async recordar(t: Turno): Promise<void> {
    this.errorPanel.set(null);
    try {
      const enlace = await this.enlaceDe(t);
      if (!enlace) {
        this.errorPanel.set('El paciente no tiene un teléfono válido cargado (ni su responsable).');
        return;
      }
      window.open(enlace, '_blank', 'noopener');
    } catch (e) {
      this.errorPanel.set(mensajeDeError(e));
    }
  }

  /** Lista de los turnos pendientes de mañana, cada uno con su enlace para recordar. */
  protected async recordarManana(): Promise<void> {
    this.error.set(null);
    const manana = sumarDias(hoyEn(this.zona()), 1);
    try {
      const turnos = (await this.turnosApi.listar({ desde: manana, hasta: manana }))
        .filter((t) => t.estado === 'pendiente' && this.puedeGestionar(t))
        .sort((x, y) => x.hora.localeCompare(y.hora));
      const filas = await Promise.all(
        turnos.map(async (turno) => ({
          turno,
          enlace: await this.enlaceDe(turno),
          enviado: false,
        })),
      );
      this.recordatorios.set(filas);
    } catch (e) {
      this.error.set(mensajeDeError(e, 'No se pudieron cargar los turnos de mañana.'));
    }
  }

  protected marcarEnviado(i: number): void {
    this.recordatorios.update((l) => l && l.map((r, j) => (j === i ? { ...r, enviado: true } : r)));
  }

  private async enlaceDe(t: Turno): Promise<string | null> {
    const paciente = await this.pacientesApi.obtener(t.paciente.id);
    return enlaceRecordatorio(
      t,
      paciente,
      this.auth.sesion()?.centro?.nombre ?? 'el centro',
      hoyEn(this.zona()),
    );
  }

  protected tocarHueco(col: Columna, evento: MouseEvent): void {
    if (!this.puedeCrear()) return;
    const hora = horaEnPosicion(evento.offsetY);
    this.abrirNuevo(col.fecha, hora, col.salaId);
  }

  protected async abrirNuevo(fecha = this.fecha(), hora = '09:00', salaId: string | null = null) {
    this.form = {
      ...this.formVacio(),
      fecha,
      hora,
      salaId: salaId ?? (this.filtroSala() || ''),
      profesionalId: this.esProfesional()
        ? (this.miProfesional()?.id ?? '')
        : this.filtroProfesional() || this.unicoProfesional(),
    };
    this.seleccionado.set(null);
    this.errorPanel.set(null);
    this.panel.set('nuevo');
    this.salaAutomatica = '';
    this.sugerirLugar();
    await this.buscarPacientes();
  }

  /**
   * Turno nuevo: pone el lugar donde el profesional atiende ese día a esa hora,
   * según su horario semanal. No pisa un lugar que la persona eligió a mano.
   */
  protected sugerirLugar(): void {
    if (this.panel() !== 'nuevo') return;
    const franja = lugarSugerido(
      this.horarios(),
      this.form.profesionalId,
      this.form.fecha,
      this.form.hora,
    );
    this.sugerencia.set(franja);
    if (this.form.salaId && this.form.salaId !== this.salaAutomatica) return;
    this.form.salaId = franja?.sala.id ?? '';
    this.salaAutomatica = this.form.salaId;
  }

  protected verTurno(t: Turno | null, evento: Event): void {
    evento.stopPropagation();
    if (!t) return;
    this.seleccionado.set(t);
    this.motivoCancelacion = '';
    this.errorPanel.set(null);
    this.panel.set('detalle');
  }

  protected editar(): void {
    const t = this.seleccionado();
    if (!t) return;
    this.form = {
      ...this.formVacio(),
      pacienteId: t.paciente.id,
      profesionalId: t.profesional.id,
      salaId: t.sala?.id ?? '',
      fecha: t.fecha,
      hora: t.hora,
      duracionMin: t.duracionMin,
      observaciones: t.observaciones ?? '',
    };
    this.errorPanel.set(null);
    this.panel.set('editar');
  }

  protected cerrarPanel(): void {
    this.panel.set(null);
    this.seleccionado.set(null);
  }

  protected async buscarPacientes(): Promise<void> {
    try {
      const r = await this.pacientesApi.listar({ q: this.busquedaPaciente, porPagina: 50 });
      this.pacientes.set(r.items);
      if (r.items.length === 1) this.form.pacienteId = r.items[0].id;
    } catch {
      this.pacientes.set([]);
    }
  }

  protected async guardarNuevo(): Promise<void> {
    const f = this.form;
    if (!f.pacienteId || !f.profesionalId || !f.fecha || !f.hora || !f.duracionMin) {
      this.errorPanel.set('Completá paciente, profesional, fecha, hora y duración.');
      return;
    }
    this.guardando.set(true);
    this.errorPanel.set(null);
    try {
      const base = {
        pacienteId: f.pacienteId,
        profesionalId: f.profesionalId,
        salaId: f.salaId || null,
        hora: f.hora,
        duracionMin: Number(f.duracionMin),
        observaciones: f.observaciones || null,
      };
      if (f.repetir) {
        const r = await this.turnosApi.crearRecurrencia({
          ...base,
          diaSemana: diaSemana(f.fecha),
          fechaDesde: f.fecha,
          fechaHasta: f.repetirHasta || undefined,
        });
        this.aviso.set(
          `Se agendaron ${r.creados.length} turno(s) semanales.` +
            (r.conflictos.length
              ? ` No se agendaron ${r.conflictos.length}: ` +
                r.conflictos.map((c) => `${fechaLarga(c.fecha)} (${c.motivo})`).join('; ')
              : ''),
        );
      } else {
        await this.turnosApi.crear({ ...base, fecha: f.fecha });
        this.aviso.set('Turno agendado.');
      }
      this.cerrarPanel();
      await this.cargar();
    } catch (e) {
      this.errorPanel.set(mensajeDeError(e));
    } finally {
      this.guardando.set(false);
    }
  }

  protected async guardarCambios(): Promise<void> {
    const t = this.seleccionado();
    if (!t) return;
    const f = this.form;
    this.guardando.set(true);
    this.errorPanel.set(null);
    try {
      const actualizado = await this.turnosApi.mover(t.id, {
        fecha: f.fecha,
        hora: f.hora,
        duracionMin: Number(f.duracionMin),
        salaId: f.salaId || null,
        ...(this.esProfesional() ? {} : { profesionalId: f.profesionalId }),
        observaciones: f.observaciones || null,
      });
      this.aviso.set('Turno actualizado.');
      this.seleccionado.set(actualizado);
      this.panel.set('detalle');
      await this.cargar();
    } catch (e) {
      this.errorPanel.set(mensajeDeError(e));
    } finally {
      this.guardando.set(false);
    }
  }

  protected async cancelar(): Promise<void> {
    const t = this.seleccionado();
    if (!t) return;
    this.guardando.set(true);
    this.errorPanel.set(null);
    try {
      await this.turnosApi.cancelar(t.id, this.motivoCancelacion);
      this.aviso.set('Turno cancelado.');
      this.cerrarPanel();
      await this.cargar();
    } catch (e) {
      this.errorPanel.set(mensajeDeError(e));
    } finally {
      this.guardando.set(false);
    }
  }

  protected async terminarSemanales(): Promise<void> {
    const t = this.seleccionado();
    if (!t?.recurrenciaId) return;
    this.guardando.set(true);
    this.errorPanel.set(null);
    try {
      const r = await this.turnosApi.finalizarRecurrencia(t.recurrenciaId, t.fecha);
      this.aviso.set(
        `Se cancelaron ${r.cancelados} turno(s) semanales desde ${fechaLarga(t.fecha)}.`,
      );
      this.cerrarPanel();
      await this.cargar();
    } catch (e) {
      this.errorPanel.set(mensajeDeError(e));
    } finally {
      this.guardando.set(false);
    }
  }

  protected fechaLarga = fechaLarga;
  protected diaSemanaDe = (fecha: string) => NOMBRE_DIA[diaSemana(fecha) - 1];

  /**
   * Aviso (no bloquea) si el turno, o alguno de los semanales, cae después del
   * vencimiento del CUD del paciente.
   */
  protected avisoCudTurno(): string | null {
    const id = this.form.pacienteId || this.seleccionado()?.paciente.id;
    const p = id ? this.pacientes().find((x) => x.id === id) : undefined;
    if (!p?.tieneCud || !p.cudVencimiento || !this.form.fecha) return null;
    const vence = p.cudVencimiento.split('-').reverse().join('/');
    if (this.form.fecha > p.cudVencimiento) {
      return `El CUD de ${p.nombre} vence el ${vence}: este turno queda después del vencimiento.`;
    }
    if (this.form.repetir && this.form.repetirHasta > p.cudVencimiento) {
      return `El CUD de ${p.nombre} vence el ${vence}: los turnos semanales posteriores quedan después del vencimiento.`;
    }
    return null;
  }

  private formVacio(): FormTurno {
    return {
      pacienteId: '',
      profesionalId: '',
      salaId: '',
      fecha: this.fecha?.() ?? '',
      hora: '09:00',
      duracionMin: 45,
      observaciones: '',
      repetir: false,
      repetirHasta: '',
    };
  }
}
