import { Component, computed, inject, OnInit, signal } from '@angular/core';
import {
  FormsModule,
  NonNullableFormBuilder,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { RouterLink } from '@angular/router';
import { HorariosApi, mensajeDeError, ProfesionalesApi, SalasApi } from '../../core/api/api';
import type { HorarioAtencion, Profesional, Sala, TipoLugar } from '../../core/api/modelos';
import { AuthService } from '../../core/auth/auth.service';
import { esIndividual, nombreSalas } from '../../core/auth/modulos';
import { puede } from '../../core/auth/roles';
import { NOMBRE_DIA } from '../../core/fechas';
import { ResultadoAccion } from '../../core/formulario/resultado-accion';

/** Lunes a domingo, en el orden de la semana (1 = lunes). */
const DIAS = NOMBRE_DIA.map((nombre, i) => ({
  numero: i + 1,
  nombre: nombre[0]!.toUpperCase() + nombre.slice(1),
}));

@Component({
  selector: 'app-salas',
  imports: [ReactiveFormsModule, FormsModule, RouterLink, ResultadoAccion],
  templateUrl: './salas.html',
  styleUrl: './salas.scss',
})
export class Salas implements OnInit {
  private readonly api = inject(SalasApi);
  private readonly horariosApi = inject(HorariosApi);
  private readonly profesionalesApi = inject(ProfesionalesApi);
  private readonly auth = inject(AuthService);

  protected readonly esAdmin = computed(() => puede(this.auth.sesion()?.rol, 'admin'));
  /** Arman el horario semanal: el admin y recepción. */
  protected readonly editaHorario = computed(() =>
    puede(this.auth.sesion()?.rol, 'admin', 'recepcion'),
  );
  /** Para quien trabaja solo, las salas son los lugares donde atiende. */
  protected readonly individual = computed(() => esIndividual(this.auth.sesion()));
  protected readonly nombres = computed(() => nombreSalas(this.auth.sesion()));
  protected readonly dias = DIAS;

  protected readonly salas = signal<Sala[]>([]);
  protected readonly cargando = signal(true);
  protected readonly verInactivas = signal(false);
  protected readonly editando = signal<Sala | null>(null);
  protected readonly error = signal<string | null>(null);
  /** Resultado del formulario, junto a su botón. */
  protected readonly errorForm = signal<string | null>(null);
  protected readonly guardado = signal<string | null>(null);
  protected readonly guardando = signal(false);

  protected readonly form = inject(NonNullableFormBuilder).group({
    nombre: ['', [Validators.required, Validators.maxLength(80)]],
    direccion: ['', Validators.maxLength(255)],
    descripcion: ['', Validators.maxLength(255)],
    tipo: ['presencial' as TipoLugar],
    enlace: ['', [Validators.maxLength(500), Validators.pattern(/^https?:\/\/\S+$/i)]],
  });

  // ── Horario semanal ──
  protected readonly profesionales = signal<Profesional[]>([]);
  protected readonly horarios = signal<HorarioAtencion[]>([]);
  protected readonly profesionalElegido = signal('');
  protected nuevaFranja = { diaSemana: 1, desde: '08:00', hasta: '12:00', salaId: '' };
  protected readonly errorHorario = signal<string | null>(null);
  protected readonly guardadoHorario = signal<string | null>(null);
  protected readonly guardandoHorario = signal(false);

  protected readonly salasActivas = computed(() => this.salas().filter((s) => s.activa));
  /** Profesionales cuyo horario se puede ver: el profesional ve el suyo. */
  protected readonly profesionalesVisibles = computed(() => {
    const todos = this.profesionales().filter((p) => p.activo !== false);
    if (this.auth.sesion()?.rol !== 'profesional') return todos;
    const yo = this.auth.sesion()?.usuario.id;
    return todos.filter((p) => p.usuarioId === yo);
  });
  /** Franjas del profesional elegido, agrupadas por día. */
  protected readonly semana = computed(() => {
    const id = this.profesionalElegido();
    const propias = this.horarios().filter((h) => h.profesionalId === id);
    return DIAS.map((d) => ({
      ...d,
      franjas: propias.filter((h) => h.diaSemana === d.numero),
    })).filter((d) => d.franjas.length > 0);
  });

  ngOnInit(): void {
    void this.cargar();
    void this.cargarHorario();
  }

  protected async cargar(): Promise<void> {
    this.cargando.set(true);
    try {
      this.salas.set(await this.api.listar(this.verInactivas()));
      const activas = this.salasActivas();
      if (!activas.some((s) => s.id === this.nuevaFranja.salaId))
        this.nuevaFranja.salaId = activas[0]?.id ?? '';
    } catch (e) {
      this.error.set(
        mensajeDeError(e, `No se pudieron cargar los ${this.nombres().plural.toLowerCase()}.`),
      );
    } finally {
      this.cargando.set(false);
    }
  }

  private async cargarHorario(): Promise<void> {
    try {
      const [profesionales, horarios] = await Promise.all([
        this.profesionalesApi.listar(),
        this.horariosApi.listar(),
      ]);
      this.profesionales.set(profesionales);
      this.horarios.set(horarios);
      if (!this.profesionalElegido())
        this.profesionalElegido.set(this.profesionalesVisibles()[0]?.id ?? '');
    } catch (e) {
      this.errorHorario.set(mensajeDeError(e, 'No se pudo cargar el horario semanal.'));
    }
  }

  protected alternarInactivas(): void {
    this.verInactivas.update((v) => !v);
    void this.cargar();
  }

  protected editar(sala: Sala): void {
    this.editando.set(sala);
    this.form.setValue({
      nombre: sala.nombre,
      direccion: sala.direccion ?? '',
      descripcion: sala.descripcion ?? '',
      tipo: sala.tipo,
      enlace: sala.enlace ?? '',
    });
    this.error.set(null);
  }

  protected cancelar(): void {
    this.editando.set(null);
    this.form.reset();
    this.error.set(null);
    this.errorForm.set(null);
  }

  protected async guardar(): Promise<void> {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.guardando.set(true);
    this.errorForm.set(null);
    this.guardado.set(null);
    try {
      const v = this.form.getRawValue();
      // El enlace solo tiene sentido en un lugar virtual.
      const datos = { ...v, enlace: v.tipo === 'virtual' ? v.enlace : '' };
      const actual = this.editando();
      if (actual) await this.api.actualizar(actual.id, datos);
      else await this.api.crear(datos);
      this.cancelar();
      this.guardado.set(
        actual ? 'Cambios guardados.' : this.individual() ? 'Lugar agregado.' : 'Sala agregada.',
      );
      await this.cargar();
    } catch (e) {
      this.errorForm.set(mensajeDeError(e));
    } finally {
      this.guardando.set(false);
    }
  }

  protected async alternarActiva(sala: Sala): Promise<void> {
    try {
      await this.api.actualizar(sala.id, { activa: !sala.activa });
      await this.cargar();
    } catch (e) {
      this.error.set(mensajeDeError(e));
    }
  }

  protected async agregarFranja(): Promise<void> {
    const f = this.nuevaFranja;
    const salaId = f.salaId;
    if (!this.profesionalElegido() || !salaId) {
      this.errorHorario.set(`Elegí el profesional y el ${this.nombres().singular.toLowerCase()}.`);
      return;
    }
    if (!f.desde || !f.hasta || f.desde >= f.hasta) {
      this.errorHorario.set('La hora de fin tiene que ser posterior a la de inicio.');
      return;
    }
    this.guardandoHorario.set(true);
    this.errorHorario.set(null);
    this.guardadoHorario.set(null);
    try {
      await this.horariosApi.crear({
        profesionalId: this.profesionalElegido(),
        salaId,
        diaSemana: Number(f.diaSemana),
        desde: f.desde,
        hasta: f.hasta,
      });
      this.guardadoHorario.set('Franja agregada.');
      this.horarios.set(await this.horariosApi.listar());
    } catch (e) {
      this.errorHorario.set(mensajeDeError(e));
    } finally {
      this.guardandoHorario.set(false);
    }
  }

  protected async quitarFranja(h: HorarioAtencion): Promise<void> {
    this.errorHorario.set(null);
    this.guardadoHorario.set(null);
    try {
      await this.horariosApi.borrar(h.id);
      this.horarios.update((lista) => lista.filter((x) => x.id !== h.id));
    } catch (e) {
      this.errorHorario.set(mensajeDeError(e));
    }
  }

  protected nombreProfesional(p: Profesional): string {
    return `${p.nombre} ${p.apellido}`;
  }
}
