import { plantillaGuia, secciones } from '../expediente';
import {
  destacadasEn,
  dictarConEsquema,
  type EstadoEsquema,
  resaltar,
  SIN_ESQUEMA,
  sumarEnSeccion,
} from './esquema';

/** Dicta varias frases seguidas, como llegan del reconocimiento de voz. */
function dictar(frases: string[], texto = '', estado: EstadoEsquema = SIN_ESQUEMA) {
  for (const f of frases) ({ texto, estado } = dictarConEsquema(texto, f, estado));
  return { texto, estado };
}

describe('dictado con esquema', () => {
  it('sin decir «esquema», todo se suma al final como antes', () => {
    const { texto, estado } = dictar(['llegó tranquilo', 'el plan es seguir igual']);
    expect(texto).toBe('Llegó tranquilo el plan es seguir igual');
    expect(estado.activo).toBe(false);
  });

  it('con «esquema», cada palabra clave manda lo que sigue a su sección', () => {
    const { texto, estado } = dictar([
      'Esquema. Motivo consulta por dificultades en la lectura',
      'desarrollo de la sesión trabajamos con láminas',
      'Observaciones se cansa rápido',
      'plan de acción sumar ejercicios de fonología',
    ]);
    expect(estado).toEqual({ activo: true, seccion: 'Plan' });
    expect(secciones(texto)).toEqual([
      { titulo: 'Motivo', texto: 'Consulta por dificultades en la lectura' },
      { titulo: 'Desarrollo de la sesión', texto: 'Trabajamos con láminas' },
      { titulo: 'Observaciones', texto: 'Se cansa rápido' },
      { titulo: 'Plan', texto: 'Sumar ejercicios de fonología' },
    ]);
  });

  it('lo que no es palabra clave queda en la sección en la que está, aunque sea otra frase', () => {
    const { texto } = dictar(['esquema motivo viene derivado', 'por la escuela']);
    expect(secciones(texto)).toEqual([
      { titulo: 'Motivo', texto: 'Viene derivado por la escuela' },
    ]);
  });

  it('volver a una sección ya dicha suma al final de esa sección', () => {
    const { texto } = dictar([
      'esquema motivo dificultades en lectura',
      'observación se distrae',
      'motivo también en escritura',
    ]);
    expect(secciones(texto)).toEqual([
      { titulo: 'Motivo', texto: 'Dificultades en lectura también en escritura' },
      { titulo: 'Observaciones', texto: 'Se distrae' },
    ]);
  });

  it('con la guía ya puesta, completa sus secciones en el lugar', () => {
    const { texto } = dictar(['esquema plan seguir igual', 'motivo control'], plantillaGuia());
    expect(texto.split('\n').filter(Boolean)).toEqual([
      'Motivo',
      'Control',
      'Desarrollo de la sesión',
      'Observaciones',
      'Plan',
      'Seguir igual',
    ]);
  });

  it('tolera mayúsculas, tildes y signos del reconocimiento', () => {
    const { texto } = dictar(['ESQUEMA, Plan de Acción: repetir la evaluación.']);
    expect(secciones(texto)).toEqual([{ titulo: 'Plan', texto: 'Repetir la evaluación.' }]);
  });

  it('«fin del esquema» vuelve a sumar todo al final', () => {
    const { texto, estado } = dictar(['esquema motivo control', 'fin del esquema y algo más']);
    expect(estado).toEqual(SIN_ESQUEMA);
    expect(texto).toBe('Motivo\nControl\nY algo más');
  });

  it('al nombrar una sección aparece su título aunque todavía no se haya dicho nada', () => {
    const { texto } = dictar(['esquema observaciones']);
    expect(texto).toBe('Observaciones\n');
  });

  it('sumarEnSeccion agrega el título si falta', () => {
    expect(sumarEnSeccion('Texto suelto', 'Plan', 'seguir')).toBe('Texto suelto\n\nPlan\nSeguir\n');
  });
});

describe('palabras destacadas', () => {
  const lista = ['riesgo', 'derivación', 'mucha angustia'];

  it('resalta palabras y frases enteras sin importar tildes ni mayúsculas', () => {
    expect(resaltar('Sin RIESGO. Derivacion pedida; mucha angustia.', lista)).toEqual([
      { texto: 'Sin ', destacada: false },
      { texto: 'RIESGO', destacada: true },
      { texto: '. ', destacada: false },
      { texto: 'Derivacion', destacada: true },
      { texto: ' pedida; ', destacada: false },
      { texto: 'mucha angustia', destacada: true },
      { texto: '.', destacada: false },
    ]);
  });

  it('no resalta dentro de otra palabra', () => {
    expect(resaltar('riesgoso', lista)).toEqual([{ texto: 'riesgoso', destacada: false }]);
  });

  it('sin lista, el texto queda igual', () => {
    expect(resaltar('riesgo', [])).toEqual([{ texto: 'riesgo', destacada: false }]);
  });

  it('dice qué palabras de la lista aparecen', () => {
    expect(destacadasEn('riesgo bajo, sin riesgo de derivación', lista)).toEqual([
      'riesgo',
      'derivación',
    ]);
  });
});
