import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { RegistroApi } from '../../core/api/api';
import type { OfertaRegistro, PlanRegistro } from '../../core/auth/auth.models';
import { AuthService } from '../../core/auth/auth.service';
import { NOMBRE_MODULO } from '../../core/auth/modulos';
import { plata } from '../../core/cobros';
import { Isotipo } from '../../core/marca/marca';

/**
 * Registro público (docs/decisiones.md §25): quien quiere usar el sistema da de alta
 * su centro o su consultorio, con días de prueba, y entra en el momento. Si el
 * registro está cerrado, la pantalla lo dice y manda a ingresar.
 */
@Component({
  selector: 'app-registro',
  imports: [ReactiveFormsModule, RouterLink, Isotipo],
  styleUrls: ['../login/login.scss', './registro.scss'],
  templateUrl: './registro.html',
})
export class Registro implements OnInit {
  private readonly api = inject(RegistroApi);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  protected readonly oferta = signal<OfertaRegistro | null>(null);
  protected readonly cargando = signal(true);
  protected readonly enviando = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly plata = plata;

  protected readonly form = inject(NonNullableFormBuilder).group({
    centro: ['', [Validators.required, Validators.minLength(2), Validators.maxLength(120)]],
    plan: ['', Validators.required],
    nombre: ['', [Validators.required, Validators.maxLength(120)]],
    email: ['', [Validators.required, Validators.email]],
    password: ['', [Validators.required, Validators.minLength(10)]],
    atiende: [true],
    apellido: [''],
    disciplina: [''],
    matricula: [''],
  });

  private readonly planElegido = signal('');
  protected readonly plan = computed<PlanRegistro | null>(
    () => this.oferta()?.planes.find((p) => p.codigo === this.planElegido()) ?? null,
  );

  async ngOnInit(): Promise<void> {
    try {
      const oferta = await this.api.oferta();
      this.oferta.set(oferta);
      const primero = oferta.planes[0]?.codigo ?? '';
      this.form.controls.plan.setValue(primero);
      this.planElegido.set(primero);
    } catch {
      this.oferta.set({ abierto: false, diasPrueba: 0, planes: [] });
    } finally {
      this.cargando.set(false);
    }
    this.form.controls.plan.valueChanges.subscribe((v) => this.planElegido.set(v));
  }

  protected modulos(p: PlanRegistro): string {
    return p.modulos.map((m) => NOMBRE_MODULO[m]).join(' · ');
  }

  protected limite(n: number | null, uno: string, varios: string): string | null {
    if (n === null) return null;
    if (n === 0) return `Sin ${varios}`;
    return n === 1 ? `1 ${uno}` : `Hasta ${n} ${varios}`;
  }

  protected async registrar(): Promise<void> {
    const v = this.form.getRawValue();
    const faltaProfesional = v.atiende && (!v.apellido.trim() || !v.disciplina.trim());
    if (this.form.invalid || faltaProfesional) {
      this.form.markAllAsTouched();
      this.error.set(
        faltaProfesional
          ? 'Completá tu apellido y tu disciplina, o destildá «Atiendo pacientes».'
          : 'Revisá los datos marcados.',
      );
      return;
    }
    this.enviando.set(true);
    this.error.set(null);
    try {
      const nombre = v.nombre.trim();
      await this.auth.registrar({
        centro: v.centro.trim(),
        plan: v.plan,
        admin: { nombre, email: v.email.trim(), password: v.password },
        ...(v.atiende
          ? {
              atiende: {
                nombre: nombre.split(/\s+/)[0],
                apellido: v.apellido.trim(),
                disciplina: v.disciplina.trim(),
                ...(v.matricula.trim() ? { matricula: v.matricula.trim() } : {}),
              },
            }
          : {}),
      });
      await this.router.navigateByUrl('/');
    } catch (e) {
      this.error.set(mensajeDeError(e));
    } finally {
      this.enviando.set(false);
    }
  }
}

function mensajeDeError(e: unknown): string {
  if (e instanceof HttpErrorResponse) {
    if (e.status === 0) return 'No se pudo conectar con el servidor.';
    if (e.status === 429) return 'Demasiados registros desde esta conexión. Probá más tarde.';
    if (e.status === 401 || e.status === 400) {
      const m = (e.error as { message?: unknown } | null)?.message;
      if (typeof m === 'string') return m;
    }
    if (e.status === 404) return 'El registro está cerrado.';
  }
  return 'No se pudo completar el registro. Probá de nuevo.';
}
