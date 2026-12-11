import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { ProfesionalesApi, UsuariosApi } from '../../core/api/api';
import type { Profesional } from '../../core/api/modelos';
import { AuthService } from '../../core/auth/auth.service';
import { Profesionales } from './profesionales';

const prof = (id: string, apellido: string, extra: Partial<Profesional> = {}): Profesional => ({
  id,
  nombre: 'Ana',
  apellido,
  disciplina: 'Psicología',
  matricula: null,
  usuarioId: null,
  activo: true,
  faltazo: { activo: false, toleranciaHoras: 24 },
  ...extra,
});

describe('Profesionales', () => {
  const api = { listar: vi.fn(), crear: vi.fn(), actualizar: vi.fn() };
  const usuarios = { listar: vi.fn() };
  let sesion: {
    rol: string;
    usuario: { id: string };
    centro: { modulos: string[]; plan?: { codigo: string; nombre: string } };
  };

  async function crear() {
    await TestBed.configureTestingModule({
      imports: [Profesionales],
      providers: [
        { provide: ProfesionalesApi, useValue: api },
        { provide: UsuariosApi, useValue: usuarios },
        { provide: AuthService, useValue: { sesion: () => sesion } },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(Profesionales);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  const fila = (el: HTMLElement, texto: string) =>
    Array.from(el.querySelectorAll('.lista__item')).find((f) => f.textContent?.includes(texto))!;
  const botones = (f: Element) =>
    Array.from(f.querySelectorAll('button')).map((b) => b.textContent?.trim());

  beforeEach(() => {
    Object.values(api).forEach((f) => f.mockReset());
    usuarios.listar.mockReset();
    api.listar.mockResolvedValue([
      prof('p1', 'Ríos', { usuarioId: 'u-prof' }),
      prof('p2', 'Paz', { matricula: 'MP 123' }),
    ]);
    usuarios.listar.mockResolvedValue([
      {
        id: 'm1',
        rol: 'profesional',
        activo: true,
        usuario: { id: 'u-prof', email: 'rios@centro.com', nombre: 'Ríos', activo: true },
      },
    ]);
    sesion = {
      rol: 'admin',
      usuario: { id: 'u-admin' },
      centro: { modulos: ['agenda', 'pacientes', 'cobros', 'liquidacion'] },
    };
  });

  it('el admin ve todas las acciones y la cuenta vinculada', async () => {
    const { el } = await crear();
    expect(el.textContent).toContain('Nuevo profesional');
    expect(fila(el, 'Ríos').textContent).toContain('rios@centro.com');
    expect(fila(el, 'Paz').textContent).toContain('Mat. MP 123');
    expect(botones(fila(el, 'Paz'))).toEqual(['Faltazos', 'Editar', 'Acuerdo', 'Dar de baja']);
  });

  it('sin el módulo de liquidación no hay acuerdos; sin cobros, no hay faltazos', async () => {
    sesion.centro.modulos = ['agenda', 'pacientes'];
    const { el } = await crear();
    expect(botones(fila(el, 'Paz'))).toEqual(['Editar', 'Dar de baja']);
  });

  it('en un plan Individual con su ficha cargada no ofrece otro profesional', async () => {
    sesion.centro.plan = { codigo: 'individual-full', nombre: 'Individual Full' };
    api.listar.mockResolvedValue([prof('p1', 'Ríos', { usuarioId: 'u-admin' })]);
    const { el } = await crear();
    expect(el.textContent).not.toContain('Nuevo profesional');
    expect(el.textContent).toContain('Tu plan es para un profesional que trabaja solo.');
  });

  it('en un plan Individual todavía sin ficha sí deja cargarla', async () => {
    sesion.centro.plan = { codigo: 'individual-basico', nombre: 'Individual Básico' };
    api.listar.mockResolvedValue([]);
    const { el } = await crear();
    expect(el.textContent).toContain('Nuevo profesional');
  });

  it('el profesional solo ve la regla de faltazo de su propia ficha', async () => {
    sesion = { ...sesion, rol: 'profesional', usuario: { id: 'u-prof' } };
    const { el } = await crear();
    expect(el.textContent).not.toContain('Nuevo profesional');
    expect(usuarios.listar).not.toHaveBeenCalled();
    expect(botones(fila(el, 'Ríos'))).toEqual(['Faltazos']);
    expect(botones(fila(el, 'Paz'))).toEqual([]);
  });

  /** Abre el formulario de alta y completa nombre, apellido y disciplina. */
  async function abrirAlta() {
    const ctx = await crear();
    (
      Array.from(ctx.el.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Nuevo profesional'),
      ) as HTMLButtonElement
    ).click();
    ctx.fixture.detectChanges();
    const form = ctx.el.querySelector('form')!;
    const valores = ['Pía', 'Luna', 'Fonoaudiología', ''];
    valores.forEach((v, i) => {
      const c = form.querySelectorAll('input')[i] as HTMLInputElement;
      c.value = v;
      c.dispatchEvent(new Event('input'));
    });
    const escribir = (nombre: string, valor: string) => {
      const c = form.querySelector(`[formControlName="${nombre}"]`) as HTMLInputElement;
      c.value = valor;
      c.dispatchEvent(new Event('input'));
    };
    const elegirModo = (modo: string) => {
      (form.querySelector(`input[type="radio"][value="${modo}"]`) as HTMLInputElement).click();
      ctx.fixture.detectChanges();
    };
    const enviar = async () => {
      form.dispatchEvent(new Event('submit'));
      await ctx.fixture.whenStable();
      ctx.fixture.detectChanges();
    };
    return { ...ctx, form, escribir, elegirModo, enviar };
  }
  const datos = { nombre: 'Pía', apellido: 'Luna', disciplina: 'Fonoaudiología', matricula: '' };

  it('por defecto le crea la cuenta junto con la ficha, en un paso', async () => {
    api.crear.mockResolvedValue(prof('p3', 'Luna'));
    const { el, escribir, enviar } = await abrirAlta();
    expect(
      (el.querySelector('input[type="radio"][value="crear"]') as HTMLInputElement).checked,
    ).toBe(true);
    escribir('email', ' Pia@Centro.com ');
    escribir('password', 'una-clave-larga');
    await enviar();
    expect(api.crear).toHaveBeenCalledWith({
      ...datos,
      cuenta: { email: 'Pia@Centro.com', password: 'una-clave-larga' },
    });
    expect(el.textContent).toContain('Entra con pia@centro.com');
  });

  it('si ya tiene cuenta, se puede dejar la contraseña vacía', async () => {
    api.crear.mockResolvedValue(prof('p3', 'Luna'));
    const { escribir, enviar } = await abrirAlta();
    escribir('email', 'pia@otro.com');
    await enviar();
    expect(api.crear).toHaveBeenCalledWith({ ...datos, cuenta: { email: 'pia@otro.com' } });
  });

  it('pide un email válido y una contraseña de 10 caracteres', async () => {
    const { el, escribir, enviar } = await abrirAlta();
    await enviar();
    expect(el.textContent).toContain('Ingresá un email válido.');
    escribir('email', 'pia@centro.com');
    escribir('password', 'corta');
    await enviar();
    expect(el.textContent).toContain('al menos 10 caracteres');
    expect(api.crear).not.toHaveBeenCalled();
  });

  it('vincula una cuenta del centro que todavía no tiene ficha', async () => {
    usuarios.listar.mockResolvedValue([
      {
        id: 'm1',
        rol: 'profesional',
        activo: true,
        usuario: { id: 'u-prof', email: 'rios@centro.com', nombre: 'Ríos', activo: true },
      },
      {
        id: 'm2',
        rol: 'profesional',
        activo: true,
        usuario: { id: 'u-libre', email: 'pia@centro.com', nombre: 'Pía Luna', activo: true },
      },
    ]);
    api.crear.mockResolvedValue(prof('p3', 'Luna'));
    const { form, elegirModo, enviar } = await abrirAlta();
    elegirModo('existente');
    const cuenta = form.querySelector('select') as HTMLSelectElement;
    // Ríos ya tiene su ficha: solo se ofrece la cuenta libre.
    expect(Array.from(cuenta.options).map((o) => o.value)).toEqual(['', 'u-libre']);
    cuenta.value = 'u-libre';
    cuenta.dispatchEvent(new Event('change'));
    await enviar();
    expect(api.crear).toHaveBeenCalledWith({ ...datos, usuarioId: 'u-libre' });
  });

  it('sin cuenta, figura solo en la agenda', async () => {
    api.crear.mockResolvedValue(prof('p3', 'Luna'));
    const { el, elegirModo, enviar } = await abrirAlta();
    // Sin cuentas libres no se ofrece «una cuenta que ya está».
    expect(el.querySelector('input[type="radio"][value="existente"]')).toBeNull();
    elegirModo('ninguna');
    expect(el.querySelector('[formControlName="email"]')).toBeNull();
    await enviar();
    expect(api.crear).toHaveBeenCalledWith({ ...datos, usuarioId: null });
  });

  it('no guarda sin nombre, apellido y disciplina', async () => {
    const { fixture, el } = await crear();
    (
      Array.from(el.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Nuevo profesional'),
      ) as HTMLButtonElement
    ).click();
    fixture.detectChanges();
    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    fixture.detectChanges();
    expect(api.crear).not.toHaveBeenCalled();
    expect(el.textContent).toContain('Completá nombre, apellido y disciplina.');
  });

  it('muestra el límite del plan al dar de alta', async () => {
    api.crear.mockRejectedValue(
      new HttpErrorResponse({
        status: 403,
        error: { message: 'El plan Individual permite hasta 1 profesional activo' },
      }),
    );
    const { el, elegirModo, enviar } = await abrirAlta();
    elegirModo('ninguna');
    await enviar();
    expect(el.querySelector('[role=alert]')?.textContent).toContain(
      'permite hasta 1 profesional activo',
    );
  });
});
