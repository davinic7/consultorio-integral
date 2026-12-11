import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import {
  CobrosApi,
  FinanciadoresApi,
  JornadaApi,
  NotasApi,
  PacientesApi,
  ProfesionalesApi,
  TurnosApi,
} from '../../core/api/api';
import type { Jornada, RenglonJornada } from '../../core/api/modelos';
import { AuthService } from '../../core/auth/auth.service';
import { hoyEn, sumarDias } from '../../core/fechas';
import { Asistencia } from './asistencia';

const ZONA = 'America/Argentina/Catamarca';
const HOY = hoyEn(ZONA);
const OSEP = { id: 'f1', nombre: 'OSEP', tipo: 'obra_social' as const };

function renglon(extra: Partial<RenglonJornada> = {}): RenglonJornada {
  return {
    id: 't1',
    fecha: HOY,
    hora: '10:00',
    horaFin: '10:45',
    inicio: `${HOY}T13:00:00.000Z`,
    estado: 'presente',
    paciente: { id: 'pa1', nombre: 'Tomás', apellido: 'Gil' },
    profesional: { id: 'pr1', nombre: 'Laura', apellido: 'Ríos', disciplina: 'Psicología' },
    sala: null,
    cobertura: {
      origen: 'sesion',
      financiador: OSEP,
      faltante: false,
      prestacionId: 'pre1',
      editable: true,
      motivo: null,
    },
    nota: { tiene: false, puedeEscribir: false },
    ...extra,
  };
}

const jornada = (turnos: RenglonJornada[], extra: Partial<Jornada> = {}): Jornada => ({
  fecha: HOY,
  atiendeParticulares: true,
  turnos,
  pendientes: { sinAsistencia: [], sinNota: [], total: 0 },
  ...extra,
});

describe('Asistencia (Mi jornada)', () => {
  const jornadaApi = { dia: vi.fn() };
  const notas = { deTurno: vi.fn(), crear: vi.fn(), editar: vi.fn() };
  const cobros = { actualizar: vi.fn() };
  const pacientes = { actualizar: vi.fn() };
  const financiadores = { listar: vi.fn() };
  let rol = 'recepcion';

  beforeEach(() => {
    TestBed.resetTestingModule();
    [jornadaApi.dia, ...Object.values(notas), cobros.actualizar, pacientes.actualizar].forEach(
      (f) => f.mockReset(),
    );
    financiadores.listar.mockResolvedValue([OSEP, { id: 'f2', nombre: 'Prepaga', tipo: 'prepaga' }]);
    rol = 'recepcion';
  });

  async function crear() {
    await TestBed.configureTestingModule({
      imports: [Asistencia],
      providers: [
        provideRouter([]),
        { provide: JornadaApi, useValue: jornadaApi },
        { provide: NotasApi, useValue: notas },
        { provide: CobrosApi, useValue: cobros },
        { provide: PacientesApi, useValue: pacientes },
        { provide: FinanciadoresApi, useValue: financiadores },
        { provide: ProfesionalesApi, useValue: { listar: vi.fn().mockResolvedValue([]) } },
        { provide: TurnosApi, useValue: { marcarAsistencia: vi.fn() } },
        {
          provide: AuthService,
          useValue: { sesion: () => ({ rol, centro: { zonaHoraria: ZONA, modulos: [] } }) },
        },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(Asistencia);
    fixture.detectChanges();
    await esperar(fixture);
    const componente = fixture.componentInstance as unknown as {
      confirmar: (t: string) => boolean;
    };
    return { fixture, el: fixture.nativeElement as HTMLElement, componente };
  }

  async function esperar(fixture: { whenStable(): Promise<unknown>; detectChanges(): void }) {
    for (let i = 0; i < 3; i++) {
      await fixture.whenStable();
      await new Promise((r) => setTimeout(r));
      fixture.detectChanges();
    }
  }

  it('recepción ve la cobertura corregible y solo si tiene nota', async () => {
    jornadaApi.dia.mockResolvedValue(jornada([renglon({ nota: { tiene: true, puedeEscribir: false } })]));
    const { el } = await crear();
    expect(el.textContent).toContain('Registro de asistencia');
    const select = el.querySelector('select[aria-label="Cobertura de Tomás Gil"]') as HTMLSelectElement;
    expect(select.value).toBe('f1');
    expect(el.querySelector('[data-nota="true"]')?.textContent).toContain('Con nota');
    expect(el.querySelector('textarea')).toBeNull();
  });

  it('corregir la cobertura de una sesión registrada la cambia en la sesión', async () => {
    jornadaApi.dia.mockResolvedValue(jornada([renglon()]));
    cobros.actualizar.mockResolvedValue({});
    const { fixture, el } = await crear();
    const select = el.querySelector('select') as HTMLSelectElement;
    select.value = 'f2';
    select.dispatchEvent(new Event('change'));
    await esperar(fixture);
    expect(cobros.actualizar).toHaveBeenCalledWith('pre1', { financiadorId: 'f2' });
    expect(pacientes.actualizar).not.toHaveBeenCalled();
  });

  it('sin sesión registrada, pregunta y cambia la cobertura del paciente', async () => {
    jornadaApi.dia.mockResolvedValue(
      jornada([
        renglon({
          estado: 'pendiente',
          cobertura: { ...renglon().cobertura, origen: 'paciente', prestacionId: null },
        }),
      ]),
    );
    pacientes.actualizar.mockResolvedValue({});
    const { fixture, el, componente } = await crear();
    const confirmar = vi.fn().mockReturnValue(true);
    componente.confirmar = confirmar;
    const select = el.querySelector('select') as HTMLSelectElement;
    select.value = '';
    select.dispatchEvent(new Event('change'));
    await esperar(fixture);
    expect(confirmar).toHaveBeenCalled();
    expect(pacientes.actualizar).toHaveBeenCalledWith('pa1', { financiadorId: null });
  });

  it('si el centro no atiende particulares y no se puede corregir, muestra el dato faltante', async () => {
    rol = 'profesional';
    jornadaApi.dia.mockResolvedValue(
      jornada(
        [
          renglon({
            cobertura: {
              ...renglon().cobertura,
              financiador: null,
              faltante: true,
              editable: false,
              motivo: 'La corrigen administración o recepción',
            },
          }),
        ],
        { atiendeParticulares: false },
      ),
    );
    const { el } = await crear();
    expect(el.textContent).toContain('Mi jornada');
    expect(el.querySelector('select')).toBeNull();
    expect(el.textContent).toContain('Falta la cobertura');
  });

  it('el profesional abre su nota, la edita y la guarda', async () => {
    rol = 'profesional';
    jornadaApi.dia.mockResolvedValue(jornada([renglon({ nota: { tiene: true, puedeEscribir: true } })]));
    notas.deTurno.mockResolvedValue({
      pacienteId: 'pa1',
      nota: { id: 'n1', texto: 'Texto previo', compartida: false },
    });
    notas.editar.mockResolvedValue({});
    const { fixture, el } = await crear();
    (Array.from(el.querySelectorAll('button')).find((b) => b.textContent?.includes('Ver nota'))!).click();
    await esperar(fixture);
    expect(notas.deTurno).toHaveBeenCalledWith('t1');
    const area = el.querySelector('textarea') as HTMLTextAreaElement;
    expect(area.value).toBe('Texto previo');
    area.value = 'Texto nuevo';
    area.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    (Array.from(el.querySelectorAll('button')).find((b) => b.textContent?.includes('Guardar nota'))!).click();
    await esperar(fixture);
    expect(notas.editar).toHaveBeenCalledWith('n1', { texto: 'Texto nuevo', compartida: false });
  });

  it('una nota nueva se crea vinculada a la sesión', async () => {
    rol = 'profesional';
    jornadaApi.dia.mockResolvedValue(jornada([renglon({ nota: { tiene: false, puedeEscribir: true } })]));
    notas.crear.mockResolvedValue({});
    const { fixture, el } = await crear();
    (Array.from(el.querySelectorAll('button')).find((b) => b.textContent?.includes('Escribir nota'))!).click();
    await esperar(fixture);
    expect(notas.deTurno).not.toHaveBeenCalled();
    const area = el.querySelector('textarea') as HTMLTextAreaElement;
    area.value = 'Primera evolución';
    area.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    (Array.from(el.querySelectorAll('button')).find((b) => b.textContent?.includes('Guardar nota'))!).click();
    await esperar(fixture);
    expect(notas.crear).toHaveBeenCalledWith('pa1', {
      texto: 'Primera evolución',
      compartida: false,
      turnoId: 't1',
    });
  });

  it('avisa las sesiones sin cargar y lleva al día', async () => {
    const ayer = sumarDias(HOY, -1);
    const pendiente = {
      turnoId: 'v1',
      fecha: ayer,
      hora: '09:00',
      paciente: { id: 'pa2', nombre: 'Ana', apellido: 'Paz' },
      profesional: { id: 'pr1', apellido: 'Ríos' },
    };
    jornadaApi.dia.mockResolvedValue(
      jornada([], { pendientes: { sinAsistencia: [pendiente], sinNota: [], total: 1 } }),
    );
    const { fixture, el } = await crear();
    const aviso = Array.from(el.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Hay 1 sesión sin cargar'),
    )!;
    aviso.click();
    fixture.detectChanges();
    expect(el.textContent).toContain('09:00 Paz');
    expect(el.textContent).toContain('sin asistencia');
    const dia = el.querySelector('.asistencia__pendientes-lista button') as HTMLButtonElement;
    dia.click();
    await esperar(fixture);
    expect(jornadaApi.dia).toHaveBeenLastCalledWith(ayer);
  });
});
