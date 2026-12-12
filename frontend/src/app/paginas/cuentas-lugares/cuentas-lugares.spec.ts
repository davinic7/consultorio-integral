import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { LugaresApi } from '../../core/api/api';
import type { CuentaLugar } from '../../core/api/modelos';
import { CuentasLugares } from './cuentas-lugares';

const cuenta = (extra: Partial<CuentaLugar> = {}): CuentaLugar => ({
  lugar: { id: 's1', nombre: 'Renacer', tipo: 'presencial' },
  convenio: {
    id: 'c1',
    vigenteDesde: '2026-12-01',
    porcentaje: 20,
    montoFijo: null,
    montoPorSesion: null,
    sesionesEquivalentes: null,
    frecuencia: 'semanal',
    nota: null,
  },
  periodos: [
    {
      desde: '2026-12-07',
      hasta: '2026-12-13',
      cerrado: false,
      sesiones: 1,
      cobrado: 10000,
      aPasar: 2000,
      componentes: [],
      faltaPrecio: false,
      pago: null,
    },
    {
      desde: '2026-11-30',
      hasta: '2026-12-06',
      cerrado: true,
      sesiones: 2,
      cobrado: 20000,
      aPasar: 4000,
      componentes: [],
      faltaPrecio: false,
      pago: null,
    },
  ],
  ...extra,
});

describe('CuentasLugares', () => {
  const api = {
    cuentas: vi.fn(),
    guardarConvenio: vi.fn(),
    borrarConvenio: vi.fn(),
    marcarPagado: vi.fn(),
    desmarcarPago: vi.fn(),
  };

  async function crear() {
    await TestBed.configureTestingModule({
      imports: [CuentasLugares],
      providers: [provideRouter([]), { provide: LugaresApi, useValue: api }],
    }).compileComponents();
    const fixture = TestBed.createComponent(CuentasLugares);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  beforeEach(() => {
    TestBed.resetTestingModule();
    Object.values(api).forEach((f) => f.mockReset());
  });

  it('muestra el convenio y lo que toca pasarle a cada lugar', async () => {
    api.cuentas.mockResolvedValue([cuenta()]);
    const { el } = await crear();
    expect(el.textContent).toContain('Renacer');
    expect(el.textContent).toContain('20 % de lo cobrado, por semana');
    expect(el.textContent).toContain('En curso');
    expect(el.textContent).toContain('Marcar pagado');
  });

  it('marca pagado un período cerrado con lo que toca pasar', async () => {
    api.cuentas.mockResolvedValue([cuenta()]);
    api.marcarPagado.mockResolvedValue({});
    const { fixture, el } = await crear();
    const boton = Array.from(el.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Marcar pagado',
    )!;
    boton.click();
    await fixture.whenStable();
    expect(api.marcarPagado).toHaveBeenCalledWith('s1', {
      desde: '2026-11-30',
      hasta: '2026-12-06',
      monto: 4000,
    });
    expect(api.cuentas).toHaveBeenCalledTimes(2);
  });

  it('carga un convenio con monto fijo y el valor de dos sesiones', async () => {
    api.cuentas.mockResolvedValue([cuenta({ convenio: null, periodos: [] })]);
    api.guardarConvenio.mockResolvedValue({});
    const { fixture, el } = await crear();
    expect(el.textContent).toContain('Sin convenio');
    Array.from(el.querySelectorAll('button'))
      .find((b) => b.textContent?.trim() === 'Cargar convenio')!
      .click();
    fixture.detectChanges();
    const campo = (nombre: string) =>
      el.querySelector(`[formcontrolname=${nombre}]`) as HTMLInputElement | HTMLSelectElement;
    const escribir = (nombre: string, valor: string) => {
      const c = campo(nombre);
      c.value = valor;
      c.dispatchEvent(new Event(c instanceof HTMLSelectElement ? 'change' : 'input'));
    };
    escribir('montoFijo', '50000');
    escribir('sesionesEquivalentes', '2');
    escribir('frecuencia', 'mensual');
    escribir('vigenteDesde', '2026-12-01');
    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    expect(api.guardarConvenio).toHaveBeenCalledWith('s1', '2026-12-01', {
      porcentaje: null,
      montoFijo: 50000,
      montoPorSesion: null,
      sesionesEquivalentes: 2,
      frecuencia: 'mensual',
      nota: null,
    });
  });

  it('no guarda un convenio sin ninguna forma de pago', async () => {
    api.cuentas.mockResolvedValue([cuenta({ convenio: null, periodos: [] })]);
    const { fixture, el } = await crear();
    Array.from(el.querySelectorAll('button'))
      .find((b) => b.textContent?.trim() === 'Cargar convenio')!
      .click();
    fixture.detectChanges();
    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    fixture.detectChanges();
    expect(api.guardarConvenio).not.toHaveBeenCalled();
    expect(el.textContent).toContain('Cargá al menos una forma de pago.');
  });
});
