import type { Worker } from 'tesseract.js';
import type { PalabraLeida } from './lectura';

/**
 * Lector de texto (OCR) en el navegador, con Tesseract.js (decisiones.md §28). La
 * foto no sale del dispositivo para leerla. El lector y los idiomas los sirve el
 * propio sistema (angular.json los copia a /ocr/7.0.0/), no una CDN: la primera
 * vez el navegador baja unos MB y después los tiene guardados. Se carga recién
 * cuando alguien sube una foto. Si se actualiza tesseract.js, cambiar la versión
 * en las dos partes (la carpeta se sirve con caché de un año).
 */
const CARPETA_OCR = 'ocr/7.0.0/';

function rutaOcr(resto: string): string {
  return new URL(CARPETA_OCR + resto, document.baseURI).href;
}

export class LectorOcr {
  private worker: Promise<Worker> | null = null;

  constructor(private readonly idioma: 'spa' | 'eng') {}

  private iniciar(): Promise<Worker> {
    this.worker ??= import('tesseract.js').then((t) =>
      t.createWorker(this.idioma, t.OEM.LSTM_ONLY, {
        workerPath: rutaOcr('worker.min.js'),
        corePath: rutaOcr('core'),
        langPath: rutaOcr('idiomas'),
      }),
    );
    // Si falla (sin conexión la primera vez), el próximo intento vuelve a probar.
    this.worker.catch(() => (this.worker = null));
    return this.worker;
  }

  async terminar(): Promise<void> {
    const w = this.worker;
    this.worker = null;
    if (w) await (await w).terminate().catch(() => undefined);
  }

  /**
   * Lee la foto de una orden: prueba las orientaciones, agranda y pasa a gris, y
   * junta una lectura normal y otra con enfoque (cada una acierta campos distintos).
   */
  async leerOrden(
    foto: Blob,
    aviso: (texto: string) => void = () => undefined,
  ): Promise<{ texto: string; confianza: number }> {
    aviso('Preparando el lector…');
    const worker = await this.iniciar();
    const img = await createImageBitmap(foto, { imageOrientation: 'from-image' });
    try {
      const giros = img.height > img.width ? [90, -90] : [0, 180];
      aviso('Buscando la orientación de la foto…');
      await worker.setParameters({ tessedit_pageseg_mode: '6' as never });
      let mejor = { giro: giros[0]!, conf: -1 };
      for (const g of giros) {
        const { data } = await worker.recognize(prepararParaLeer(img, g, 1));
        const conf =
          data.confidence + (/COMPROBANTE|AUTORIZACI|OSEP|Delegaci/i.test(data.text) ? 30 : 0);
        if (conf > mejor.conf) mejor = { giro: g, conf };
      }
      // Las fotos que llegan por WhatsApp son chicas: se agrandan hasta ~3200 px.
      const escala = Math.min(3, Math.max(1, 3200 / Math.max(img.width, img.height)));
      aviso('Leyendo la orden (1 de 2)…');
      const a = await worker.recognize(prepararParaLeer(img, mejor.giro, escala));
      aviso('Leyendo la orden (2 de 2)…');
      const b = await worker.recognize(prepararParaLeer(img, mejor.giro, escala, true));
      return {
        texto: `${a.data.text}\n${b.data.text}`,
        confianza: Math.max(a.data.confidence, b.data.confidence),
      };
    } finally {
      img.close();
    }
  }

  /** Lee una captura de pantalla: el texto y cada palabra con su tamaño. */
  async leerCaptura(foto: Blob): Promise<{ texto: string; palabras: PalabraLeida[] }> {
    const worker = await this.iniciar();
    // Texto disperso: con el modo de bloque único (el de fábrica) se pierde la
    // línea grande del token, que es justo la que importa.
    await worker.setParameters({ tessedit_pageseg_mode: '11' as never });
    const { data } = await worker.recognize(foto, {}, { text: true, blocks: true });
    const palabras: PalabraLeida[] = [];
    for (const b of data.blocks ?? [])
      for (const p of b.paragraphs)
        for (const l of p.lines) for (const w of l.words) palabras.push(w);
    return { texto: data.text, palabras };
  }
}

/** Gira, escala, pasa a gris con el contraste estirado y, si se pide, enfoca. */
function prepararParaLeer(
  img: ImageBitmap,
  giro: number,
  escala: number,
  nitidez = false,
): HTMLCanvasElement {
  const rot = Math.abs(giro) === 90;
  const w = Math.round((rot ? img.height : img.width) * escala);
  const h = Math.round((rot ? img.width : img.height) * escala);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const x = c.getContext('2d', { willReadFrequently: true })!;
  x.imageSmoothingQuality = 'high';
  x.translate(w / 2, h / 2);
  x.rotate((giro * Math.PI) / 180);
  const dw = img.width * escala;
  const dh = img.height * escala;
  x.drawImage(img, -dw / 2, -dh / 2, dw, dh);
  const px = x.getImageData(0, 0, w, h);
  const d = px.data;
  let min = 255;
  let max = 0;
  for (let i = 0; i < d.length; i += 4) {
    const g = 0.299 * d[i]! + 0.587 * d[i + 1]! + 0.114 * d[i + 2]!;
    d[i] = g;
    if (g < min) min = g;
    if (g > max) max = g;
  }
  const k = 255 / Math.max(1, max - min);
  for (let i = 0; i < d.length; i += 4) {
    const g = (d[i]! - min) * k;
    d[i] = d[i + 1] = d[i + 2] = g;
  }
  if (nitidez) {
    const src = new Uint8ClampedArray(w * h);
    for (let i = 0; i < src.length; i++) src[i] = d[i * 4]!;
    for (let yy = 1; yy < h - 1; yy++)
      for (let xx = 1; xx < w - 1; xx++) {
        const i = yy * w + xx;
        const g = 5 * src[i]! - src[i - 1]! - src[i + 1]! - src[i - w]! - src[i + w]!;
        d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = g < 0 ? 0 : g > 255 ? 255 : g;
      }
  }
  x.putImageData(px, 0, 0);
  return c;
}

/**
 * Achica la foto antes de subirla: JPEG de hasta 1600 px de lado (una orden se
 * sigue leyendo bien y ocupa entre 150 y 400 KB). Respeta la orientación de la cámara.
 */
export async function achicarFoto(foto: Blob, lado = 1600, calidad = 0.82): Promise<Blob> {
  const img = await createImageBitmap(foto, { imageOrientation: 'from-image' });
  try {
    const k = Math.min(1, lado / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * k);
    c.height = Math.round(img.height * k);
    const x = c.getContext('2d')!;
    x.fillStyle = '#fff';
    x.fillRect(0, 0, c.width, c.height);
    x.imageSmoothingQuality = 'high';
    x.drawImage(img, 0, 0, c.width, c.height);
    return await new Promise<Blob>((ok, mal) =>
      c.toBlob(
        (b) => (b ? ok(b) : mal(new Error('No se pudo preparar la foto'))),
        'image/jpeg',
        calidad,
      ),
    );
  } finally {
    img.close();
  }
}

/** Las más viejas primero: el primer token va a la primera sesión del mes. */
export const masViejasPrimero = (archivos: File[]) =>
  [...archivos].sort((a, b) => a.lastModified - b.lastModified);
