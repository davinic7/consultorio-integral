import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ROLES_AVISADOS } from '../avisos/avisos.js';
import { aFechaSolo } from '../common/comunes.js';
import { aLocal, diasEntre } from '../common/tiempo.js';
import type { Env } from '../config/env.js';
import {
  AvisoCud,
  Prisma,
  TipoAviso,
} from '../generated/prisma/client.js';
import { sinCentro } from '../prisma/centro.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { estadoCud, fechaCorta } from './cud.js';

const UN_DIA_MS = 24 * 60 * 60_000;

/**
 * Avisos de la campana para admin y recepción: un CUD que entra en los 30 días
 * antes de vencer y un CUD que venció. Uno de cada tipo por vencimiento
 * (pacientes.cud_avisado; se limpia al cambiar el vencimiento). Corre al arrancar
 * la API y después una vez por día, centro por centro. En los registros va solo
 * la cantidad.
 */
@Injectable()
export class AvisosCudService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly log = new Logger('AvisosCud');
  private reloj?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  onApplicationBootstrap(): void {
    // En los tests se llama a mano (como BorradoresVencidos).
    if (this.config.get('NODE_ENV', { infer: true }) === 'test') return;
    void this.revisarSinFallar();
    this.reloj = setInterval(() => void this.revisarSinFallar(), UN_DIA_MS);
    this.reloj.unref();
  }

  onModuleDestroy(): void {
    clearInterval(this.reloj);
  }

  /** Devuelve cuántos avisos creó. */
  async revisar(ahora = new Date()): Promise<number> {
    const centros = await this.prisma.centro.findMany({
      select: { id: true, zonaHoraria: true },
    });
    let total = 0;
    for (const centro of centros) {
      total += await this.revisarCentro(
        centro.id,
        aLocal(ahora, centro.zonaHoraria).fecha,
      );
    }
    if (total) this.log.log(`avisos de CUD creados: ${total}`);
    return total;
  }

  private async revisarCentro(centroId: string, hoy: string): Promise<number> {
    const db = this.prisma.paraCentro(centroId);
    const pacientes = await db.paciente.findMany({
      where: {
        activo: true,
        tieneCud: true,
        cudVencimiento: { not: null },
        OR: [{ cudAvisado: null }, { cudAvisado: AvisoCud.por_vencer }],
      },
      select: {
        id: true,
        nombre: true,
        apellido: true,
        cudVencimiento: true,
        cudAvisado: true,
      },
    });
    if (!pacientes.length) return 0;
    const destinatarios = await db.miembro.findMany({
      where: { rol: { in: ROLES_AVISADOS }, activo: true },
      select: { usuarioId: true },
    });

    let total = 0;
    for (const p of pacientes) {
      const vencimiento = aFechaSolo(p.cudVencimiento)!;
      const estado = estadoCud(true, vencimiento, hoy);
      let nuevo: AvisoCud | null = null;
      if (estado === 'vencido') nuevo = AvisoCud.vencido;
      else if (estado === 'por_vencer' && !p.cudAvisado) nuevo = AvisoCud.por_vencer;
      if (!nuevo) continue;

      const quien = `${p.apellido}, ${p.nombre}`;
      const dias = diasEntre(hoy, vencimiento);
      const mensaje =
        nuevo === AvisoCud.vencido
          ? `El CUD de ${quien} venció el ${fechaCorta(vencimiento)}.`
          : `El CUD de ${quien} vence el ${fechaCorta(vencimiento)} (en ${dias} ${dias === 1 ? 'día' : 'días'}).`;
      const tipo =
        nuevo === AvisoCud.vencido ? TipoAviso.cud_vencido : TipoAviso.cud_por_vencer;

      await db.$transaction(async (tx) => {
        // Solo si nadie lo marcó en el medio (dos instancias a la vez).
        const { count } = await tx.paciente.updateMany({
          where: { id: p.id, cudAvisado: p.cudAvisado },
          data: { cudAvisado: nuevo },
        });
        if (!count || !destinatarios.length) return;
        const creados = await tx.aviso.createMany({
          data: destinatarios.map((d) =>
            sinCentro<Prisma.AvisoCreateManyInput>({
              destinatarioId: d.usuarioId,
              tipo,
              mensaje: mensaje.slice(0, 400),
              pacienteId: p.id,
            }),
          ),
        });
        total += creados.count;
      });
    }
    return total;
  }

  private async revisarSinFallar(): Promise<void> {
    try {
      await this.revisar();
    } catch {
      this.log.warn('no se pudieron revisar los vencimientos de CUD');
    }
  }
}
