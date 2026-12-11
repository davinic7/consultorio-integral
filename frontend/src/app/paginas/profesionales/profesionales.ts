import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { mensajeDeError, ProfesionalesApi, UsuariosApi } from '../../core/api/api';
import type { Miembro, Profesional } from '../../core/api/modelos';
import { AuthService } from '../../core/auth/auth.service';
import { esIndividual, tieneModulo } from '../../core/auth/modulos';
import { puede } from '../../core/auth/roles';
import { AcuerdoProfesional } from './acuerdo-profesional';
import { ReglaFaltazoForm } from './regla-faltazo';
import { ResultadoAccion } from '../../core/formulario/resultado-accion';

type ModoCuenta = 'crear' | 'existente' | 'ninguna';

@Component({
  selector: 'app-profesionales',
  imports: [ReactiveFormsModule, AcuerdoProfesional, ReglaFaltazoForm, ResultadoAccion],
  templateUrl: './profesionales.html',
  styles: `
    .cuenta {
      display: flex;
      flex-direction: column;
      gap: 0.125rem;
      margin: 0;
      padding: 0;
      border: 0;
    }
    .cuenta legend {
      margin-bottom: 0.25rem;
      font-size: 0.8125rem;
      font-weight: 600;
    }
  `,
})
export class Profesionales implements OnInit {
  private readonly api = inject(ProfesionalesApi);
  private readonly auth = inject(AuthService);
  private readonly usuariosApi = inject(UsuariosApi);

  protected readonly esAdmin = computed(() => puede(this.auth.sesion()?.rol, 'admin'));
  /** Los acuerdos de alquiler van con la liquidación del plan. */
  protected readonly conAcuerdos = computed(
    () => this.esAdmin() && tieneModulo(this.auth.sesion(), 'liquidacion'),
  );
  /**
   * Un plan Individual es para un solo profesional: con su ficha cargada, no se
   * ofrece "Nuevo profesional" (la API igual lo rechazaría por el límite del plan).
   */
  protected readonly planCompleto = computed(
    () => esIndividual(this.auth.sesion()) && this.profesionales().some((p) => p.activo),
  );
  /** Profesional cuya regla de faltazo se está viendo. */
  protected readonly faltazoDe = signal<Profesional | null>(null);
  /** La regla la cambia la administración o el propio profesional (con el módulo de cobros). */
  protected puedeVerFaltazo(p: Profesional): boolean {
    const s = this.auth.sesion();
    if (!tieneModulo(s, 'cobros')) return false;
    return this.esAdmin() || (!!p.usuarioId && p.usuarioId === s?.usuario.id);
  }
  /** Profesional cuyo acuerdo de alquiler se está viendo. */
  protected readonly acuerdoDe = signal<Profesional | null>(null);
  protected readonly profesionales = signal<Profesional[]>([]);
  protected readonly cargando = signal(true);
  protected readonly verInactivos = signal(false);
  protected readonly formAbierto = signal(false);
  protected readonly editando = signal<Profesional | null>(null);
  protected readonly error = signal<string | null>(null);
  /** Error del formulario (junto a su botón) y aviso de guardado (junto a «Nuevo profesional»). */
  protected readonly errorForm = signal<string | null>(null);
  protected readonly guardado = signal<string | null>(null);
  protected readonly guardando = signal(false);
  /** Usuarios del centro con rol profesional o administración, para vincular su cuenta. */
  protected readonly cuentas = signal<Miembro[]>([]);

  protected readonly form = inject(NonNullableFormBuilder).group({
    nombre: ['', [Validators.required, Validators.maxLength(80)]],
    apellido: ['', [Validators.required, Validators.maxLength(80)]],
    disciplina: ['', [Validators.required, Validators.maxLength(80)]],
    matricula: ['', Validators.maxLength(40)],
    usuarioId: [''],
    /** Alta: crearle la cuenta (por defecto), usar una que ya está en el centro o ninguna. */
    modoCuenta: ['crear' as ModoCuenta],
    email: ['', [Validators.email, Validators.maxLength(160)]],
    password: ['', [Validators.minLength(10), Validators.maxLength(200)]],
  });
  protected readonly modoCuenta = toSignal(this.form.controls.modoCuenta.valueChanges, {
    initialValue: this.form.controls.modoCuenta.value,
  });
  /** Qué falta para guardar (se muestra después de intentar). */
  protected readonly faltante = signal<string | null>(null);
  /** Cuentas del centro que todavía no tienen ficha de profesional. */
  protected readonly cuentasLibres = computed(() => {
    const usadas = new Set(this.profesionales().map((p) => p.usuarioId));
    return this.cuentas().filter((c) => !usadas.has(c.usuario.id));
  });

  ngOnInit(): void {
    void this.cargar();
    if (this.esAdmin()) void this.cargarCuentas();
  }

  private async cargarCuentas(): Promise<void> {
    try {
      const miembros = await this.usuariosApi.listar();
      this.cuentas.set(
        miembros.filter((m) => (m.rol === 'profesional' || m.rol === 'admin') && m.activo),
      );
    } catch {
      this.cuentas.set([]);
    }
  }

  /** Email de la cuenta vinculada, para mostrar en la lista. */
  protected cuentaDe(usuarioId: string | null): string | null {
    return this.cuentas().find((c) => c.usuario.id === usuarioId)?.usuario.email ?? null;
  }

  protected async cargar(): Promise<void> {
    this.cargando.set(true);
    try {
      this.profesionales.set(await this.api.listar(this.verInactivos()));
    } catch (e) {
      this.error.set(mensajeDeError(e, 'No se pudieron cargar los profesionales.'));
    } finally {
      this.cargando.set(false);
    }
  }

  protected alternarInactivos(): void {
    this.verInactivos.update((v) => !v);
    void this.cargar();
  }

  protected nuevo(): void {
    this.editando.set(null);
    this.form.reset();
    this.faltante.set(null);
    this.formAbierto.set(true);
    this.error.set(null);
    this.errorForm.set(null);
  }

  protected editar(p: Profesional): void {
    this.editando.set(p);
    this.form.setValue({
      nombre: p.nombre,
      apellido: p.apellido,
      disciplina: p.disciplina,
      matricula: p.matricula ?? '',
      usuarioId: p.usuarioId ?? '',
      modoCuenta: 'existente',
      email: '',
      password: '',
    });
    this.faltante.set(null);
    this.formAbierto.set(true);
    this.error.set(null);
  }

  protected verFaltazo(p: Profesional): void {
    this.formAbierto.set(false);
    this.acuerdoDe.set(null);
    this.faltazoDe.set(p);
  }

  protected verAcuerdo(p: Profesional): void {
    this.formAbierto.set(false);
    this.faltazoDe.set(null);
    this.acuerdoDe.set(p);
  }

  protected cerrar(): void {
    this.formAbierto.set(false);
    this.editando.set(null);
    this.error.set(null);
    this.errorForm.set(null);
  }

  /** Lo que falta completar, según cómo va a entrar al sistema. */
  private validar(): string | null {
    const c = this.form.controls;
    if (c.nombre.invalid || c.apellido.invalid || c.disciplina.invalid || c.matricula.invalid) {
      return 'Completá nombre, apellido y disciplina.';
    }
    if (this.editando()) return null;
    const modo = c.modoCuenta.value;
    if (modo === 'crear') {
      if (!c.email.value.trim() || c.email.invalid) return 'Ingresá un email válido.';
      if (c.password.invalid) return 'La contraseña necesita al menos 10 caracteres.';
    }
    if (modo === 'existente' && !c.usuarioId.value) return 'Elegí la cuenta.';
    return null;
  }

  protected async guardar(): Promise<void> {
    const falta = this.validar();
    this.faltante.set(falta);
    if (falta) {
      this.form.markAllAsTouched();
      return;
    }
    this.guardando.set(true);
    this.errorForm.set(null);
    this.guardado.set(null);
    try {
      const { usuarioId, modoCuenta, email, password, ...resto } = this.form.getRawValue();
      const actual = this.editando();
      let aviso = 'Cambios guardados.';
      if (actual) {
        await this.api.actualizar(actual.id, { ...resto, usuarioId: usuarioId || null });
      } else if (modoCuenta === 'crear') {
        await this.api.crear({
          ...resto,
          cuenta: { email: email.trim(), ...(password ? { password } : {}) },
        });
        aviso = `Profesional agregado. Entra con ${email.trim().toLowerCase()}.`;
      } else {
        await this.api.crear({
          ...resto,
          usuarioId: modoCuenta === 'existente' ? usuarioId : null,
        });
        aviso = 'Profesional agregado.';
      }
      this.cerrar();
      this.guardado.set(aviso);
      await this.cargar();
      if (modoCuenta === 'crear' && !actual) await this.cargarCuentas();
    } catch (e) {
      this.errorForm.set(mensajeDeError(e));
    } finally {
      this.guardando.set(false);
    }
  }

  protected async alternarActivo(p: Profesional): Promise<void> {
    try {
      await this.api.actualizar(p.id, { activo: !p.activo });
      await this.cargar();
    } catch (e) {
      this.error.set(mensajeDeError(e));
    }
  }
}
