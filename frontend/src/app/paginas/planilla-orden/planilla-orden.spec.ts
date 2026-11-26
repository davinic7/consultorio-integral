import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import {
  CobrosApi,
  FinanciadoresApi,
  OrdenesApi,
  PacientesApi,
  ProfesionalesApi,
} from '../../core/api/api';
import { PlanillaOrden } from './planilla-orden';

const PROF = { id: 'pr1', nombre: 'Laura', apellido: 'Ríos', disciplina: 'Psicología' };

const prestacion = (id: string, fecha: string, extra: Record<string, unknown> = {}) => ({
  id,
  fecha,
  hora: '10:00',
  fechaDeclarada: null,
  anulada: null,
  profesional: PROF,
  orden: { id: 'o1', numero: '45871236', fechaEmision: '2026-11-03', vence: null },
  ...extra,
});

describe('PlanillaOrden', () => {
  async function crear() {
    await TestBed.configureTestingModule({
      imports: [PlanillaOrden],
      providers: [
        provideRouter([]),
        {
          provide: PacientesApi,
          useValue: {
            obtener: vi.fn().mockResolvedValue({
              id: 'pa1',
              nombre: 'Tomás',
              apellido: 'Gil',
              dni: '30111222',
              nroAfiliado: '01-123456-00',
            }),
          },
        },
        {
          provide: OrdenesApi,
          useValue: {
            listar: vi.fn().mockResolvedValue([
              {
                id: 'o1',
                numero: '45871236',
                fechaEmision: '2026-11-03',
                vence: '2026-12-03',
                sesiones: 4,
                financiador: { id: 'f1', nombre: 'OSEP' },
              },
            ]),
          },
        },
        {
          provide: CobrosApi,
          useValue: {
            prestaciones: vi
              .fn()
              .mockResolvedValue([
                prestacion('p2', '2026-11-12', { fechaDeclarada: '2026-11-13' }),
                prestacion('p1', '2026-11-05'),
                prestacion('p3', '2026-11-19', { anulada: { en: 'x', motivo: null } }),
                prestacion('p4', '2026-11-20', { orden: null }),
              ]),
          },
        },
        {
          provide: FinanciadoresApi,
          useValue: {
            listar: vi.fn().mockResolvedValue([{ id: 'f1', codigoPrestacion: '33-020200-01' }]),
          },
        },
        {
          provide: ProfesionalesApi,
          useValue: { listar: vi.fn().mockResolvedValue([{ ...PROF, matricula: '1234' }]) },
        },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(PlanillaOrden);
    fixture.componentRef.setInput('id', 'pa1');
    fixture.componentRef.setInput('ordenId', 'o1');
    for (let i = 0; i < 3; i++) {
      fixture.detectChanges();
      await fixture.whenStable();
      await new Promise((r) => setTimeout(r));
    }
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('una fila por sesión de la orden, con la fecha declarada; el resto en blanco', async () => {
    const el = await crear();
    expect(el.textContent).toContain('Planilla de sesiones · OSEP');
    expect(el.textContent).toContain('Ríos, Laura (M.P. 1234)');
    expect(el.textContent).toContain('01-123456-00');
    const filas = Array.from(el.querySelectorAll('tbody tr')).map((tr) =>
      Array.from(tr.querySelectorAll('td')).map((td) => td.textContent?.trim()),
    );
    expect(filas).toEqual([
      ['1', '33-020200-01', '05/11/2026', '10:00', '', ''],
      ['2', '33-020200-01', '13/11/2026', '10:00', '', ''],
      ['3', '', '', '', '', ''],
      ['4', '', '', '', '', ''],
    ]);
  });
});
