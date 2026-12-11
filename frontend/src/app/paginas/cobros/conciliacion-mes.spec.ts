import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { CobrosApi, FinanciadoresApi, ProfesionalesApi } from '../../core/api/api';
import type { ConciliacionMes, FilaConciliacion } from '../../core/api/modelos';
import { AuthService } from '../../core/auth/auth.service';
import { ConciliacionMesComponente } from './conciliacion-mes';

const ZONA = 'America/Argentina/Catamarca';
const cero = { sesiones: 0, monto: 0 };
const uno = { id: 'p1', nombre: 'Laura', apellido: 'Ríos', disciplina: 'Psicología' };
const osep = { id: 'f1', nombre: 'OSEP', tipo: 'obra_social' as const };

function fila(extra: Partial<FilaConciliacion> = {}): FilaConciliacion {
  return {
    profesional: uno,
    financiador: osep,
    asistidas: { sesiones: 3, monto: 24000 },
    sinRegistrar: 0,
    facturadas: { sesiones: 2, monto: 16000, otroPeriodo: 1 },
    cobradas: { sesiones: 1, monto: 8000 },
    sinFacturar: { sesiones: 1, monto: 8000 },
    sinCobrar: { sesiones: 1, monto: 8000 },
    faltazos: { ...cero, cobrado: 0 },
    ...extra,
  };
}

function datos(extra: Partial<ConciliacionMes> = {}): ConciliacionMes {
  const { profesional: _p, financiador: _f, ...totales } = fila();
  return {
    mes: '2026-10',
    filas: [fila()],
    totales,
    cobradoEnElMes: { pagos: 1, monto: 10000, deOtrosMeses: 2000 },
    sinFacturar: [
      {
        prestacionId: 'pre1',
        turnoId: 't1',
        fecha: '2026-10-06',
        hora: '10:00',
        paciente: { id: 'pa1', nombre: 'Tomás', apellido: 'Gil' },
        profesional: uno,
        financiador: osep,
        monto: 8000,
        sinRegistrar: false,
        periodoFacturacion: null,
      },
      {
        prestacionId: null,
        turnoId: 't2',
        fecha: '2026-10-20',
        hora: '11:00',
        paciente: { id: 'pa2', nombre: 'Ana', apellido: 'Paz' },
        profesional: uno,
        financiador: osep,
        monto: 0,
        sinRegistrar: true,
        periodoFacturacion: null,
      },
    ],
    otroPeriodo: [
      {
        prestacionId: 'pre3',
        turnoId: 't3',
        fecha: '2026-10-12',
        hora: '10:00',
        paciente: { id: 'pa1', nombre: 'Tomás', apellido: 'Gil' },
        profesional: uno,
        financiador: osep,
        monto: 8000,
        sinRegistrar: false,
        periodoFacturacion: '2026-11',
      },
    ],
    ...extra,
  };
}

describe('Conciliación del mes', () => {
  const cobros = { conciliacionMes: vi.fn(), facturar: vi.fn() };
  let rol = 'recepcion';

  beforeEach(() => {
    TestBed.resetTestingModule();
    cobros.conciliacionMes.mockReset();
    cobros.facturar.mockReset();
    rol = 'recepcion';
  });

  async function crear() {
    await TestBed.configureTestingModule({
      imports: [ConciliacionMesComponente],
      providers: [
        provideRouter([]),
        { provide: CobrosApi, useValue: cobros },
        { provide: ProfesionalesApi, useValue: { listar: vi.fn().mockResolvedValue([uno]) } },
        { provide: FinanciadoresApi, useValue: { listar: vi.fn().mockResolvedValue([osep]) } },
        {
          provide: AuthService,
          useValue: { sesion: () => ({ rol, centro: { zonaHoraria: ZONA, modulos: [] } }) },
        },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(ConciliacionMesComponente);
    fixture.componentRef.setInput('mes', '2026-10');
    fixture.detectChanges();
    await esperar(fixture);
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  async function esperar(fixture: { whenStable(): Promise<unknown>; detectChanges(): void }) {
    for (let i = 0; i < 3; i++) {
      await fixture.whenStable();
      await new Promise((r) => setTimeout(r));
      fixture.detectChanges();
    }
  }

  it('muestra la tabla con las diferencias resaltadas', async () => {
    cobros.conciliacionMes.mockResolvedValue(datos());
    const { el } = await crear();
    expect(cobros.conciliacionMes).toHaveBeenCalledWith('2026-10', {
      profesionalId: undefined,
      financiadorId: undefined,
    });
    const renglon = el.querySelector('.conc__tabla tbody tr')!;
    expect(renglon.textContent).toContain('Ríos, Laura');
    expect(renglon.textContent).toContain('1 en otro período');
    expect(renglon.querySelector('.conc__dif--aviso')).not.toBeNull();
    expect(renglon.querySelector('.conc__dif--error')).not.toBeNull();
    expect(el.textContent).toContain('de sesiones de otros meses');
    expect(el.textContent).toContain('Facturadas en otro período (1)');
  });

  it('sin diferencias no resalta nada', async () => {
    const limpia = fila({ sinFacturar: cero, sinCobrar: cero });
    cobros.conciliacionMes.mockResolvedValue(
      datos({ filas: [limpia], sinFacturar: [], otroPeriodo: [] }),
    );
    const { el } = await crear();
    expect(el.querySelector('.conc__tabla tbody .conc__dif--aviso')).toBeNull();
    expect(el.querySelector('.conc__tabla tbody .conc__dif--error')).toBeNull();
  });

  it('filtra por cobertura', async () => {
    cobros.conciliacionMes.mockResolvedValue(datos());
    const { fixture, el } = await crear();
    const selects = el.querySelectorAll('.conc__filtros select');
    expect(selects).toHaveLength(2);
    const cobertura = selects[1] as HTMLSelectElement;
    cobertura.value = 'particular';
    cobertura.dispatchEvent(new Event('change'));
    await esperar(fixture);
    expect(cobros.conciliacionMes).toHaveBeenLastCalledWith('2026-10', {
      profesionalId: undefined,
      financiadorId: 'particular',
    });
  });

  it('marca facturadas las elegidas en el período que se indica', async () => {
    cobros.conciliacionMes.mockResolvedValue(datos());
    cobros.facturar.mockResolvedValue({ actualizadas: 1 });
    const { fixture, el } = await crear();
    // La sin registrar no se puede elegir.
    expect(el.querySelectorAll('.conc__detalle tbody input[type="checkbox"]')).toHaveLength(1);
    (el.querySelector('[aria-label="Elegir la sesión de Gil"]') as HTMLInputElement).click();
    await esperar(fixture);
    const periodo = el.querySelector('input[type="month"]') as HTMLInputElement;
    periodo.value = '2026-11';
    periodo.dispatchEvent(new Event('input'));
    await esperar(fixture);
    (
      [...el.querySelectorAll('button')].find((b) =>
        b.textContent?.includes('Marcar facturadas'),
      ) as HTMLButtonElement
    ).click();
    await esperar(fixture);
    expect(cobros.facturar).toHaveBeenCalledWith(['pre1'], '2026-11');
    expect(el.textContent).toContain('facturadas en Noviembre 2026');
  });

  it('el profesional no ve el filtro ni la columna de profesional, ni marca', async () => {
    rol = 'profesional';
    cobros.conciliacionMes.mockResolvedValue(datos());
    const { el } = await crear();
    expect(el.querySelectorAll('.conc__filtros select')).toHaveLength(1);
    expect(el.querySelector('.conc__tabla thead')?.textContent).not.toContain('Profesional');
    expect(el.querySelector('.conc__detalle input[type="checkbox"]')).toBeNull();
  });
});
