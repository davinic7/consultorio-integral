import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

/**
 * En producción, la API también sirve la app Angular ya compilada: un solo
 * servicio y un solo dominio, sin CORS, y la web usa /api/v1 igual que en desarrollo.
 *
 * - Archivos con hash en el nombre (main-ABC123.js): caché de un año.
 * - index.html, sw.js y manifest.webmanifest: sin caché, para que cada versión
 *   nueva se vea al recargar y el celular actualice la app instalada.
 * - /ia/ia.json (qué modelo de IA del celular hay) también sin caché; los
 *   archivos del modelo llevan la revisión en la ruta y no cambian.
 * - Cualquier otra ruta que no sea /api (ej. /agenda) devuelve index.html y la
 *   resuelve el router de Angular.
 */
const SIN_CACHE = [
  '.html',
  '/sw.js',
  '/manifest.webmanifest',
  '/app/apple-touch-icon.png',
  '/ia/ia.json',
];

export function servirFrontend(app: NestExpressApplication, dir: string): void {
  const index = join(dir, 'index.html');
  if (!existsSync(index)) {
    throw new Error(`FRONTEND_DIR: no se encontró ${index}`);
  }

  app.useStaticAssets(dir, {
    index: false,
    maxAge: '1y',
    immutable: true,
    setHeaders: (res, ruta) => {
      if (SIN_CACHE.some((fin) => ruta.endsWith(fin)))
        res.setHeader('Cache-Control', 'no-cache');
      if (ruta.endsWith('.webmanifest'))
        res.setHeader('Content-Type', 'application/manifest+json');
    },
  });

  app.use((req: Request, res: Response, next: NextFunction) => {
    const esApi = req.path === '/api' || req.path.startsWith('/api/');
    if (req.method !== 'GET' || esApi || !req.accepts('html')) return next();
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(index);
  });
}
