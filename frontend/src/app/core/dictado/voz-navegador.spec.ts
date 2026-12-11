import { TestBed } from '@angular/core/testing';
import {
  IDIOMA_VOZ,
  mensajeErrorVoz,
  RECONOCIMIENTO_DE_VOZ,
  type ReconocimientoVoz,
  type ResultadoVoz,
  sumarFrase,
  VozNavegadorService,
} from './voz-navegador';

/** Reconocimiento falso: cada test dispara los eventos que quiere. */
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

  oir(frases: [string, boolean][], desde = 0): void {
    this.onresult?.({
      resultIndex: desde,
      results: frases.map(([t, isFinal]) => ({ isFinal, 0: { transcript: t } })),
    });
  }
}

function servicio(soportado = true) {
  const creados: ReconocimientoFalso[] = [];
  TestBed.configureTestingModule({
    providers: [
      {
        provide: RECONOCIMIENTO_DE_VOZ,
        useValue: soportado
          ? () => {
              const r = new ReconocimientoFalso();
              creados.push(r);
              return r;
            }
          : null,
      },
    ],
  });
  return { voz: TestBed.inject(VozNavegadorService), creados };
}

describe('dictado con el reconocimiento de voz del navegador', () => {
  it('sin reconocimiento en el navegador no se ofrece', () => {
    const { voz } = servicio(false);
    expect(voz.soportado).toBe(false);
    voz.empezar(() => undefined);
    expect(voz.fase()).toBe('inactivo');
  });

  it('escucha en castellano de Argentina y manda solo las frases definitivas', () => {
    const { voz, creados } = servicio();
    const frases: string[] = [];
    voz.empezar((f) => frases.push(f));
    const rec = creados[0];
    expect(rec.lang).toBe(IDIOMA_VOZ);
    expect(rec.lang).toBe('es-AR');
    expect(rec.continuous).toBe(true);
    expect(rec.start).toHaveBeenCalled();
    expect(voz.fase()).toBe('escuchando');

    rec.oir([['trabajamos la articula', false]]);
    expect(voz.parcial()).toBe('trabajamos la articula');
    expect(frases).toEqual([]);

    rec.oir([[' trabajamos la articulación ', true]]);
    expect(frases).toEqual(['trabajamos la articulación']);
    expect(voz.parcial()).toBe('');
  });

  it('si el navegador corta por silencio, vuelve a escuchar; al detener, no', () => {
    const { voz, creados } = servicio();
    voz.empezar(() => undefined);
    const rec = creados[0];
    rec.onerror?.({ error: 'no-speech' });
    rec.onend?.();
    expect(rec.start).toHaveBeenCalledTimes(2);
    expect(voz.error()).toBeNull();
    expect(voz.fase()).toBe('escuchando');

    voz.detener();
    expect(rec.stop).toHaveBeenCalled();
    expect(voz.fase()).toBe('inactivo');
  });

  it('sin permiso del micrófono avisa y deja de escuchar', () => {
    const { voz, creados } = servicio();
    voz.empezar(() => undefined);
    const rec = creados[0];
    rec.onerror?.({ error: 'not-allowed' });
    rec.onend?.();
    expect(rec.start).toHaveBeenCalledTimes(1);
    expect(voz.error()).toContain('permiso');
    expect(voz.fase()).toBe('inactivo');
  });

  it('traduce los errores del navegador', () => {
    expect(mensajeErrorVoz('aborted')).toBeNull();
    expect(mensajeErrorVoz('network')).toContain('internet');
    expect(mensajeErrorVoz('audio-capture')).toContain('micrófono');
  });

  it('suma cada frase al final, como si se siguiera escribiendo', () => {
    expect(sumarFrase('', 'vino contenta')).toBe('Vino contenta');
    expect(sumarFrase('Vino contenta', 'trabajamos la r')).toBe('Vino contenta trabajamos la r');
    expect(sumarFrase('Vino contenta.', 'trabajamos')).toBe('Vino contenta. Trabajamos');
    expect(sumarFrase('Observaciones\n', 'vino contenta')).toBe('Observaciones\nVino contenta');
    expect(sumarFrase('Hola ', 'chau')).toBe('Hola chau');
    expect(sumarFrase('Hola', '  ')).toBe('Hola');
  });
});
