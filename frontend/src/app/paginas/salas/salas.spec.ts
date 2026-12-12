import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { HorariosApi, ProfesionalesApi, SalasApi } from '../../core/api/api';
import type { HorarioAtencion, Profesional, Sala } from '../../core/api/modelos';
import { AuthService } from '../../core/auth/auth.service';
import { Salas } from './salas';

const sala = (id: string, nombre: string, activa = true, direccion: string | null = null): Sala =>
  ({ id, nombre, descripcion: null, direccion, activa, tipo: 'presencial', enlace: null }) as Sala;
const profesional = (id: string, nombre: string, usuarioId: string | null = null) =>
  ({ id, nombre, apellido: 'Pérez', usuarioId, activo: true }) as Profesional;
const franja = (id: string, profesionalId: string, diaSemana: number): HorarioAtencion => ({
  id,
  profesionalId,
  diaSemana,
  desde: '08:00',
  hasta: '12:00',
  sala: { id: 's2', nombre: 'Consultorio azul', direccion: 'Rivadavia 100', activa: true },
});

describe('Salas', () => {
  const api = { listar: vi.fn(), crear: vi.fn(), actualizar: vi.fn() };
  const horarios = { listar: vi.fn(), crear: vi.fn(), borrar: vi.fn() };
  const profesionales = { listar: vi.fn() };
  let rol = 'admin';
  let plan = 'centro-full';

  beforeEach(async () => {
    [...Object.values(api), ...Object.values(horarios), profesionales.listar].forEach((f) =>
      f.mockReset(),
    );
    rol = 'admin';
    plan = 'centro-full';
    api.listar.mockResolvedValue([sala('s1', 'Sala 1'), sala('s2', 'Consultorio azul')]);
    horarios.listar.mockResolvedValue([]);
    profesionales.listar.mockResolvedValue([]);
    await TestBed.configureTestingModule({
      imports: [Salas],
      providers: [
        provideRouter([]),
        { provide: SalasApi, useValue: api },
        { provide: HorariosApi, useValue: horarios },
        { provide: ProfesionalesApi, useValue: profesionales },
        {
          provide: AuthService,
          useValue: {
            sesion: () => ({
              rol,
              usuario: { id: 'u1' },
              centro: { plan: { codigo: plan, nombre: plan } },
            }),
          },
        },
      ],
    }).compileComponents();
  });

  async function crear() {
    const fixture = TestBed.createComponent(Salas);
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  function escribir(input: HTMLInputElement, valor: string) {
    input.value = valor;
    input.dispatchEvent(new Event('input'));
  }

  it('lista las salas y el admin ve el formulario y las acciones', async () => {
    const { el } = await crear();
    expect(api.listar).toHaveBeenCalledWith(false);
    expect(el.textContent).toContain('Consultorio azul');
    expect(el.querySelector('form')).not.toBeNull();
    expect(el.textContent).toContain('Dar de baja');
  });

  it('recepción y profesionales solo miran', async () => {
    rol = 'recepcion';
    const { el } = await crear();
    expect(el.textContent).toContain('Sala 1');
    expect(el.querySelector('form')).toBeNull();
    expect(el.textContent).not.toContain('Dar de baja');
  });

  it('no agrega una sala sin nombre', async () => {
    const { fixture, el } = await crear();
    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    fixture.detectChanges();
    expect(api.crear).not.toHaveBeenCalled();
    expect(el.textContent).toContain('El nombre es obligatorio.');
  });

  it('agrega una sala y recarga la lista', async () => {
    api.crear.mockResolvedValue(sala('s3', 'Sala 3'));
    const { fixture, el } = await crear();
    const [nombre, , descripcion] = Array.from(
      el.querySelectorAll('form input'),
    ) as HTMLInputElement[];
    escribir(nombre, 'Sala 3');
    escribir(descripcion, 'Con camilla');
    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    expect(api.crear).toHaveBeenCalledWith({
      nombre: 'Sala 3',
      direccion: '',
      descripcion: 'Con camilla',
      tipo: 'presencial',
      enlace: '',
    });
    expect(api.listar).toHaveBeenCalledTimes(2);
  });

  it('edita una sala existente', async () => {
    api.actualizar.mockResolvedValue(sala('s1', 'Sala Uno'));
    const { fixture, el } = await crear();
    const editar = Array.from(el.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Editar',
    )!;
    editar.click();
    fixture.detectChanges();
    const nombre = el.querySelector('form input') as HTMLInputElement;
    expect(nombre.value).toBe('Sala 1');
    escribir(nombre, 'Sala Uno');
    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    expect(api.actualizar).toHaveBeenCalledWith('s1', {
      nombre: 'Sala Uno',
      direccion: '',
      descripcion: '',
      tipo: 'presencial',
      enlace: '',
    });
  });

  it('muestra el límite del plan cuando la API lo rechaza', async () => {
    api.crear.mockRejectedValue(
      new HttpErrorResponse({
        status: 403,
        error: { message: 'El plan Centro permite hasta 1 sala activa' },
      }),
    );
    const { fixture, el } = await crear();
    escribir(el.querySelector('form input') as HTMLInputElement, 'Otra');
    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.querySelector('[role=alert]')?.textContent).toContain('permite hasta 1 sala activa');
  });

  it('para quien trabaja solo son lugares, con dirección', async () => {
    plan = 'individual-full';
    api.crear.mockResolvedValue(sala('s3', 'Escuela'));
    const { fixture, el } = await crear();
    expect(el.querySelector('h1')?.textContent).toContain('Lugares');
    const [nombre, direccion] = Array.from(el.querySelectorAll('form input')) as HTMLInputElement[];
    escribir(nombre, 'Escuela San José');
    escribir(direccion, 'Belgrano 50');
    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    fixture.detectChanges();
    expect(api.crear).toHaveBeenCalledWith({
      nombre: 'Escuela San José',
      direccion: 'Belgrano 50',
      descripcion: '',
      tipo: 'presencial',
      enlace: '',
    });
    expect(el.textContent).toContain('Lugar agregado.');
  });

  it('un lugar virtual pide el enlace de la videollamada en vez de la dirección', async () => {
    plan = 'individual-full';
    api.crear.mockResolvedValue(sala('s3', 'Online'));
    const { fixture, el } = await crear();
    const tipo = el.querySelector('form select') as HTMLSelectElement;
    tipo.value = 'virtual';
    tipo.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(el.textContent).toContain('Enlace de la videollamada');
    const [nombre, enlace] = Array.from(el.querySelectorAll('form input')) as HTMLInputElement[];
    escribir(nombre, 'Online');
    escribir(enlace, 'javascript:alert(1)');
    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    fixture.detectChanges();
    expect(api.crear).not.toHaveBeenCalled();
    escribir(enlace, 'https://meet.example.com/abc');
    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    expect(api.crear).toHaveBeenCalledWith({
      nombre: 'Online',
      direccion: '',
      descripcion: '',
      tipo: 'virtual',
      enlace: 'https://meet.example.com/abc',
    });
  });

  it('muestra el horario semanal y agrega una franja', async () => {
    profesionales.listar.mockResolvedValue([profesional('p1', 'Inés')]);
    horarios.listar.mockResolvedValue([franja('h1', 'p1', 1)]);
    horarios.crear.mockResolvedValue(franja('h2', 'p1', 3));
    const { fixture, el } = await crear();
    expect(el.textContent).toContain('Lunes');
    expect(el.textContent).toContain('08:00 a 12:00 · Consultorio azul');
    expect(el.textContent).toContain('Rivadavia 100');
    const formHorario = el.querySelectorAll('form')[1]!;
    const dia = formHorario.querySelector('select[name=dia]') as HTMLSelectElement;
    dia.value = dia.options[2]!.value;
    dia.dispatchEvent(new Event('change'));
    formHorario.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    expect(horarios.crear).toHaveBeenCalledWith({
      profesionalId: 'p1',
      salaId: 's1',
      diaSemana: 3,
      desde: '08:00',
      hasta: '12:00',
    });
    expect(horarios.listar).toHaveBeenCalledTimes(2);
  });

  it('quita una franja del horario', async () => {
    profesionales.listar.mockResolvedValue([profesional('p1', 'Inés')]);
    horarios.listar.mockResolvedValue([franja('h1', 'p1', 1)]);
    horarios.borrar.mockResolvedValue(undefined);
    const { fixture, el } = await crear();
    Array.from(el.querySelectorAll('button'))
      .find((b) => b.textContent?.trim() === 'Quitar')!
      .click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(horarios.borrar).toHaveBeenCalledWith('h1');
    expect(el.textContent).toContain('Todavía no hay horario cargado.');
  });

  it('un profesional ve su horario y no lo edita', async () => {
    rol = 'profesional';
    profesionales.listar.mockResolvedValue([
      profesional('p1', 'Otra'),
      profesional('p2', 'Yo', 'u1'),
    ]);
    horarios.listar.mockResolvedValue([franja('h1', 'p1', 1), franja('h2', 'p2', 5)]);
    const { el } = await crear();
    expect(el.textContent).toContain('Viernes');
    expect(el.textContent).not.toContain('Lunes');
    expect(el.querySelector('form')).toBeNull();
    expect(el.textContent).not.toContain('Quitar');
  });
});
