import {
  armarTexto,
  esquemaRespuesta,
  leerRespuesta,
  lotes,
  mismasPalabras,
  oracionesDe,
  ORACIONES_POR_LOTE,
  ordenarConClasificador,
  ordenarPorPalabrasClave,
  type Parte,
  partirEnOraciones,
  pedidoParaLote,
} from './ordenar';

describe('ordenar en partes', () => {
  it('parte en oraciones sin cambiar letras', () => {
    expect(oracionesDe('Vino con la mamá. Jugamos con bloques!  ¿Se cansó? Sí… bastante')).toEqual([
      'Vino con la mamá.',
      'Jugamos con bloques!',
      '¿Se cansó?',
      'Sí…',
      'bastante',
    ]);
  });

  it('lo que ya está debajo de un título conserva su parte', () => {
    const os = partirEnOraciones('Suelto uno.\nPlan:\nSeguir con lectura. Llamar a la escuela.');
    expect(os).toEqual([
      { texto: 'Suelto uno.', seccion: null },
      { texto: 'Seguir con lectura.', seccion: 'Plan' },
      { texto: 'Llamar a la escuela.', seccion: 'Plan' },
    ]);
  });

  it('arma el texto en el orden de la guía y deja arriba lo suelto', () => {
    const texto = armarTexto([
      { texto: 'Próxima: lectura.', seccion: 'Plan' },
      { texto: 'Sin parte.', seccion: null },
      { texto: 'Le cuesta leer.', seccion: 'Motivo' },
      { texto: 'Estuvo tranquilo.', seccion: 'Observaciones' },
      { texto: 'Hicimos memoria.', seccion: 'Desarrollo de la sesión' },
      { texto: 'Y sílabas.', seccion: 'Desarrollo de la sesión' },
    ]);
    expect(texto).toBe(
      'Sin parte.\n\nMotivo\nLe cuesta leer.\n\nDesarrollo de la sesión\nHicimos memoria. Y sílabas.\n\nObservaciones\nEstuvo tranquilo.\n\nPlan\nPróxima: lectura.\n',
    );
  });

  it('numera las oraciones para la IA', () => {
    expect(pedidoParaLote(['A.', 'B.'])).toBe('1. A.\n2. B.');
  });

  it('pide exactamente una parte por oración', () => {
    const e = esquemaRespuesta(3) as {
      properties: { partes: { minItems: number; maxItems: number } };
    };
    expect(e.properties.partes.minItems).toBe(3);
    expect(e.properties.partes.maxItems).toBe(3);
  });

  it('lee la respuesta solo si tiene una parte válida por oración', () => {
    expect(leerRespuesta('{"partes":["motivo","Plan "]}', 2)).toEqual(['motivo', 'plan']);
    expect(leerRespuesta('{"partes":["motivo"]}', 2)).toBeNull();
    expect(leerRespuesta('{"partes":["motivo","otra"]}', 2)).toBeNull();
    expect(leerRespuesta('no es json', 1)).toBeNull();
  });

  it('agrupa en lotes', () => {
    expect(lotes([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
  });

  it('ordena con la IA solo lo suelto y sin perder ni sumar palabras', async () => {
    const texto =
      'La mamá cuenta que no quiere ir a la escuela. Jugamos a la memoria. Estuvo inquieto.\n\nPlan\nVer a la familia.';
    const pedidas: string[][] = [];
    const resultado = await ordenarConClasificador(texto, async (os) => {
      pedidas.push(os);
      return ['motivo', 'desarrollo', 'observaciones'];
    });
    expect(pedidas).toEqual([
      [
        'La mamá cuenta que no quiere ir a la escuela.',
        'Jugamos a la memoria.',
        'Estuvo inquieto.',
      ],
    ]);
    expect(resultado).toBe(
      'Motivo\nLa mamá cuenta que no quiere ir a la escuela.\n\nDesarrollo de la sesión\nJugamos a la memoria.\n\nObservaciones\nEstuvo inquieto.\n\nPlan\nVer a la familia.\n',
    );
    expect(mismasPalabras(texto, resultado!)).toBe(true);
  });

  it('manda los textos largos por partes', async () => {
    const oraciones = Array.from({ length: ORACIONES_POR_LOTE + 3 }, (_, i) => `Oración ${i}.`);
    const tamanos: number[] = [];
    await ordenarConClasificador(oraciones.join(' '), async (os) => {
      tamanos.push(os.length);
      return os.map((): Parte => 'desarrollo');
    });
    expect(tamanos).toEqual([ORACIONES_POR_LOTE, 3]);
  });

  it('si la IA contesta mal, no ordena (se usa palabras clave)', async () => {
    expect(await ordenarConClasificador('Una. Dos.', async () => ['motivo'])).toBeNull();
    expect(await ordenarConClasificador('Una. Dos.', async () => null)).toBeNull();
  });

  it('si ya estaba todo ordenado, no pregunta', async () => {
    let preguntas = 0;
    const r = await ordenarConClasificador('Motivo\nAlgo.\n\nPlan\n', async () => {
      preguntas++;
      return [];
    });
    expect(preguntas).toBe(0);
    expect(r).toBe('Motivo\nAlgo.\n\nPlan\n');
  });

  it('detecta si se perdió o se sumó una palabra', () => {
    expect(mismasPalabras('Hola, qué tal.', 'Motivo\nqué tal. Hola,')).toBe(true);
    expect(mismasPalabras('Hola qué tal', 'Hola qué')).toBe(false);
    expect(mismasPalabras('Hola', 'Hola inventado')).toBe(false);
  });

  it('plan B: palabras clave, como el dictado con esquema', () => {
    expect(ordenarPorPalabrasClave('motivo le cuesta leer plan seguir con lectura')).toBe(
      'Motivo\nLe cuesta leer\n\nPlan\nSeguir con lectura\n',
    );
  });
});
