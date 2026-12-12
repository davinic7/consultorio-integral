import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { aLocal, rangoDeFechas } from '../common/tiempo.js';
import type { Env } from '../config/env.js';
import {
  EstadoAsistencia,
  Prisma,
  type PreferenciaAvisos,
} from '../generated/prisma/client.js';
import { sinCentro } from '../prisma/centro.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { EnvioPushService } from './envio.js';
import {
  avisoDeCampana,
  avisoProximaConsulta,
  avisoResumenDelDia,
  nombreCorto,
} from './mensajes.js';

const UN_MINUTO_MS = 60_000;
/** Lo más que se puede pedir el aviso antes de una consulta. */
export const MAX_MINUTOS_ANTES = 240;
/** Un aviso de la campana más viejo que esto ya no se manda al celular. */
const VIGENCIA_CAMPANA_MS = 30 * UN_MINUTO_MS;
/** Registro de avisos programados ya enviados: se guarda 3 días. */
const GUARDAR_ENVIADOS_MS = 3 * 24 * 60 * UN_MINUTO_MS;

export type Preferencias = Pick<
  PreferenciaAvisos,
  | 'proximaConsulta'
  | 'minutosAntes'
  | 'resumenDelDia'
  | 'horaResumen'
  | 'avisosCampana'
  | 'mostrarNombre'
>;

export const PREFERENCIAS_POR_DEFECTO: Preferencias = {
  proximaConsulta: true,
  minutosAntes: 15,
  resumenDelDia: true,
  horaResumen: '07:30',
  avisosCampana: true,
  mostrarNombre: false,
};

export interface ResultadoRevision {
  consultas: number;
  resumenes: number;
  campana: number;
}

/**
 * Avisos programados al celular (decisiones.md §31). Corre cada minuto dentro de la
 * API: sin servicios ni cron aparte. Si el servidor está dormido (plan gratis de
 * Render), al despertar manda lo que todavía sirve: el aviso de una consulta que
 * no empezó, el resumen con las consultas que quedan del día y los avisos de la
 * campana de la última media hora. Cada aviso programado se anota en
 * avisos_push_enviados, así no se repite si la API se reinicia.
 */
@Injectable()
export class AvisosProgramadosService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly log = new Logger('AvisosCelular');
  private reloj?: NodeJS.Timeout;
  private enCurso = false;
  private ultimaLimpieza = 0;

  constructor(
    private readonly prisma: PrismaService,
    private readonly envio: EnvioPushService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  onApplicationBootstrap(): void {
    // En los tests se llama a mano.
    if (this.config.get('NODE_ENV', { infer: true }) === 'test') return;
    if (!this.config.get('AVISOS_CELULAR', { infer: true })) return;
    this.reloj = setInterval(() => void this.revisarSinFallar(), UN_MINUTO_MS);
    this.reloj.unref();
  }

  onModuleDestroy(): void {
    clearInterval(this.reloj);
  }

  private async revisarSinFallar(): Promise<void> {
    if (this.enCurso) return;
    this.enCurso = true;
    try {
      const r = await this.revisar();
      const total = r.consultas + r.resumenes + r.campana;
      if (total) {
        this.log.log(
          `avisos enviados: ${r.consultas} de consulta, ${r.resumenes} resúmenes, ${r.campana} de la campana`,
        );
      }
    } catch {
      this.log.warn('no se pudieron revisar los avisos al celular');
    } finally {
      this.enCurso = false;
    }
  }

  async revisar(ahora = new Date()): Promise<ResultadoRevision> {
    const total: ResultadoRevision = { consultas: 0, resumenes: 0, campana: 0 };
    const conEquipo = await this.prisma.suscripcionPush.findMany({
      distinct: ['usuarioId'],
      select: { usuarioId: true },
    });
    const usuarios = conEquipo.map((s) => s.usuarioId);
    const centros = await this.prisma.centro.findMany({
      where: { activo: true },
      select: { id: true, zonaHoraria: true },
    });
    for (const c of centros) {
      const r = await this.revisarCentro(c.id, c.zonaHoraria, usuarios, ahora);
      total.consultas += r.consultas;
      total.resumenes += r.resumenes;
      total.campana += r.campana;
    }
    if (ahora.getTime() - this.ultimaLimpieza > 60 * UN_MINUTO_MS) {
      this.ultimaLimpieza = ahora.getTime();
      await this.limpiar(
        centros.map((c) => c.id),
        ahora,
      );
    }
    return total;
  }

  private async revisarCentro(
    centroId: string,
    zona: string,
    usuarios: string[],
    ahora: Date,
  ): Promise<ResultadoRevision> {
    const db = this.prisma.paraCentro(centroId);
    const r: ResultadoRevision = { consultas: 0, resumenes: 0, campana: 0 };

    const miembros = usuarios.length
      ? await db.miembro.findMany({
          where: { usuarioId: { in: usuarios }, activo: true },
          select: { usuarioId: true },
        })
      : [];
    const activos = new Set(miembros.map((m) => m.usuarioId));
    const filas = activos.size
      ? await db.preferenciaAvisos.findMany({
          where: { usuarioId: { in: [...activos] } },
        })
      : [];
    const prefs = (u: string): Preferencias =>
      filas.find((f) => f.usuarioId === u) ?? PREFERENCIAS_POR_DEFECTO;

    if (activos.size) {
      const fichas = await db.profesional.findMany({
        where: { usuarioId: { in: [...activos] }, activo: true },
        select: { id: true, usuarioId: true },
      });
      const duenoDeFicha = new Map(fichas.map((f) => [f.id, f.usuarioId!]));
      if (fichas.length) {
        r.consultas = await this.proximasConsultas(
          centroId,
          zona,
          duenoDeFicha,
          prefs,
          ahora,
        );
        r.resumenes = await this.resumenes(
          centroId,
          zona,
          duenoDeFicha,
          prefs,
          ahora,
        );
      }
    }
    r.campana = await this.campana(centroId, activos, prefs, ahora);
    return r;
  }

  private async proximasConsultas(
    centroId: string,
    zona: string,
    duenoDeFicha: Map<string, string>,
    prefs: (u: string) => Preferencias,
    ahora: Date,
  ): Promise<number> {
    const db = this.prisma.paraCentro(centroId);
    const turnos = await db.turno.findMany({
      where: {
        profesionalId: { in: [...duenoDeFicha.keys()] },
        estadoAsistencia: EstadoAsistencia.pendiente,
        inicio: {
          gt: ahora,
          lte: new Date(ahora.getTime() + MAX_MINUTOS_ANTES * UN_MINUTO_MS),
        },
      },
      orderBy: { inicio: 'asc' },
      select: {
        id: true,
        inicio: true,
        profesionalId: true,
        sala: { select: { nombre: true } },
        paciente: { select: { nombre: true, apellido: true } },
      },
    });
    let enviados = 0;
    for (const t of turnos) {
      const usuarioId = duenoDeFicha.get(t.profesionalId)!;
      const p = prefs(usuarioId);
      if (!p.proximaConsulta) continue;
      const faltanMs = t.inicio.getTime() - ahora.getTime();
      if (faltanMs > p.minutosAntes * UN_MINUTO_MS) continue;
      const clave = `consulta:${t.id}:${t.inicio.toISOString()}`;
      if (!(await this.anotar(centroId, usuarioId, clave, ahora))) continue;
      const aviso = avisoProximaConsulta({
        turnoId: t.id,
        hora: aLocal(t.inicio, zona).hora,
        minutosQueFaltan: Math.round(faltanMs / UN_MINUTO_MS),
        lugar: t.sala?.nombre ?? null,
        paciente: p.mostrarNombre
          ? nombreCorto(t.paciente.nombre, t.paciente.apellido)
          : null,
      });
      if (
        await this.envio.enviarAUsuario(usuarioId, aviso, {
          ttlSeg: faltanMs / 1000,
          urgencia: 'high',
        })
      ) {
        enviados++;
      }
    }
    return enviados;
  }

  private async resumenes(
    centroId: string,
    zona: string,
    duenoDeFicha: Map<string, string>,
    prefs: (u: string) => Preferencias,
    ahora: Date,
  ): Promise<number> {
    const db = this.prisma.paraCentro(centroId);
    const local = aLocal(ahora, zona);
    const { hasta } = rangoDeFechas(local.fecha, local.fecha, zona);
    let enviados = 0;
    for (const [fichaId, usuarioId] of duenoDeFicha) {
      const p = prefs(usuarioId);
      if (!p.resumenDelDia || local.hora < p.horaResumen) continue;
      const clave = `resumen:${local.fecha}`;
      const yaEnviado = await db.avisoPushEnviado.count({
        where: { usuarioId, clave },
      });
      if (yaEnviado) continue;
      // Las consultas que quedan del día (si el servidor despertó tarde, las que faltan).
      const turnos = await db.turno.findMany({
        where: {
          profesionalId: fichaId,
          estadoAsistencia: EstadoAsistencia.pendiente,
          inicio: { gte: ahora, lt: hasta },
        },
        orderBy: { inicio: 'asc' },
        select: {
          inicio: true,
          paciente: { select: { nombre: true, apellido: true } },
        },
      });
      if (!(await this.anotar(centroId, usuarioId, clave, ahora))) continue;
      if (!turnos.length) continue;
      const aviso = avisoResumenDelDia(
        local.fecha,
        turnos.map((t) => ({
          hora: aLocal(t.inicio, zona).hora,
          paciente: p.mostrarNombre
            ? nombreCorto(t.paciente.nombre, t.paciente.apellido)
            : null,
        })),
      );
      const hastaPrimera =
        (turnos[0].inicio.getTime() - ahora.getTime()) / 1000;
      if (
        await this.envio.enviarAUsuario(usuarioId, aviso, {
          ttlSeg: Math.max(60, hastaPrimera),
        })
      ) {
        enviados++;
      }
    }
    return enviados;
  }

  private async campana(
    centroId: string,
    activos: Set<string>,
    prefs: (u: string) => Preferencias,
    ahora: Date,
  ): Promise<number> {
    const db = this.prisma.paraCentro(centroId);
    const avisos = await db.aviso.findMany({
      where: { pushRevisadoEn: null },
      orderBy: { creadoEn: 'asc' },
      take: 200,
      select: {
        id: true,
        tipo: true,
        mensaje: true,
        destinatarioId: true,
        creadoEn: true,
      },
    });
    if (!avisos.length) return 0;
    // Primero se marcan: si algo falla, no se repiten.
    await db.aviso.updateMany({
      where: { id: { in: avisos.map((a) => a.id) }, pushRevisadoEn: null },
      data: { pushRevisadoEn: ahora },
    });
    let enviados = 0;
    for (const a of avisos) {
      if (!activos.has(a.destinatarioId)) continue;
      if (ahora.getTime() - a.creadoEn.getTime() > VIGENCIA_CAMPANA_MS)
        continue;
      const p = prefs(a.destinatarioId);
      if (!p.avisosCampana) continue;
      if (
        await this.envio.enviarAUsuario(
          a.destinatarioId,
          avisoDeCampana(a, p.mostrarNombre),
          { ttlSeg: 24 * 3600 },
        )
      ) {
        enviados++;
      }
    }
    return enviados;
  }

  /** Anota el aviso como enviado. Falso si ya estaba (otra vuelta o un reinicio). */
  private async anotar(
    centroId: string,
    usuarioId: string,
    clave: string,
    ahora: Date,
  ): Promise<boolean> {
    try {
      await this.prisma.paraCentro(centroId).avisoPushEnviado.create({
        data: sinCentro<Prisma.AvisoPushEnviadoUncheckedCreateInput>({
          usuarioId,
          clave,
          enviadoEn: ahora,
        }),
      });
      return true;
    } catch (e) {
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        e.code === 'P2002'
      ) {
        return false;
      }
      throw e;
    }
  }

  private async limpiar(centros: string[], ahora: Date): Promise<void> {
    const antes = new Date(ahora.getTime() - GUARDAR_ENVIADOS_MS);
    for (const id of centros) {
      await this.prisma
        .paraCentro(id)
        .avisoPushEnviado.deleteMany({ where: { enviadoEn: { lt: antes } } });
    }
  }
}
