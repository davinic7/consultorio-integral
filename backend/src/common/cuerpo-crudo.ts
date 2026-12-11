import type { Request } from 'express';

/** Cuerpo crudo de un pedido (grabaciones del dictado, fotos de órdenes y tokens). */

/**
 * Termina de leer el cuerpo sin guardar nada, así el cliente recibe la respuesta
 * en vez de ver la conexión cortada. Si mandan más que el tope, se corta.
 */
export function descartarCuerpo(req: Request, tope: number): Promise<void> {
  return new Promise((resolve) => {
    let descartado = 0;
    req.on('data', (c: Buffer) => {
      descartado += c.length;
      if (descartado > tope) {
        req.destroy();
        resolve();
      }
    });
    req.on('end', resolve);
    req.on('close', resolve);
    req.on('error', () => resolve());
    req.resume();
  });
}

/**
 * Lee el cuerpo crudo en memoria, con tope. Nada va a disco: no se usa multer ni
 * archivos temporales.
 */
export async function leerCuerpo(
  req: Request,
  limite: number,
  muyGrande: () => Error,
): Promise<Buffer> {
  if (Number(req.headers['content-length']) > limite) {
    await descartarCuerpo(req, 2 * limite);
    throw muyGrande();
  }
  return new Promise((resolve, reject) => {
    const partes: Buffer[] = [];
    let total = 0;
    const alDato = (c: Buffer) => {
      total += c.length;
      if (total > limite) {
        req.off('data', alDato);
        partes.length = 0;
        void descartarCuerpo(req, limite).then(() => reject(muyGrande()));
        return;
      }
      partes.push(c);
    };
    req.on('data', alDato);
    req.on('end', () => resolve(Buffer.concat(partes)));
    req.on('error', reject);
  });
}
