import { Controller, Get, Injectable, Module, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import type { UsuarioAutenticado } from '../auth/auth.types.js';
import { CentroActual, Roles, UsuarioActual } from '../auth/decoradores.js';
import { ESTADOS_CERRADOS } from '../cobros/comun.js';
import { aLocal, fechaTexto, rangoDeFechas, sumarDias } from '../common/tiempo.js';
import {
  EstadoAsistencia,
  Modulo,
  Prisma,
  Rol,
} from '../generated/prisma/client.js';
import { ModulosCentro, RequiereModulo } from '../planes/planes.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  coberturaRenglon,
  DIAS_PENDIENTES,
  MAX_PENDIENTES,
  type CoberturaRenglon,
} from './reglas.js';

export const jornadaSchema = z.object({ fecha: fechaTexto });

const FINANCIADOR = { select: { id: true, nombre: true, tipo: true } } as const;

const INCLUDE = {
  paciente: {
    select: {
      id: true,
      nombre: true,
      apellido: true,
      financiador: FINANCIADOR,
    },
  },
  profesional: {
    select: { id: true, nombre: true, apellido: true, disciplina: true },
  },
  sala: { select: { id: true, nombre: true } },
  prestacion: {
    select: {
      id: true,
      periodo: true,
      facturaId: true,
      financiador: FINANCIADOR,
      _count: { select: { pagos: true } },
    },
  },
} satisfies Prisma.TurnoInclude;

const NO_CANCELADO = {
  estadoAsistencia: { not: EstadoAsistencia.cancelado_profesional },
};

/** Un renglón de "sesiones sin cargar" de días anteriores. */
export interface Pendiente {
  turnoId: string;
  fecha: string;
  hora: string;
  paciente: { id: string; nombre: string; apellido: string };
  profesional: { id: string; apellido: string };
}

/**
 * Mi jornada: el registro de asistencia del día con la cobertura de cada sesión y
 * su nota, y las sesiones sin cargar de días anteriores. Admin y recepción ven
 * todos los turnos; el profesional, los suyos. El texto de las notas no viaja acá:
 * el profesional lo pide al abrir el editor (GET /notas/turno/:turnoId).
 */
@Injectable()
export class JornadaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly modulos: ModulosCentro,
  ) {}

  async dia(centroId: string, quien: UsuarioAutenticado, fecha: string) {
    const db = this.prisma.paraCentro(centroId);
    const [centro, modulos, yo] = await Promise.all([
      this.prisma.centro.findUniqueOrThrow({
        where: { id: centroId },
        select: { zonaHoraria: true, atiendeParticulares: true },
      }),
      this.modulos.de(centroId),
      db.profesional.findFirst({
        where: { usuarioId: quien.usuarioId, activo: true },
        select: { id: true },
      }),
    ]);
    const zona = centro.zonaHoraria;
    const esProfesional = quien.rol === Rol.profesional;
    if (esProfesional && !yo) {
      return {
        fecha,
        atiendeParticulares: centro.atiendeParticulares,
        turnos: [],
        pendientes: { sinAsistencia: [], sinNota: [], total: 0 },
      };
    }
    const conNotas = modulos.has(Modulo.notas);
    // Sin el módulo de cobros la sesión igual queda registrada, pero no se puede
    // corregir (PATCH /prestaciones pide cobros): se muestra la cobertura del paciente.
    const conCobros = modulos.has(Modulo.cobros);
    /** Escribe notas: el profesional, o el admin que también atiende. */
    const escribe = conNotas && !!yo && quien.rol !== Rol.recepcion;
    const puedeCorregir = quien.rol === Rol.admin || quien.rol === Rol.recepcion;
    const alcance: Prisma.TurnoWhereInput = esProfesional
      ? { profesionalId: yo!.id }
      : {};

    const { desde, hasta } = rangoDeFechas(fecha, fecha, zona);
    const turnos = await db.turno.findMany({
      where: { inicio: { lt: hasta }, fin: { gt: desde }, ...NO_CANCELADO, ...alcance },
      include: {
        ...INCLUDE,
        _count: {
          select: {
            notasSesion: yo ? { where: { profesionalId: yo.id } } : true,
          },
        },
      },
      orderBy: { inicio: 'asc' },
    });

    // Liquidaciones cerradas de los meses y profesionales del día.
    const cerradas = new Set<string>();
    const conPrestacion = conCobros ? turnos.filter((t) => t.prestacion) : [];
    if (conPrestacion.length) {
      const liq = await db.liquidacion.findMany({
        where: {
          estado: { in: ESTADOS_CERRADOS },
          OR: conPrestacion.map((t) => ({
            profesionalId: t.profesionalId,
            periodo: t.prestacion!.periodo,
          })),
        },
        select: { profesionalId: true, periodo: true },
      });
      for (const l of liq) cerradas.add(`${l.profesionalId}|${l.periodo.toISOString()}`);
    }

    // Admin y recepción ven si la sesión tiene alguna nota, sin el texto.
    let conAlgunaNota = new Set<string>();
    if (conNotas && !esProfesional && turnos.length) {
      const notas = await db.notaSesion.findMany({
        where: { turnoId: { in: turnos.map((t) => t.id) } },
        select: { turnoId: true },
        distinct: ['turnoId'],
      });
      conAlgunaNota = new Set(notas.map((n) => n.turnoId!));
    }

    const renglones = turnos.map((t) => {
      const ini = aLocal(t.inicio, zona);
      const fin = aLocal(t.fin, zona);
      const p = conCobros ? t.prestacion : null;
      const cobertura: CoberturaRenglon = coberturaRenglon({
        puedeCorregir,
        atiendeParticulares: centro.atiendeParticulares,
        paciente: { financiador: t.paciente.financiador },
        prestacion: p
          ? {
              id: p.id,
              financiador: p.financiador,
              conPagos: p._count.pagos > 0,
              conFactura: !!p.facturaId,
              liquidacionCerrada: cerradas.has(
                `${t.profesionalId}|${p.periodo.toISOString()}`,
              ),
            }
          : null,
      });
      const propio = !!yo && t.profesionalId === yo.id;
      return {
        id: t.id,
        fecha: ini.fecha,
        hora: ini.hora,
        horaFin: fin.hora,
        inicio: t.inicio.toISOString(),
        estado: t.estadoAsistencia,
        paciente: {
          id: t.paciente.id,
          nombre: t.paciente.nombre,
          apellido: t.paciente.apellido,
        },
        profesional: t.profesional,
        sala: t.sala,
        cobertura,
        nota: conNotas
          ? {
              /** Con nota: en mis sesiones, la mía; en las demás, la de cualquiera. */
              tiene:
                escribe && propio
                  ? t._count.notasSesion > 0
                  : conAlgunaNota.has(t.id),
              puedeEscribir: escribe && propio,
            }
          : null,
      };
    });

    return {
      fecha,
      atiendeParticulares: centro.atiendeParticulares,
      turnos: renglones,
      pendientes: await this.pendientes(db, zona, alcance, escribe ? yo!.id : null),
    };
  }

  /**
   * Sesiones sin cargar de los últimos DIAS_PENDIENTES días (sin contar hoy):
   * turnos sin asistencia marcada y, para quien escribe notas, sus sesiones
   * presentes sin nota.
   */
  private async pendientes(
    db: ReturnType<PrismaService['paraCentro']>,
    zona: string,
    alcance: Prisma.TurnoWhereInput,
    autor: string | null,
  ) {
    const hoy = aLocal(new Date(), zona).fecha;
    const { desde } = rangoDeFechas(sumarDias(hoy, -DIAS_PENDIENTES), hoy, zona);
    const { desde: inicioDeHoy } = rangoDeFechas(hoy, hoy, zona);
    const rango = { inicio: { gte: desde, lt: inicioDeHoy } };
    const select = {
      id: true,
      inicio: true,
      paciente: { select: { id: true, nombre: true, apellido: true } },
      profesional: { select: { id: true, apellido: true } },
    } as const;
    const aPendiente = (t: {
      id: string;
      inicio: Date;
      paciente: Pendiente['paciente'];
      profesional: Pendiente['profesional'];
    }): Pendiente => ({
      turnoId: t.id,
      ...(({ fecha, hora }) => ({ fecha, hora }))(aLocal(t.inicio, zona)),
      paciente: t.paciente,
      profesional: t.profesional,
    });

    const whereAsistencia: Prisma.TurnoWhereInput = {
      ...rango,
      ...alcance,
      estadoAsistencia: EstadoAsistencia.pendiente,
    };
    const whereNota: Prisma.TurnoWhereInput | null = autor
      ? {
          ...rango,
          profesionalId: autor,
          estadoAsistencia: EstadoAsistencia.presente,
          notasSesion: { none: { profesionalId: autor } },
        }
      : null;

    const [sinAsistencia, nAsistencia, sinNota, nNota] = await Promise.all([
      db.turno.findMany({
        where: whereAsistencia,
        select,
        orderBy: { inicio: 'desc' },
        take: MAX_PENDIENTES,
      }),
      db.turno.count({ where: whereAsistencia }),
      whereNota
        ? db.turno.findMany({
            where: whereNota,
            select,
            orderBy: { inicio: 'desc' },
            take: MAX_PENDIENTES,
          })
        : Promise.resolve([]),
      whereNota ? db.turno.count({ where: whereNota }) : Promise.resolve(0),
    ]);
    return {
      sinAsistencia: sinAsistencia.map(aPendiente),
      sinNota: sinNota.map(aPendiente),
      total: nAsistencia + nNota,
    };
  }
}

@ApiTags('jornada')
@ApiBearerAuth()
@RequiereModulo(Modulo.asistencia)
@Controller('jornada')
export class JornadaController {
  constructor(private readonly jornada: JornadaService) {}

  @Get()
  @Roles(Rol.admin, Rol.recepcion, Rol.profesional)
  dia(
    @CentroActual() centroId: string,
    @UsuarioActual() quien: UsuarioAutenticado,
    @Query({ schema: jornadaSchema }) q: z.infer<typeof jornadaSchema>,
  ) {
    return this.jornada.dia(centroId, quien, q.fecha);
  }
}

@Module({ controllers: [JornadaController], providers: [JornadaService] })
export class JornadaModule {}
