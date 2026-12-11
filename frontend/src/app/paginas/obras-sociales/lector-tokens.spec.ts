import type { WritableSignal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ObrasSocialesApi, PacientesApi } from '../../core/api/api';
import type { PacienteIdentificado, SesionCarga, TokenGuardado } from '../../core/api/modelos';
import { LectorTokens, type CapturaToken } from './lector-tokens';

// Datos inventados: ninguno es de un paciente real.
const JUAN: PacienteIdentificado = {
  id: 'pa1',
  nombre: 'Juan',
  apellido: 'Pérez',
  dni: '20111222',
  nroAfiliado: '11-222333-00',
  fechaNacimiento: '2015-03-04',
  financiadorId: 'f1',
  activo: true,
};

const ANA: PacienteIdentificado = {
  id: 'pa2',
  nombre: 'Ana Laura',
  apellido: 'Gomez Paz',
  dni: '30111222',
  nroAfiliado: null,
  fechaNacimiento: null,
  financiadorId: 'f1',
  activo: true,
};

function sesion(extra: Partial<SesionCarga> = {}): SesionCarga {
  return {
    prestacionId: 's1',
    fechaReal: '2026-11-05',
    fecha: '2026-11-05',
    paciente: {
      id: JUAN.id,
      nombre: JUAN.nombre,
      apellido: JUAN.apellido,
      dni: JUAN.dni,
      nroAfiliado: JUAN.nroAfiliado,
      edad: 11,
    },
    profesional: { id: 'pr1', nombre: 'Laura', apellido: 'Ríos', disciplina: 'Psicología' },
    orden: null,
    token: null,
    tokenCapturadoEn: null,
    captura: null,
    sinToken: false,
    estadoCarga: 'pendiente',
    cargadaEn: null,
    motivoRechazo: null,
    avisos: [],
    ...extra,
  } as SesionCarga;
}

function guardado(extra: Partial<TokenGuardado> = {}): TokenGuardado {
  return {
    id: 'tg1',
    token: '7C1E2A',
    capturadoEn: '2026-11-03T23:50:00.000Z',
    creadoEn: '2026-11-04T12:00:00.000Z',
    captura: null,
    paciente: JUAN,
    ...extra,
  };
}

const LEIDA = {
  token: '9BF208',
  afiliado: '',
  dni: '',
  nombre: '',
  nacimiento: '',
  hora: '',
  quedan: null,
};

function captura(extra: Partial<CapturaToken> = {}): CapturaToken {
  return {
    clave: 'ct-prueba',
    guardadoId: null,
    foto: new Blob(['x'], { type: 'image/jpeg' }),
    url: null,
    leyendo: false,
    aviso: '',
    lectura: LEIDA,
    momento: {
      fecha: '2026-11-25',
      hora: '20:50',
      instante: '2026-11-25T23:50:00.000Z',
      fuente: 'nombre',
    },
    pacienteId: '',
    prestacionId: '',
    guardada: null,
    error: null,
    ...extra,
  };
}

describe('Capturas de token', () => {
  const api = {
    tokensGuardados: vi.fn(),
    identificar: vi.fn(),
    guardarToken: vi.fn(),
    subirCapturaGuardada: vi.fn(),
    usarToken: vi.fn(),
    borrarTokenGuardado: vi.fn(),
    marcar: vi.fn(),
    subirCaptura: vi.fn(),
    foto: vi.fn(),
  };
  const pacientes = { crear: vi.fn(), actualizar: vi.fn() };

  beforeEach(() => {
    TestBed.resetTestingModule();
    [...Object.values(api), ...Object.values(pacientes)].forEach((f) => f.mockReset());
    api.tokensGuardados.mockResolvedValue([]);
    api.guardarToken.mockResolvedValue({ id: 'tg9' });
    api.subirCapturaGuardada.mockResolvedValue({});
    api.usarToken.mockResolvedValue({});
    api.borrarTokenGuardado.mockResolvedValue(undefined);
    api.marcar.mockResolvedValue({});
    api.subirCaptura.mockResolvedValue({});
    pacientes.actualizar.mockResolvedValue({});
  });

  async function crear(sesiones: SesionCarga[]) {
    await TestBed.configureTestingModule({
      imports: [LectorTokens],
      providers: [
        { provide: ObrasSocialesApi, useValue: api },
        { provide: PacientesApi, useValue: pacientes },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(LectorTokens);
    fixture.componentRef.setInput('financiadorId', 'f1');
    fixture.componentRef.setInput('sesiones', sesiones);
    await esperar(fixture);
    const comp = fixture.componentInstance as unknown as {
      capturas: WritableSignal<CapturaToken[]>;
      conocidos: WritableSignal<ReadonlyMap<string, PacienteIdentificado>>;
    };
    return { fixture, comp, el: fixture.nativeElement as HTMLElement };
  }

  async function esperar(fixture: { whenStable(): Promise<unknown>; detectChanges(): void }) {
    for (let i = 0; i < 4; i++) {
      fixture.detectChanges();
      await fixture.whenStable();
      await new Promise((r) => setTimeout(r));
    }
    fixture.detectChanges();
  }

  const boton = (el: HTMLElement, texto: string) =>
    [...el.querySelectorAll('button')].find((b) => b.textContent?.trim().startsWith(texto));

  it('un token guardado va a la sesión registrada del paciente cuando la tiene', async () => {
    api.tokensGuardados.mockResolvedValue([guardado()]);
    const { fixture, el } = await crear([sesion()]);
    expect(api.tokensGuardados).toHaveBeenCalledWith('f1');
    expect(el.textContent).toContain('Guardado antes, esperando una sesión');
    expect(el.textContent).toContain('Captura del');
    expect(el.textContent).toContain('Lista');

    boton(el, 'Guardar 1 token')!.click();
    await esperar(fixture);
    expect(api.usarToken).toHaveBeenCalledWith('tg1', 's1');
    expect(api.marcar).not.toHaveBeenCalled();
    expect(el.textContent).toContain('Guardado en la sesión · Pérez, Juan');
  });

  it('sin sesión libre el token guardado espera, y se puede borrar', async () => {
    api.tokensGuardados.mockResolvedValue([guardado()]);
    const { fixture, el } = await crear([sesion({ token: 'AB12' })]);
    expect(el.textContent).toContain('Sin sesión todavía');
    expect(boton(el, 'Guardar 0 tokens')!.disabled).toBe(true);

    boton(el, 'Borrar este token')!.click();
    await esperar(fixture);
    expect(api.borrarTokenGuardado).toHaveBeenCalledWith('tg1');
    expect(el.textContent).not.toContain('Sin sesión todavía');
  });

  it('el token más viejo va a la sesión más vieja', async () => {
    const { fixture, comp, el } = await crear([
      sesion(),
      sesion({ prestacionId: 's2', fecha: '2026-11-12', fechaReal: '2026-11-12' }),
    ]);
    const nueva = captura({
      clave: 'b',
      lectura: { ...LEIDA, token: 'BBBB22', afiliado: JUAN.nroAfiliado!, nombre: 'PEREZ, JUAN' },
    });
    const vieja = captura({
      clave: 'a',
      lectura: { ...LEIDA, token: 'AAAA11', afiliado: JUAN.nroAfiliado!, nombre: 'PEREZ, JUAN' },
      momento: { ...nueva.momento!, fecha: '2026-11-04', instante: '2026-11-04T23:50:00.000Z' },
    });
    comp.capturas.set([nueva, vieja]);
    await esperar(fixture);

    boton(el, 'Guardar 2 tokens')!.click();
    await esperar(fixture);
    expect(api.marcar).toHaveBeenCalledWith('s1', {
      token: 'AAAA11',
      tokenCapturadoEn: '2026-11-04T23:50:00.000Z',
    });
    expect(api.marcar).toHaveBeenCalledWith('s2', {
      token: 'BBBB22',
      tokenCapturadoEn: '2026-11-25T23:50:00.000Z',
    });
    expect(api.subirCaptura).toHaveBeenCalledTimes(2);
  });

  it('si el paciente no tiene sesión, guarda el token con él y completa su ficha', async () => {
    const { fixture, comp, el } = await crear([]);
    comp.conocidos.set(new Map([[ANA.id, ANA]]));
    comp.capturas.set([
      captura({
        lectura: {
          ...LEIDA,
          dni: ANA.dni!,
          afiliado: '12-345678-00',
          nombre: 'GOMEZ PAZ, ANA LAURA',
          nacimiento: '1988-06-05',
        },
      }),
    ]);
    await esperar(fixture);
    expect(el.textContent).toContain('Se guarda con el paciente');
    expect(el.textContent).toContain(
      'Al guardar se completa su ficha: n.º de afiliado, fecha de nacimiento.',
    );

    boton(el, 'Guardar 1 token')!.click();
    await esperar(fixture);
    expect(pacientes.actualizar).toHaveBeenCalledWith(ANA.id, {
      nroAfiliado: '12-345678-00',
      fechaNacimiento: '1988-06-05',
    });
    expect(api.guardarToken).toHaveBeenCalledWith('f1', {
      pacienteId: ANA.id,
      token: '9BF208',
      capturadoEn: '2026-11-25T23:50:00.000Z',
    });
    expect(api.subirCapturaGuardada).toHaveBeenCalledWith('tg9', expect.any(Blob));
    expect(el.textContent).toContain('Guardado con Gomez Paz, Ana Laura, para su próxima sesión');
  });

  it('si el nombre leído no es el de la ficha, pide confirmar al paciente', async () => {
    const { fixture, comp, el } = await crear([sesion()]);
    comp.capturas.set([
      captura({ lectura: { ...LEIDA, afiliado: JUAN.nroAfiliado!, nombre: 'SOSA, MARTA' } }),
    ]);
    await esperar(fixture);
    expect(el.textContent).toContain('¿Es este paciente? Confirmalo');
    expect(boton(el, 'Guardar 0 tokens')!.disabled).toBe(true);

    boton(el, 'Sí, es Pérez, Juan')!.click();
    await esperar(fixture);
    expect(el.textContent).toContain('Lista');
    expect(boton(el, 'Guardar 1 token')!.disabled).toBe(false);
  });

  it('da de alta al paciente nuevo con los datos de la credencial', async () => {
    pacientes.crear.mockResolvedValue({
      id: 'pa9',
      nombre: 'Ana Laura',
      apellido: 'Gomez Paz',
      dni: '30111222',
      nroAfiliado: '12-345678-00',
      fechaNacimiento: '1988-06-05',
      financiador: { id: 'f1' },
      activo: true,
    });
    const { fixture, comp, el } = await crear([]);
    comp.capturas.set([
      captura({
        lectura: {
          ...LEIDA,
          dni: '30111222',
          afiliado: '12-345678-00',
          nombre: 'GOMEZ PAZ, ANA LAURA',
          nacimiento: '1988-06-05',
        },
      }),
    ]);
    await esperar(fixture);
    expect(el.textContent).toContain('Elegí o da de alta al paciente');

    boton(el, 'Dar de alta a Gomez Paz, Ana Laura')!.click();
    await esperar(fixture);
    expect(pacientes.crear).toHaveBeenCalledWith({
      apellido: 'Gomez Paz',
      nombre: 'Ana Laura',
      dni: '30111222',
      fechaNacimiento: '1988-06-05',
      financiadorId: 'f1',
      nroAfiliado: '12-345678-00',
    });
    expect(el.textContent).toContain('Se guarda con el paciente');
  });
});
