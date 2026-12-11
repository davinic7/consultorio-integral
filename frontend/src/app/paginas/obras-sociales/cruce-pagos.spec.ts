import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { ObrasSocialesApi } from '../../core/api/api';
import type { CruceObraSocial, FilaCruce } from '../../core/api/modelos';
import { AuthService } from '../../core/auth/auth.service';
import { CrucePagos, datosDePago, pagoNuevo, textoEspera, textoQuienPaga } from './cruce-pagos';

const FINANCIADOR = {
  id: 'f1',
  nombre: 'OSEP',
  pagaPor: 'Colegio de Psicólogos',
  descuentoPago: 10,
  diasEsperaPago: 60,
};

function fila(extra: Partial<FilaCruce> = {}): FilaCruce {
  return {
    atendidas: 3,
    presentadas: 2,
    rechazadas: 1,
    sinPresentar: 0,
    sinValor: 0,
    esperado: 20000,
    netoEsperado: 18000,
    pagadoBruto: 0,
    descuentos: 0,
    pagadoNeto: 0,
    diferencia: null,
    cobradoSesiones: 0,
    estado: 'esperando',
    ...extra,
  };
}

const PAZ = { id: 'p1', nombre: 'Pablo', apellido: 'Paz' };
const ARIAS = { id: 'p2', nombre: 'Ana', apellido: 'Arias' };

function cruce(extra: Partial<CruceObraSocial> = {}): CruceObraSocial {
  return {
    financiador: FINANCIADOR,
    desde: '2026-01',
    hasta: '2026-12',
    hoy: '2026-12-11',
    periodos: [
      {
        mes: '2026-10',
        esperadoPara: '2026-12-30',
        total: fila({ atendidas: 4, presentadas: 3, esperado: 30000, netoEsperado: 27000 }),
        profesionales: [
          {
            profesional: ARIAS,
            ...fila({ atendidas: 1, presentadas: 1, rechazadas: 0, esperado: 10000 }),
          },
          {
            profesional: PAZ,
            ...fila({
              pagadoBruto: 20000,
              descuentos: 2000,
              pagadoNeto: 18000,
              diferencia: 0,
              estado: 'pagado',
            }),
          },
        ],
        pagos: [
          {
            id: 'g1',
            profesional: PAZ,
            fecha: '2026-12-10',
            montoBruto: 20000,
            descuentos: 2000,
            neto: 18000,
            sesiones: 2,
            referencia: 'Liq. 10/2026',
            observaciones: null,
            sesionesCobradas: 2,
          },
        ],
      },
    ],
    ...extra,
  };
}

describe('reglas del cruce de pagos', () => {
  it('dice quién paga, cuánto descuenta y cuánto tarda', () => {
    expect(textoQuienPaga(FINANCIADOR)).toBe(
      'Paga Colegio de Psicólogos, descuenta el 10%, suele pagar 60 días después de terminado el mes.',
    );
    expect(
      textoQuienPaga({ ...FINANCIADOR, pagaPor: null, descuentoPago: null, diasEsperaPago: null }),
    ).toBe('Paga OSEP.');
    expect(textoQuienPaga({ ...FINANCIADOR, descuentoPago: 7.5 })).toContain('el 7,5%');
  });

  it('dice para cuándo se espera el pago', () => {
    expect(textoEspera('esperando', '2026-12-30')).toBe('Se espera para el 30/12/2026');
    expect(textoEspera('atrasado', '2026-12-30')).toBe('Se esperaba para el 30/12/2026');
    expect(textoEspera('pagado', '2026-12-30')).toBe('');
    expect(textoEspera('esperando', null)).toBe('');
  });

  it('arma el pago o explica qué falta', () => {
    const f = pagoNuevo(cruce().periodos[0]!, '2026-12-11');
    expect(f).toMatchObject({ mes: '2026-10', fecha: '2026-12-11', darPorCobradas: true });
    expect(datosDePago(f)).toContain('cuánto pagaron');
    expect(datosDePago({ ...f, montoBruto: 100, descuentos: 200 })).toContain('descuentos');
    expect(datosDePago({ ...f, montoBruto: 100, fecha: '' })).toContain('fecha');
    expect(
      datosDePago({ ...f, montoBruto: 20000, profesionalId: 'p1', referencia: '  Liq. 10  ' }),
    ).toEqual({
      mes: '2026-10',
      profesionalId: 'p1',
      fecha: '2026-12-11',
      montoBruto: 20000,
      descuentos: 0,
      sesiones: null,
      referencia: 'Liq. 10',
      observaciones: null,
      darPorCobradas: true,
    });
  });
});

@Component({
  imports: [CrucePagos],
  template: '<app-cruce-pagos [financiadorId]="id()" />',
})
class Anfitrion {
  readonly id = signal('f1');
}

describe('Cruce de pagos', () => {
  const api = { cruce: vi.fn(), registrarPago: vi.fn(), borrarPago: vi.fn() };

  beforeEach(() => {
    TestBed.resetTestingModule();
    Object.values(api).forEach((f) => f.mockReset());
    api.cruce.mockResolvedValue(cruce());
    api.registrarPago.mockResolvedValue({ id: 'g2', sesionesCobradas: 1 });
    api.borrarPago.mockResolvedValue(undefined);
  });

  async function crear() {
    await TestBed.configureTestingModule({
      imports: [Anfitrion],
      providers: [
        provideRouter([]),
        { provide: ObrasSocialesApi, useValue: api },
        { provide: AuthService, useValue: { sesion: () => ({ rol: 'recepcion' }) } },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(Anfitrion);
    fixture.detectChanges();
    await esperar(fixture);
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  async function esperar(fixture: { whenStable(): Promise<unknown>; detectChanges(): void }) {
    for (let i = 0; i < 4; i++) {
      await fixture.whenStable();
      await new Promise((r) => setTimeout(r));
      fixture.detectChanges();
    }
  }

  const boton = (el: HTMLElement, texto: string) =>
    [...el.querySelectorAll('button')].find((b) => b.textContent?.trim().startsWith(texto))!;

  it('muestra por mes y profesional lo esperado, lo pagado y el estado', async () => {
    const { el } = await crear();
    expect(api.cruce).toHaveBeenCalledWith('f1');
    const texto = el.textContent!;
    expect(texto).toContain('Paga Colegio de Psicólogos, descuenta el 10%');
    expect(texto).toContain('Sesiones de Octubre 2026');
    expect(texto).toContain('Esperando el pago');
    expect(texto).toContain('Se espera para el 30/12/2026');
    expect(texto).toContain('Neto esperado');
    const filas = [...el.querySelectorAll('tbody tr')].map((tr) => tr.textContent!);
    expect(filas[0]).toContain('Arias, Ana');
    expect(filas[1]).toContain('Paz, Pablo');
    expect(filas[1]).toContain('Pagado');
    expect(filas[1]).toContain('Neto');
    expect(el.querySelector('tfoot')!.textContent).toContain('Total del mes');
    expect(texto).toContain('Liq. 10/2026');
    expect(texto).toContain('2 sesiones cobradas');
  });

  it('avisa las sesiones presentadas sin valor y cuando falta cargar quién paga', async () => {
    const base = cruce();
    api.cruce.mockResolvedValue({
      ...base,
      financiador: { ...FINANCIADOR, pagaPor: null, descuentoPago: null, diasEsperaPago: null },
      periodos: [{ ...base.periodos[0]!, total: fila({ sinValor: 2 }) }],
    });
    const { el } = await crear();
    expect(el.textContent).toContain('2 sesiones presentadas no tienen valor cargado');
    expect(el.textContent).toContain('cargá quién paga y cuántos días suele tardar');
    expect(el.textContent).not.toContain('Neto esperado');
  });

  it('registra un pago del mes y vuelve a armar el cruce', async () => {
    const { fixture, el } = await crear();
    boton(el, 'Registrar pago').click();
    await esperar(fixture);
    const monto = el.querySelector<HTMLInputElement>('input[name="montoBruto"]')!;
    monto.value = '10000';
    monto.dispatchEvent(new Event('input'));
    const quien = el.querySelector<HTMLSelectElement>('select[name="profesionalId"]')!;
    quien.value = 'p2';
    quien.dispatchEvent(new Event('change'));
    await esperar(fixture);
    expect(el.textContent).toContain('de ese profesional');
    boton(el, 'Guardar pago').click();
    await esperar(fixture);
    expect(api.registrarPago).toHaveBeenCalledWith('f1', {
      mes: '2026-10',
      profesionalId: 'p2',
      fecha: '2026-12-11',
      montoBruto: 10000,
      descuentos: 0,
      sesiones: null,
      referencia: null,
      observaciones: null,
      darPorCobradas: true,
    });
    expect(api.cruce).toHaveBeenCalledTimes(2);
    expect(el.textContent).toContain('Quedó cobrada 1 sesión');
    expect(el.querySelector('form')).toBeNull();
  });

  it('no manda el pago sin monto y muestra el error de la API', async () => {
    const { fixture, el } = await crear();
    boton(el, 'Registrar pago').click();
    await esperar(fixture);
    boton(el, 'Guardar pago').click();
    await esperar(fixture);
    expect(api.registrarPago).not.toHaveBeenCalled();
    expect(el.textContent).toContain('Poné cuánto pagaron');
  });

  it('borra un pago después de confirmar', async () => {
    const { fixture, el } = await crear();
    boton(el, 'Borrar').click();
    await esperar(fixture);
    expect(el.textContent).toContain('¿Borrar este pago?');
    boton(el, 'Sí, borrar').click();
    await esperar(fixture);
    expect(api.borrarPago).toHaveBeenCalledWith('g1');
    expect(el.textContent).toContain('vuelven a estar por cobrar');
  });

  it('sin sesiones lo dice', async () => {
    api.cruce.mockResolvedValue(cruce({ periodos: [] }));
    const { el } = await crear();
    expect(el.textContent).toContain('No hay sesiones de OSEP entre Enero 2026 y Diciembre 2026');
  });
});
