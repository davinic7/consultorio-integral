import { NO_ERRORS_SCHEMA, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NotasApi } from '../../core/api/api';
import type { MotorDictado } from '../../core/api/modelos';
import { DictadoService } from '../../core/dictado/dictado.service';
import {
  RECONOCIMIENTO_DE_VOZ,
  type ReconocimientoVoz,
  type ResultadoVoz,
} from '../../core/dictado/voz-navegador';
import { DictadoPanel } from './dictado-panel';
import { PanelEvolucion } from './panel-evolucion';

/** Reconocimiento falso: el test dispara las frases que "oye". */
class ReconocimientoFalso implements ReconocimientoVoz {
  lang = '';
  continuous = false;
  interimResults = false;
  onresult: ((e: ResultadoVoz) => void) | null = null;
  onerror: ((e: { error: string }) => void) | null = null;
  onend: (() => void) | null = null;
  start = vi.fn();
  stop = vi.fn();
  abort = vi.fn();

  oir(texto: string, isFinal = true): void {
    this.onresult?.({ resultIndex: 0, results: [{ isFinal, 0: { transcript: texto } }] });
  }
}

/** Servicio de dictado falso: solo lo que el panel mira antes de grabar. */
function dictadoFalso(motor: MotorDictado) {
  return {
    puedeDictar: signal(true),
    disponible: signal<boolean | null>(motor === 'servidor'),
    motor: signal<MotorDictado | null>(motor),
    resultado: signal(null),
    paciente: signal(null),
    ocupado: signal(false),
    fase: signal('inactivo'),
    pausaPorBloqueo: signal(false),
    cargarEstado: vi.fn(async () => undefined),
    preparar: vi.fn(async () => undefined),
    cerrar: vi.fn(),
    pausar: vi.fn(),
    reanudar: vi.fn(),
    descartarGrabacion: vi.fn(),
  };
}

describe('Panel de evolución con el dictado del navegador', () => {
  const api = { guardarBorrador: vi.fn(), crear: vi.fn(), descartarBorrador: vi.fn() };
  let reconocimientos: ReconocimientoFalso[];

  async function crear(motor: MotorDictado, soportado = true) {
    reconocimientos = [];
    const dictado = dictadoFalso(motor);
    api.guardarBorrador.mockImplementation(
      async (_id: string, d: { texto: string; compartida: boolean; turnoId: string | null }) => ({
        borrador: { ...d, origen: 'dictada', actualizadoEn: '2026-12-11T14:52:00Z' },
      }),
    );
    await TestBed.configureTestingModule({
      imports: [PanelEvolucion],
      providers: [
        { provide: NotasApi, useValue: api },
        { provide: DictadoService, useValue: dictado },
        {
          provide: RECONOCIMIENTO_DE_VOZ,
          useValue: soportado
            ? () => {
                const r = new ReconocimientoFalso();
                reconocimientos.push(r);
                return r;
              }
            : null,
        },
      ],
    })
      // El panel de grabación tiene sus propias pruebas: acá alcanza con ver que se abre.
      .overrideComponent(PanelEvolucion, {
        remove: { imports: [DictadoPanel] },
        add: { schemas: [NO_ERRORS_SCHEMA] },
      })
      .compileComponents();
    const fixture = TestBed.createComponent(PanelEvolucion);
    fixture.componentRef.setInput('pacienteId', 'pac-1');
    fixture.componentRef.setInput('nombrePaciente', 'Lucía');
    fixture.componentRef.setInput('zona', 'America/Argentina/Catamarca');
    fixture.componentRef.setInput('hoy', '2026-12-11');
    fixture.detectChanges();
    await fixture.whenStable();
    return { fixture, dictado, el: fixture.nativeElement as HTMLElement };
  }

  const botonDictar = (el: HTMLElement) =>
    Array.from(el.querySelectorAll('button')).find((b) => b.textContent?.includes('Dictar')) as
      HTMLButtonElement | undefined;

  it('dicta sobre el texto: lo que se reconoce se suma al final, sin grabar audio', async () => {
    const { fixture, dictado, el } = await crear('navegador');
    expect(el.textContent).toContain('el navegador manda la voz a Google o Apple');
    botonDictar(el)!.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(dictado.preparar).not.toHaveBeenCalled();
    expect(reconocimientos).toHaveLength(1);
    expect(reconocimientos[0].lang).toBe('es-AR');
    expect(el.querySelector('.pan__voz')?.textContent).toContain('Escuchando');

    reconocimientos[0].oir('vino cansada');
    reconocimientos[0].oir('trabajamos la erre');
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect((el.querySelector('#texto-evolucion') as HTMLTextAreaElement).value).toContain(
      'Plan\nVino cansada trabajamos la erre',
    );

    (
      Array.from(el.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Dejar de dictar'),
      ) as HTMLButtonElement
    ).click();
    fixture.detectChanges();
    expect(reconocimientos[0].stop).toHaveBeenCalled();
    expect(el.querySelector('.pan__voz')).toBeNull();
  });

  it('con «esquema», cada palabra clave manda lo dictado a su parte de la guía', async () => {
    const { fixture, el } = await crear('navegador');
    botonDictar(el)!.click();
    await fixture.whenStable();
    fixture.detectChanges();
    const r = reconocimientos[0];
    r.oir('esquema');
    fixture.detectChanges();
    expect(el.querySelector('.pan__voz')?.textContent).toContain('decí en qué parte va');
    r.oir('plan de acción repetir la prueba');
    r.oir('motivo control mensual');
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.querySelector('.pan__voz')?.textContent).toContain('escribiendo en Motivo');
    const texto = (el.querySelector('#texto-evolucion') as HTMLTextAreaElement).value;
    expect(texto.split('\n').filter(Boolean)).toEqual([
      'Motivo',
      'Control mensual',
      'Desarrollo de la sesión',
      'Observaciones',
      'Plan',
      'Repetir la prueba',
    ]);
  });

  it('muestra las palabras del centro que aparecen en el texto', async () => {
    const { fixture, el } = await crear('navegador');
    fixture.componentRef.setInput('palabras', ['riesgo', 'derivación']);
    botonDictar(el)!.click();
    await fixture.whenStable();
    reconocimientos[0].oir('sin riesgo por ahora');
    fixture.detectChanges();
    expect(el.querySelector('.pan__destacadas')?.textContent).toContain('riesgo');
    expect(el.querySelector('.pan__destacadas')?.textContent).not.toContain('derivación');
  });

  it('si el navegador no reconoce voz, no ofrece dictar', async () => {
    const { el } = await crear('navegador', false);
    expect(botonDictar(el)).toBeUndefined();
  });

  it('con el motor del servidor sigue grabando como antes', async () => {
    const { fixture, dictado, el } = await crear('servidor');
    botonDictar(el)!.click();
    await fixture.whenStable();
    expect(dictado.preparar).toHaveBeenCalled();
    expect(reconocimientos).toHaveLength(0);
  });
});
