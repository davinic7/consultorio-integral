import { TestBed } from '@angular/core/testing';
import type { SesionCarga } from '../../core/api/modelos';
import { AyudanteOsep, listasParaAyudante, paraAyudante } from './ayudante-osep';

function sesion(extra: Partial<SesionCarga> = {}): SesionCarga {
  return {
    prestacionId: '0b6f6a7e-1c2d-4e5f-8a9b-0c1d2e3f4a5b',
    fechaReal: '2026-12-03',
    fecha: '2026-12-04',
    paciente: {
      id: 'pa1',
      nombre: 'Ana',
      apellido: 'Prueba',
      dni: '30111222',
      nroAfiliado: '1234567/01',
      edad: 9,
    },
    profesional: { id: 'pr1', nombre: 'Laura', apellido: 'Ejemplo', disciplina: 'Psicología' },
    orden: {
      id: 'o1',
      numero: '55-00012',
      partes: ['55-00012'],
      fechaEmision: '2026-12-01',
      sesiones: 8,
      posicion: 1,
      foto: null,
    },
    token: '987654',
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

describe('Ayudante de carga OSEP', () => {
  afterEach(() => {
    delete document.documentElement.dataset['ayudanteOsep'];
    vi.useRealTimers();
  });

  it('arma solo lo que se escribe en OSEP, con la fecha a declarar', () => {
    expect(paraAyudante(sesion(), 'OSEP')).toEqual({
      id: '0b6f6a7e-1c2d-4e5f-8a9b-0c1d2e3f4a5b',
      apellido: 'Prueba',
      nombre: 'Ana',
      afiliado: '1234567/01',
      dni: '30111222',
      fecha: '04/12/2026',
      token: '987654',
      autorizacion: '55-00012',
      profesional: 'Laura Ejemplo',
      obraSocial: 'OSEP',
    });
    const sinDatos = paraAyudante(
      sesion({
        orden: null,
        token: null,
        paciente: { ...sesion().paciente, dni: null, nroAfiliado: null },
      }),
      'OSEP',
    );
    expect(sinDatos).toMatchObject({ afiliado: '', dni: '', token: '', autorizacion: '' });
  });

  it('deja afuera las cargadas, las rechazadas y las que tienen algo que bloquea', () => {
    const lista = sesion({ prestacionId: 'a' });
    const conAviso = sesion({ prestacionId: 'b', avisos: [{ nivel: 'aviso', texto: 'Ojo' }] });
    const bloqueada = sesion({
      prestacionId: 'c',
      avisos: [{ nivel: 'bloquea', texto: 'Sin orden' }],
    });
    const cargada = sesion({ prestacionId: 'd', estadoCarga: 'cargada' });
    const rechazada = sesion({ prestacionId: 'e', estadoCarga: 'rechazada' });
    expect(
      listasParaAyudante([lista, conAviso, bloqueada, cargada, rechazada]).map(
        (s) => s.prestacionId,
      ),
    ).toEqual(['a', 'b']);
  });

  it('sabe si la extensión está instalada por la marca que deja en la página', () => {
    expect(TestBed.inject(AyudanteOsep).instalado()).toBe(false);
    TestBed.resetTestingModule();
    document.documentElement.dataset['ayudanteOsep'] = '0.1.0';
    expect(TestBed.inject(AyudanteOsep).instalado()).toBe(true);
  });

  it('pasa las sesiones por mensaje dentro de la página y devuelve cuántas recibió', async () => {
    const recibidos: unknown[] = [];
    const extension = (e: MessageEvent) => {
      const d = e.data as { origen?: string; sesiones?: unknown[] };
      if (d?.origen !== 'centro-integral') return;
      recibidos.push(d);
      // Como lo hace el navegador: el mensaje llega de la misma ventana y el mismo origen.
      window.dispatchEvent(
        new MessageEvent('message', {
          data: {
            origen: 'ayudante-osep',
            tipo: 'recibido',
            ok: true,
            cantidad: d.sesiones?.length,
          },
          origin: location.origin,
          source: window,
        }),
      );
    };
    window.addEventListener('message', extension);
    try {
      const n = await TestBed.inject(AyudanteOsep).pasar([paraAyudante(sesion(), 'OSEP')]);
      expect(n).toBe(1);
      expect(recibidos).toEqual([
        expect.objectContaining({ origen: 'centro-integral', tipo: 'cola-osep', version: 1 }),
      ]);
    } finally {
      window.removeEventListener('message', extension);
    }
  });

  it('no le cree a un mensaje de otro origen', async () => {
    vi.useFakeTimers();
    const promesa = TestBed.inject(AyudanteOsep).pasar([paraAyudante(sesion(), 'OSEP')]);
    window.dispatchEvent(
      new MessageEvent('message', {
        data: { origen: 'ayudante-osep', tipo: 'recibido', ok: true, cantidad: 5 },
        origin: 'https://otro.ejemplo',
        source: window,
      }),
    );
    await vi.advanceTimersByTimeAsync(3100);
    expect(await promesa).toBe(0);
  });

  it('si el ayudante no contesta, devuelve 0', async () => {
    vi.useFakeTimers();
    const promesa = TestBed.inject(AyudanteOsep).pasar([paraAyudante(sesion(), 'OSEP')]);
    await vi.advanceTimersByTimeAsync(3100);
    expect(await promesa).toBe(0);
  });

  it('sin sesiones no manda nada', async () => {
    expect(await TestBed.inject(AyudanteOsep).pasar([])).toBe(0);
  });
});
