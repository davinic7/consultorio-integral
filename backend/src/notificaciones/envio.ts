import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { AvisoCelular } from './mensajes.js';
import {
  cifrarParaNavegador,
  clavesVapid,
  encabezadoVapid,
  endpointPermitido,
  idEndpoint,
  type ClavesVapid,
} from './web-push.js';

/** Quién hace el pedido HTTP al servicio de avisos. En los tests se reemplaza. */
export abstract class TransportePush {
  abstract enviar(
    endpoint: string,
    encabezados: Record<string, string>,
    cuerpo: Buffer,
  ): Promise<number>;
}

@Injectable()
export class TransportePushFetch extends TransportePush {
  async enviar(
    endpoint: string,
    encabezados: Record<string, string>,
    cuerpo: Buffer,
  ): Promise<number> {
    const r = await fetch(endpoint, {
      method: 'POST',
      headers: encabezados,
      body: new Uint8Array(cuerpo),
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
    });
    await r.body?.cancel().catch(() => undefined);
    return r.status;
  }
}

/** Fallas seguidas tras las que se da por muerta una suscripción. */
const MAX_FALLAS = 20;

export interface OpcionesEnvio {
  /** Cuánto lo guarda el servicio de avisos si el celular está apagado (segundos). */
  ttlSeg: number;
  urgencia?: 'normal' | 'high';
}

/**
 * Manda avisos a todos los equipos de una persona. En los registros van solo
 * conteos, estados HTTP y un resumen de la dirección; nunca el contenido.
 */
@Injectable()
export class EnvioPushService {
  private readonly log = new Logger('AvisosCelular');
  private claves?: ClavesVapid;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService<Env, true>,
    private readonly transporte: TransportePush,
  ) {}

  clavePublica(): string {
    return this.vapid().publica;
  }

  private vapid(): ClavesVapid {
    this.claves ??= clavesVapid(
      this.config.get('DATOS_CLAVE_MAESTRA', { infer: true }),
    );
    return this.claves;
  }

  private contacto(): string {
    return (
      this.config.get('AVISOS_CONTACTO', { infer: true }) ??
      this.config.get('RENDER_EXTERNAL_URL', { infer: true }) ??
      'https://localhost'
    );
  }

  /** Devuelve a cuántos equipos llegó (el servicio de avisos lo aceptó). */
  async enviarAUsuario(
    usuarioId: string,
    aviso: AvisoCelular,
    opciones: OpcionesEnvio,
  ): Promise<number> {
    const suscripciones = await this.prisma.suscripcionPush.findMany({
      where: { usuarioId },
      select: {
        id: true,
        endpoint: true,
        p256dh: true,
        auth: true,
        fallas: true,
      },
    });
    let entregados = 0;
    for (const s of suscripciones) {
      if (await this.enviarA(s, aviso, opciones)) entregados++;
    }
    return entregados;
  }

  private async enviarA(
    s: {
      id: string;
      endpoint: string;
      p256dh: string;
      auth: string;
      fallas: number;
    },
    aviso: AvisoCelular,
    opciones: OpcionesEnvio,
  ): Promise<boolean> {
    if (!endpointPermitido(s.endpoint)) {
      await this.prisma.suscripcionPush.deleteMany({ where: { id: s.id } });
      return false;
    }
    let estado = 0;
    try {
      const cuerpo = cifrarParaNavegador(
        Buffer.from(JSON.stringify(aviso)),
        s.p256dh,
        s.auth,
      );
      estado = await this.transporte.enviar(
        s.endpoint,
        {
          Authorization: encabezadoVapid(
            s.endpoint,
            this.vapid(),
            this.contacto(),
          ),
          'Content-Encoding': 'aes128gcm',
          'Content-Type': 'application/octet-stream',
          TTL: String(Math.max(0, Math.round(opciones.ttlSeg))),
          Urgency: opciones.urgencia ?? 'normal',
        },
        cuerpo,
      );
    } catch {
      estado = 0;
    }

    if (estado >= 200 && estado < 300) {
      await this.prisma.suscripcionPush.updateMany({
        where: { id: s.id },
        data: { ultimoEnvio: new Date(), fallas: 0 },
      });
      return true;
    }
    // 404 y 410: el navegador ya no tiene esa suscripción (desinstaló, revocó el permiso).
    if (estado === 404 || estado === 410 || s.fallas + 1 >= MAX_FALLAS) {
      await this.prisma.suscripcionPush.deleteMany({ where: { id: s.id } });
      this.log.log(
        `suscripción ${idEndpoint(s.endpoint)} quitada (estado ${estado})`,
      );
      return false;
    }
    await this.prisma.suscripcionPush.updateMany({
      where: { id: s.id },
      data: { fallas: { increment: 1 } },
    });
    this.log.warn(
      `aviso no entregado a ${idEndpoint(s.endpoint)} (estado ${estado})`,
    );
    return false;
  }
}
