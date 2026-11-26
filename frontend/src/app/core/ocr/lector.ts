import type { PalabraLeida } from './token';

/**
 * Lector de texto en fotos (Tesseract.js), en el navegador: la foto no sale del
 * dispositivo para leerla. El motor y los idiomas se sirven desde nuestro propio
 * servidor (`/ocr/v7/`, ver angular.json); nunca desde un CDN (AGENTS.md, regla 5).
 * Si se actualiza tesseract.js, cambiar la versión de la carpeta: los archivos se
 * sirven con caché de un año.
 */
const BASE = '/ocr/v7';

export interface Lector {
  /** Texto de una foto de una orden en papel (prueba la orientación y la mejora). */
  leerOrden(foto: Blob, aviso?: (mensaje: string) => void): Promise<string>;
  /** Texto y palabras (con su tamaño) de una captura de pantalla. */
  leerCaptura(captura: Blob): Promise<{ texto: string; palabras: PalabraLeida[] }>;
  cerrar(): Promise<void>;
}

const absoluta = (ruta: string) => new URL(`${BASE}/${ruta}`, location.origin).href;

export async function abrirLector(idioma: 'spa' | 'eng'): Promise<Lector> {
  // tesseract.js es CommonJS: al importarlo bajo demanda, el módulo llega en `default`.
  const modulo = (await import('tesseract.js')) as typeof import('tesseract.js') & {
    default?: typeof import('tesseract.js');
  };
  const { createWorker, OEM, PSM } = modulo.default ?? modulo;
  const worker = await createWorker(idioma, OEM.LSTM_ONLY, {
    workerPath: absoluta('worker.min.js'),
    corePath: absoluta('core'),
    langPath: absoluta('lang'),
    gzip: true,
    workerBlobURL: false,
    // Sin copia propia en IndexedDB: el navegador ya guarda los archivos en su caché.
    cacheMethod: 'none',
  });

  return {
    async leerOrden(foto, aviso = () => undefined) {
      const img = await createImageBitmap(foto);
      try {
        const giros = img.height > img.width ? [90, -90] : [0, 180];
        // 1) Orientación: lectura rápida de cada giro; queda la de más confianza.
        aviso('Buscando la orientación de la foto…');
        await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK });
        let mejor = { giro: giros[0], confianza: -1 };
        for (const giro of giros) {
          const { data } = await worker.recognize(preparar(img, giro, 1));
          const confianza =
            data.confidence + (/COMPROBANTE|AUTORIZACI|ORDEN|OSEP/i.test(data.text) ? 30 : 0);
          if (confianza > mejor.confianza) mejor = { giro, confianza };
        }
        // 2) Lectura agrandada, normal y con enfoque: cada una acierta campos distintos.
        const escala = Math.min(3, Math.max(1, 3200 / Math.max(img.width, img.height)));
        aviso('Leyendo la orden (1 de 2)…');
        const a = await worker.recognize(preparar(img, mejor.giro, escala));
        aviso('Leyendo la orden (2 de 2)…');
        const b = await worker.recognize(preparar(img, mejor.giro, escala, true));
        return `${a.data.text}\n${b.data.text}`;
      } finally {
        img.close();
      }
    },

    async leerCaptura(captura) {
      await worker.setParameters({ tessedit_pageseg_mode: PSM.AUTO });
      const { data } = await worker.recognize(captura, {}, { text: true, blocks: true });
      const palabras: PalabraLeida[] = [];
      for (const bloque of data.blocks ?? []) {
        for (const parrafo of bloque.paragraphs) {
          for (const linea of parrafo.lines) {
            for (const w of linea.words) {
              palabras.push({ texto: w.text, alto: w.bbox.y1 - w.bbox.y0 });
            }
          }
        }
      }
      return { texto: data.text, palabras };
    },

    async cerrar() {
      await worker.terminate();
    },
  };
}

/** Gira, agranda, pasa a gris y estira el contraste (las fotos de papel salen grisáceas). */
function preparar(
  img: ImageBitmap,
  giro: number,
  escala: number,
  enfocar = false,
): HTMLCanvasElement {
  const rota = Math.abs(giro) === 90;
  const w = Math.round((rota ? img.height : img.width) * escala);
  const h = Math.round((rota ? img.width : img.height) * escala);
  const lienzo = document.createElement('canvas');
  lienzo.width = w;
  lienzo.height = h;
  const ctx = lienzo.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = 'high';
  ctx.translate(w / 2, h / 2);
  ctx.rotate((giro * Math.PI) / 180);
  const dw = img.width * escala;
  const dh = img.height * escala;
  ctx.drawImage(img, -dw / 2, -dh / 2, dw, dh);
  const px = ctx.getImageData(0, 0, w, h);
  const d = px.data;
  let min = 255;
  let max = 0;
  for (let i = 0; i < d.length; i += 4) {
    const g = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    d[i] = g;
    if (g < min) min = g;
    if (g > max) max = g;
  }
  const k = 255 / Math.max(1, max - min);
  for (let i = 0; i < d.length; i += 4) {
    const g = (d[i] - min) * k;
    d[i] = d[i + 1] = d[i + 2] = g;
  }
  if (enfocar) {
    // Filtro de enfoque 3×3: ayuda con las fotos movidas.
    const src = new Uint8ClampedArray(w * h);
    for (let i = 0; i < src.length; i++) src[i] = d[i * 4];
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        const g = 5 * src[i] - src[i - 1] - src[i + 1] - src[i - w] - src[i + w];
        d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = g < 0 ? 0 : g > 255 ? 255 : g;
      }
    }
  }
  ctx.putImageData(px, 0, 0);
  return lienzo;
}
