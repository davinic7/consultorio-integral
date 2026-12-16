import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { ObrasSocialesApi, OrdenesApi, PacientesApi } from '../../core/api/api';
import type {
  CargaObraSocial,
  ObraSocialTablero,
  PedidoMes,
  SesionCarga,
} from '../../core/api/modelos';
import { AuthService } from '../../core/auth/auth.service';
import { hoyEn } from '../../core/fechas';
import { signal } from '@angular/core';
import { AyudanteOsep } from './ayudante-osep';
import { agruparCarga, fechaParaCargar, ObrasSociales, textoPlazo } from './obras-sociales';

const ZONA = 'America/Argentina/Catamarca';
const HOY = hoyEn(ZONA);
const MES = HOY.slice(0, 7);

const REGLAS = {
  tipo: 'obra_social' as const,
  activo: true,
  codigoPrestacion: null,
  requiereOrden: true,
  requiereToken: true,
  maxSesionesSemana: 3,
  diasValidezOrden: null,
  sesionesSemanaIdeal: 2,
  maxSesionesMes: null,
  sesionesPorOrden: 8,
  edadSinToken: 70,
  diasGraciaCarga: 3,
  corteAutorizacion: 4,
  cargaAsistida: true,
  instruccionesCarga: 'Autorizaciones → Profesionales',
};

const OSEP: ObraSocialTablero = {
  id: 'f1',
  nombre: 'OSEP',
  ...REGLAS,
  sesiones: { pendientes: 2, cargadas: 0, rechazadas: 0 },
  plazo: { limite: `${MES}-28`, estado: 'cierra_pronto', diasRestantes: 4 },
};
const PREPAGA: ObraSocialTablero = {
  ...OSEP,
  id: 'f2',
  nombre: 'Prepaga',
  cargaAsistida: false,
  sesiones: { pendientes: 0, cargadas: 0, rechazadas: 0 },
};

const LAURA = { id: 'pr1', nombre: 'Laura', apellido: 'Ríos', disciplina: 'Psicología' };

function sesion(extra: Partial<SesionCarga> = {}): SesionCarga {
  return {
    prestacionId: 's1',
    fechaReal: `${MES}-05`,
    fecha: `${MES}-05`,
    paciente: {
      id: 'pa1',
      nombre: 'Juan',
      apellido: 'Pérez',
      dni: '1',
      nroAfiliado: 'AF-111',
      edad: 11,
    },
    profesional: LAURA,
    orden: {
      id: 'o1',
      numero: '12345678',
      partes: ['1234', '5678'],
      fechaEmision: `${MES}-01`,
      sesiones: 8,
      posicion: 1,
      foto: null,
    },
    token: 'AB12',
    tokenCapturadoEn: null,
    captura: null,
    sinToken: false,
    estadoCarga: 'pendiente',
    cargadaEn: null,
    motivoRechazo: null,
    avisos: [],
    ...extra,
  };
}

function carga(sesiones: SesionCarga[]): CargaObraSocial {
  return {
    mes: MES,
    financiador: { id: 'f1', nombre: 'OSEP', ...REGLAS },
    plazo: OSEP.plazo,
    resumen: { sesiones: sesiones.length, listas: 1, conFaltantes: 1, cargadas: 0, rechazadas: 0 },
    sesiones,
  };
}

describe('reglas de la carga asistida', () => {
  it('escribe la fecha como se carga en el sistema', () => {
    expect(fechaParaCargar('2026-12-05')).toBe('05/12/2026');
    expect(fechaParaCargar(null)).toBe('');
  });

  it('avisa del plazo solo si falta cargar algo', () => {
    const p = { limite: '2027-01-03', estado: 'cierra_pronto' as const, diasRestantes: 6 };
    expect(textoPlazo(p, 0)).toBeNull();
    expect(textoPlazo(p, 3)).toContain('Faltan cargar 3 sesiones');
    expect(textoPlazo({ ...p, estado: 'ultimos_dias', diasRestantes: 0 }, 1)).toContain(
      'Hoy es el último día',
    );
    expect(textoPlazo({ ...p, estado: 'vencido' }, 1)).toContain('terminó el 03/01/2027');
    expect(textoPlazo({ ...p, estado: 'abierto' }, 5)).toBeNull();
  });

  it('agrupa por paciente y profesional', () => {
    const otra = sesion({ prestacionId: 's2', profesional: { ...LAURA, id: 'pr2' } });
    const grupos = agruparCarga([sesion(), sesion({ prestacionId: 's3' }), otra]);
    expect(grupos.map((g) => g.sesiones.length)).toEqual([2, 1]);
  });
});

describe('Obras sociales', () => {
  const api = {
    tablero: vi.fn(),
    carga: vi.fn(),
    marcar: vi.fn(),
    pedidos: vi.fn(),
    resumen: vi.fn(),
    planilla: vi.fn(),
    foto: vi.fn(),
    subirFotoOrden: vi.fn(),
    subirCaptura: vi.fn(),
    cruce: vi.fn(),
    tokensGuardados: vi.fn(),
  };
  const ordenes = { crear: vi.fn(), actualizar: vi.fn() };

  beforeEach(() => {
    TestBed.resetTestingModule();
    [...Object.values(api), ...Object.values(ordenes)].forEach((f) => f.mockReset());
    api.tablero.mockResolvedValue([OSEP, PREPAGA]);
    api.marcar.mockResolvedValue({});
    api.resumen.mockResolvedValue([]);
    api.tokensGuardados.mockResolvedValue([]);
    api.cruce.mockResolvedValue({
      financiador: {
        id: 'f1',
        nombre: 'OSEP',
        pagaPor: null,
        descuentoPago: null,
        diasEsperaPago: null,
      },
      desde: '2026-01',
      hasta: MES,
      hoy: HOY,
      periodos: [],
    });
    ordenes.crear.mockResolvedValue({});
    ordenes.actualizar.mockResolvedValue({});
  });

  async function crear(extra: unknown[] = []) {
    await TestBed.configureTestingModule({
      imports: [ObrasSociales],
      providers: [
        provideRouter([]),
        { provide: ObrasSocialesApi, useValue: api },
        { provide: OrdenesApi, useValue: ordenes },
        { provide: PacientesApi, useValue: {} },
        {
          provide: AuthService,
          useValue: {
            sesion: () => ({ rol: 'recepcion', centro: { zonaHoraria: ZONA, modulos: [] } }),
          },
        },
        ...(extra as never[]),
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(ObrasSociales);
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

  it('abre OSEP con la carga asistida y el aviso de fin de mes', async () => {
    api.carga.mockResolvedValue(
      carga([
        sesion(),
        sesion({
          prestacionId: 's2',
          fecha: `${MES}-07`,
          token: null,
          avisos: [{ nivel: 'bloquea', texto: 'Falta el token' }],
        }),
      ]),
    );
    const { el } = await crear();
    expect(api.carga).toHaveBeenCalledWith('f1', MES);
    expect(el.textContent).toContain('OSEP: Faltan cargar 2 sesiones');
    expect(el.textContent).toContain('Cómo se carga');
    expect(el.textContent).toContain('Pérez, Juan');
    expect(el.textContent).toContain('1234');
    expect(el.textContent).toContain('5678');
    expect(el.textContent).toContain('AF-111');
    expect(el.textContent).toContain('Falta el token');
    expect(el.textContent).not.toContain('Planilla de firmas');
  });

  it('marca una sesión como cargada y guarda el token en mayúsculas', async () => {
    api.carga.mockResolvedValue(carga([sesion({ token: null })]));
    const { fixture, el } = await crear();
    const token = el.querySelector('input[aria-label^="Token de la sesión"]') as HTMLInputElement;
    token.value = ' cd34 ';
    token.dispatchEvent(new Event('change'));
    await esperar(fixture);
    expect(api.marcar).toHaveBeenCalledWith('s1', { token: 'CD34' });

    boton(el, 'Cargada').click();
    await esperar(fixture);
    expect(api.marcar).toHaveBeenCalledWith('s1', { estadoCarga: 'cargada' });
  });

  it('muestra la orden y la captura guardadas, y ofrece subir capturas de token', async () => {
    const crearUrl = vi.fn(() => 'blob:foto');
    const revocar = vi.fn();
    vi.stubGlobal(
      'URL',
      Object.assign(URL, { createObjectURL: crearUrl, revokeObjectURL: revocar }),
    );
    api.foto.mockResolvedValue(new Blob(['x'], { type: 'image/jpeg' }));
    api.carga.mockResolvedValue(
      carga([sesion({ captura: 'c1', orden: { ...sesion().orden!, foto: 'f1' } })]),
    );
    const { fixture, el } = await crear();
    expect(el.textContent).toContain('Capturas de token');
    expect(el.querySelector('input[type="file"][multiple]')).not.toBeNull();

    boton(el, 'Ver captura').click();
    await esperar(fixture);
    expect(api.foto).toHaveBeenCalledWith('c1');
    const visor = el.querySelector('[role="dialog"]')!;
    expect(visor.getAttribute('aria-label')).toBe(
      `Token del ${sesion().fecha.slice(8, 10)}/${MES.slice(5, 7)}`,
    );
    expect(visor.querySelector('img')!.getAttribute('src')).toBe('blob:foto');

    boton(el, 'Cerrar').click();
    await esperar(fixture);
    expect(el.querySelector('[role="dialog"]')).toBeNull();
    expect(revocar).toHaveBeenCalledWith('blob:foto');

    boton(el, 'Ver orden').click();
    await esperar(fixture);
    expect(api.foto).toHaveBeenCalledWith('f1');
    vi.unstubAllGlobals();
  });

  it('muestra la planilla cuando hay pacientes sin token', async () => {
    api.carga.mockResolvedValue(
      carga([
        sesion({ sinToken: true, token: null, paciente: { ...sesion().paciente, edad: 75 } }),
      ]),
    );
    const { el } = await crear();
    expect(el.textContent).toContain('Sin token, firma');
    expect(el.textContent).toContain('Planilla de firmas');
  });

  it('marca pedida la orden de quien no tiene y carga el número cuando llega', async () => {
    api.carga.mockResolvedValue(carga([]));
    const pedidos: PedidoMes[] = [
      {
        paciente: {
          id: 'pa1',
          nombre: 'Juan',
          apellido: 'Pérez',
          dni: null,
          nroAfiliado: 'AF-111',
        },
        profesionales: [{ id: 'pr1', nombre: 'Laura', apellido: 'Ríos' }],
        turnos: 4,
        orden: null,
        estado: 'pedir',
      },
      {
        paciente: { id: 'pa2', nombre: 'Luis', apellido: 'Sosa', dni: null, nroAfiliado: null },
        profesionales: [],
        turnos: 2,
        orden: {
          id: 'o9',
          numero: null,
          fechaEmision: `${MES}-02`,
          sesiones: 8,
          usadas: 0,
          foto: null,
        },
        estado: 'esperando',
      },
    ];
    api.pedidos.mockResolvedValue(pedidos);
    const { fixture, el } = await crear();
    boton(el, 'Pedidos de orden').click();
    await esperar(fixture);
    expect(el.textContent).toContain('Pedir orden');
    expect(el.textContent).toContain('Pedida, sin número');
    expect(el.textContent).toContain('Fotos de órdenes');

    boton(el, 'Marcar pedida').click();
    await esperar(fixture);
    expect(ordenes.crear).toHaveBeenCalledWith({
      pacienteId: 'pa1',
      financiadorId: 'f1',
      numero: null,
      fechaEmision: HOY,
      profesionalId: 'pr1',
    });

    const numero = el.querySelector(
      'input[aria-label="Número de autorización"]',
    ) as HTMLInputElement;
    numero.value = '99887766';
    numero.dispatchEvent(new Event('input'));
    await esperar(fixture);
    boton(el, 'Llegó').click();
    await esperar(fixture);
    expect(ordenes.actualizar).toHaveBeenCalledWith('o9', {
      numero: '99887766',
      fechaEmision: `${MES}-02`,
    });
  });

  it('una obra social sin carga asistida manda a la presentación', async () => {
    api.tablero.mockResolvedValue([PREPAGA]);
    const { el } = await crear();
    expect(el.textContent).toContain('se presenta todo junto a fin de mes');
    expect(api.carga).not.toHaveBeenCalled();
  });

  it('tiene el cruce de pagos en una pestaña y en las que no se cargan sesión por sesión', async () => {
    api.carga.mockResolvedValue(carga([]));
    const { fixture, el } = await crear();
    boton(el, 'Cruce de pagos').click();
    await esperar(fixture);
    expect(api.cruce).toHaveBeenCalledWith('f1');
    expect(el.textContent).toContain('Paga OSEP.');
    expect(api.resumen).not.toHaveBeenCalled();
  });
  it('sin el ayudante instalado no muestra sus botones', async () => {
    api.carga.mockResolvedValue(carga([sesion()]));
    const { el } = await crear();
    expect(el.textContent).not.toContain('al ayudante');
  });

  it('pasa al ayudante solo las sesiones listas y avisa qué hacer', async () => {
    const pasar = vi.fn().mockResolvedValue(1);
    api.carga.mockResolvedValue(
      carga([
        sesion(),
        sesion({ prestacionId: 's2', avisos: [{ nivel: 'bloquea', texto: 'Falta el token' }] }),
      ]),
    );
    const { fixture, el } = await crear([
      { provide: AyudanteOsep, useValue: { instalado: signal(true), pasar } },
    ]);
    boton(el, 'Pasar 1 al ayudante').click();
    await esperar(fixture);
    expect(pasar).toHaveBeenCalledWith([
      expect.objectContaining({ id: 's1', afiliado: 'AF-111', token: 'AB12', obraSocial: 'OSEP' }),
    ]);
    expect(el.textContent).toContain('Pasé 1 sesión al ayudante');

    pasar.mockResolvedValue(0);
    boton(el, 'Pasar al ayudante').click();
    await esperar(fixture);
    expect(el.textContent).toContain('El ayudante no contestó');
  });
});
