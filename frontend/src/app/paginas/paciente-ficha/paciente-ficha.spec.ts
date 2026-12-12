import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import {
  AsistenciaApi,
  CobrosApi,
  FinanciadoresApi,
  OrdenesApi,
  PacientesApi,
  ProfesionalesApi,
  SalasApi,
} from '../../core/api/api';
import type { PacienteFicha as DatosFicha } from '../../core/api/modelos';
import { AuthService } from '../../core/auth/auth.service';
import { PacienteFicha } from './paciente-ficha';

const ficha = (extra: Partial<DatosFicha> = {}): DatosFicha => ({
  id: 'p1',
  nombre: 'Juana',
  apellido: 'Gómez',
  dni: null,
  fechaNacimiento: null,
  telefono: null,
  email: null,
  responsableNombre: null,
  responsableTelefono: null,
  financiador: null,
  nroAfiliado: null,
  lugar: null,
  tieneCud: true,
  cudVencimiento: '2026-12-01',
  cudEmision: '2024-12-01',
  estadoCud: 'por_vencer',
  activo: true,
  profesionales: [],
  avisosCud: [
    { caso: 'por_vencer', nivel: 'aviso', texto: 'El CUD vence el 01/12/2026 (en 14 días).' },
    { caso: 'sin_cobertura', nivel: 'aviso', texto: 'Tiene CUD pero no tiene obra social.' },
  ],
  puedeVerDetalleCud: false,
  ...extra,
});

/** La ficha carga en ngOnInit (asíncrono): unas vueltas hasta que se dibuja. */
async function esperar(fixture: { whenStable(): Promise<unknown>; detectChanges(): void }) {
  for (let i = 0; i < 3; i++) {
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r));
    fixture.detectChanges();
  }
}

describe('PacienteFicha: CUD', () => {
  const pacientes = {
    obtener: vi.fn(),
    actualizar: vi.fn(),
    asignarProfesionales: vi.fn(),
    guardarDetalleCud: vi.fn(),
  };
  let rol = 'recepcion';

  async function crear(datos: DatosFicha) {
    pacientes.obtener.mockResolvedValue(datos);
    await TestBed.configureTestingModule({
      imports: [PacienteFicha],
      providers: [
        provideRouter([]),
        { provide: PacientesApi, useValue: pacientes },
        { provide: ProfesionalesApi, useValue: { listar: vi.fn().mockResolvedValue([]) } },
        { provide: FinanciadoresApi, useValue: { listar: vi.fn().mockResolvedValue([]) } },
        { provide: AsistenciaApi, useValue: { historial: vi.fn().mockResolvedValue(null) } },
        { provide: CobrosApi, useValue: { prestaciones: vi.fn().mockResolvedValue([]) } },
        { provide: OrdenesApi, useValue: { listar: vi.fn().mockResolvedValue([]) } },
        { provide: SalasApi, useValue: { listar: vi.fn().mockResolvedValue([]) } },
        {
          provide: AuthService,
          useValue: { sesion: () => ({ rol, modulos: [], centro: { zonaHoraria: 'UTC' } }) },
        },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(PacienteFicha);
    fixture.componentRef.setInput('id', 'p1');
    fixture.detectChanges();
    await esperar(fixture);
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  beforeEach(() => {
    TestBed.resetTestingModule();
    Object.values(pacientes).forEach((f) => f.mockReset());
    rol = 'recepcion';
  });

  it('muestra los avisos del CUD que manda el servidor', async () => {
    const { el } = await crear(ficha());
    const avisos = Array.from(el.querySelectorAll('[data-caso]')).map((a) =>
      a.getAttribute('data-caso'),
    );
    expect(avisos).toEqual(['por_vencer', 'sin_cobertura']);
    expect(el.textContent).toContain('emitido el 01/12/2024, vence el 01/12/2026');
  });

  it('recepción no ve el detalle ni el campo para cargarlo', async () => {
    const { el } = await crear(ficha());
    expect(el.querySelector('textarea[aria-label="Detalle del CUD"]')).toBeNull();
    expect(el.textContent).toContain('lo ven solo administración y los profesionales');
  });

  it('el profesional asignado ve el detalle y lo guarda', async () => {
    rol = 'profesional';
    pacientes.guardarDetalleCud.mockResolvedValue({ cudDetalle: 'Texto nuevo' });
    const { fixture, el } = await crear(
      ficha({ puedeVerDetalleCud: true, cudDetalle: 'Texto de la junta' }),
    );
    const area = el.querySelector('textarea[aria-label="Detalle del CUD"]') as HTMLTextAreaElement;
    expect(area.value).toBe('Texto de la junta');
    area.value = 'Texto nuevo';
    area.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    const boton = Array.from(el.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Guardar detalle'),
    )!;
    boton.click();
    await esperar(fixture);
    expect(pacientes.guardarDetalleCud).toHaveBeenCalledWith('p1', 'Texto nuevo');
    expect(el.textContent).toContain('Detalle guardado.');
  });
});
