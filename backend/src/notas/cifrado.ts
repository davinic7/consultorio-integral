import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  createCipheriv,
  createDecipheriv,
  hkdfSync,
  randomBytes,
} from 'node:crypto';
import type { Env } from '../config/env.js';
import { PrismaService } from '../prisma/prisma.service.js';

/**
 * Cifrado de notas clínicas con AES-256-GCM (portado de referencia-php/app/lib/crypto.php).
 *
 * Dos niveles de clave:
 * - Clave maestra (DATOS_CLAVE_MAESTRA, fuera de la base): solo protege las claves de datos.
 * - Clave de datos de cada centro (32 bytes al azar), guardada cifrada en centros.clave_datos.
 *
 * Un volcado de la base no alcanza para leer las notas. Cada texto se cifra con
 * "datos adicionales" (centro, paciente y autor): si alguien mueve el texto
 * cifrado a otra fila, no se puede descifrar.
 *
 * Formato guardado: "v1:" + base64(iv[12] + tag[16] + texto cifrado).
 */

const VERSION = 'v1:';

export function cifrarAes(texto: Buffer, clave: Buffer, aad: string): string {
  return VERSION + cifrarCrudo(texto, clave, aad).toString('base64');
}

/** iv[12] + tag[16] + texto cifrado, sin pasar a texto (para imágenes). */
export function cifrarCrudo(datos: Buffer, clave: Buffer, aad: string): Buffer {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', clave, iv);
  c.setAAD(Buffer.from(aad, 'utf8'));
  const cifrado = Buffer.concat([c.update(datos), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), cifrado]);
}

/** Devuelve null si el dato fue alterado o la clave no corresponde. */
export function descifrarCrudo(
  b: Uint8Array,
  clave: Buffer,
  aad: string,
): Buffer | null {
  if (b.length < 28) return null;
  const buf = Buffer.from(b.buffer, b.byteOffset, b.byteLength);
  try {
    const d = createDecipheriv('aes-256-gcm', clave, buf.subarray(0, 12));
    d.setAAD(Buffer.from(aad, 'utf8'));
    d.setAuthTag(buf.subarray(12, 28));
    return Buffer.concat([d.update(buf.subarray(28)), d.final()]);
  } catch {
    return null;
  }
}

/** Devuelve null si el dato fue alterado o la clave no corresponde. */
export function descifrarAes(
  dato: string,
  clave: Buffer,
  aad: string,
): Buffer | null {
  if (!dato.startsWith(VERSION)) return null;
  return descifrarCrudo(
    Buffer.from(dato.slice(VERSION.length), 'base64'),
    clave,
    aad,
  );
}

/** Clave de 32 bytes derivada del texto de DATOS_CLAVE_MAESTRA (acepta cualquier formato). */
export function claveMaestra(texto: string): Buffer {
  return Buffer.from(
    hkdfSync(
      'sha256',
      Buffer.from(texto, 'utf8'),
      Buffer.alloc(0),
      'centro-integral/clave-maestra/v1',
      32,
    ),
  );
}

/** Qué ata una nota a su fila: si cambia alguno, no se descifra. */
export interface ContextoNota {
  centroId: string;
  pacienteId: string;
  profesionalId: string;
}

const aadNota = (c: ContextoNota) =>
  `nota:${c.centroId}:${c.pacienteId}:${c.profesionalId}`;
const aadClave = (centroId: string) => `clave-centro:${centroId}`;

export const TEXTO_ILEGIBLE =
  '[No se pudo descifrar la nota: revisar DATOS_CLAVE_MAESTRA]';

@Injectable()
export class CifradoService {
  private readonly maestra: Buffer;
  private readonly cache = new Map<string, Buffer>();

  constructor(
    config: ConfigService<Env, true>,
    private readonly prisma: PrismaService,
  ) {
    this.maestra = claveMaestra(
      config.get('DATOS_CLAVE_MAESTRA', { infer: true }),
    );
  }

  async cifrarNota(texto: string, ctx: ContextoNota): Promise<string> {
    const clave = await this.claveDeCentro(ctx.centroId);
    return cifrarAes(Buffer.from(texto, 'utf8'), clave, aadNota(ctx));
  }

  async descifrarNota(dato: string, ctx: ContextoNota): Promise<string> {
    const clave = await this.claveDeCentro(ctx.centroId);
    return (
      descifrarAes(dato, clave, aadNota(ctx))?.toString('utf8') ??
      TEXTO_ILEGIBLE
    );
  }

  /**
   * Cualquier otro dato sensible del centro (ej. la clave privada de ARCA),
   * atado a un contexto: cifrado para un contexto, no se descifra en otro.
   */
  async cifrarDato(
    centroId: string,
    texto: string,
    contexto: string,
  ): Promise<string> {
    const clave = await this.claveDeCentro(centroId);
    return cifrarAes(
      Buffer.from(texto, 'utf8'),
      clave,
      `${contexto}|${centroId}`,
    );
  }

  async descifrarDato(
    centroId: string,
    dato: string,
    contexto: string,
  ): Promise<string | null> {
    const clave = await this.claveDeCentro(centroId);
    return (
      descifrarAes(dato, clave, `${contexto}|${centroId}`)?.toString('utf8') ??
      null
    );
  }

  /**
   * Como cifrarDato, para bytes que se guardan como bytes (ej. la foto de una
   * orden): sin pasar a base64, que ocupa un tercio más.
   */
  async cifrarBytes(
    centroId: string,
    datos: Buffer,
    contexto: string,
  ): Promise<Buffer> {
    const clave = await this.claveDeCentro(centroId);
    return cifrarCrudo(datos, clave, `${contexto}|${centroId}`);
  }

  async descifrarBytes(
    centroId: string,
    dato: Uint8Array,
    contexto: string,
  ): Promise<Buffer | null> {
    const clave = await this.claveDeCentro(centroId);
    return descifrarCrudo(dato, clave, `${contexto}|${centroId}`);
  }

  /**
   * Dato sensible de la plataforma, que no es de ningún centro (ej. la clave
   * privada del certificado de ARCA para facturar por delegación). Usa una clave
   * derivada de la maestra, distinta de las de los centros.
   */
  cifrarPlataforma(texto: string, contexto: string): string {
    return cifrarAes(
      Buffer.from(texto, 'utf8'),
      this.clavePlataforma(),
      `${contexto}|plataforma`,
    );
  }

  descifrarPlataforma(dato: string, contexto: string): string | null {
    return (
      descifrarAes(
        dato,
        this.clavePlataforma(),
        `${contexto}|plataforma`,
      )?.toString('utf8') ?? null
    );
  }

  private clavePlataforma(): Buffer {
    return Buffer.from(
      hkdfSync(
        'sha256',
        this.maestra,
        Buffer.alloc(0),
        'centro-integral/datos-plataforma/v1',
        32,
      ),
    );
  }

  /** Clave de datos del centro; la crea la primera vez. */
  private async claveDeCentro(centroId: string): Promise<Buffer> {
    const enCache = this.cache.get(centroId);
    if (enCache) return enCache;

    let centro = await this.prisma.centro.findUniqueOrThrow({
      where: { id: centroId },
      select: { claveDatos: true },
    });
    if (!centro.claveDatos) {
      const nueva = cifrarAes(
        randomBytes(32),
        this.maestra,
        aadClave(centroId),
      );
      // Solo se guarda si sigue vacía: si dos pedidos llegan a la vez, gana uno.
      await this.prisma.centro.updateMany({
        where: { id: centroId, claveDatos: null },
        data: { claveDatos: nueva },
      });
      centro = await this.prisma.centro.findUniqueOrThrow({
        where: { id: centroId },
        select: { claveDatos: true },
      });
    }
    const clave = descifrarAes(
      centro.claveDatos!,
      this.maestra,
      aadClave(centroId),
    );
    if (!clave || clave.length !== 32) {
      throw new Error(
        'No se pudo abrir la clave de datos del centro: DATOS_CLAVE_MAESTRA no es la misma con la que se creó',
      );
    }
    this.cache.set(centroId, clave);
    return clave;
  }
}
