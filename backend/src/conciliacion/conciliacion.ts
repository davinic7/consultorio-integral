import { Controller, Get, Injectable, Module, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import type { UsuarioAutenticado } from '../auth/auth.types.js';
import { CentroActual, Roles, UsuarioActual } from '../auth/decoradores.js';
import { alcanceDe, INCLUDE_PRESTACION } from '../cobros/comun.js';
import { cobroDe, num, sumar } from '../cobros/reglas.js';
import { aFechaSolo } from '../common/comunes.js';
import {
  aLocal,
  diasDelMes,
  mesTexto,
  periodoDe,
  rangoDeFechas,
} from '../common/tiempo.js';
import {
  EstadoAsistencia,
  EstadoPago,
  Modulo,
  Prisma,
  Rol,
} from '../generated/prisma/client.js';
import { RequiereModulo } from '../planes/planes.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  armarConciliacion,
  enOtroPeriodo,
  type SesionConciliacion,
} from './reglas.js';

export const conciliacionSchema = z.object({
  mes: mesTexto,
  profesionalId: z.uuid().optional(),
  /** Un financiador, o "particular" para las sesiones sin cobertura. */
  financiadorId: z.union([z.uuid(), z.literal('particular')]).optional(),
});
export type ConciliacionDto = z.infer<typeof conciliacionSchema>;

const PROFESIONAL = {
  select: { id: true, nombre: true, apellido: true, disciplina: true },
} as const;
const COBERTURA = { select: { id: true, nombre: true, tipo: true } } as const;
const PACIENTE = {
  select: { id: true, nombre: true, apellido: true },
} as const;

/** Sesión del detalle (sin facturar, o facturada en otro período). */
interface Renglon {
  prestacionId: string | null;
  turnoId: string;
  fecha: string;
  hora: string;
  paciente: { id: string; nombre: string; apellido: string };
  profesional: SesionConciliacion['profesional'];
  financiador: SesionConciliacion['financiador'];
  monto: number;
  /** Presente sin prestación: no tiene monto ni se puede facturar todavía. */
  sinRegistrar: boolean;
  periodoFacturacion: string | null;
}

/**
 * Conciliación del mes: de las sesiones asistidas, cuántas se facturaron y
 * cuántas se cobraron, por profesional y por cobertura, con las diferencias y
 * el detalle de lo sin facturar. Admin y recepción ven todo; el profesional, lo
 * suyo. Aparte informa lo cobrado en el mes según la fecha del pago.
 */
@Injectable()
export class ConciliacionService {
  constructor(private readonly prisma: PrismaService) {}

  async delMes(
    centroId: string,
    quien: UsuarioAutenticado,
    dto: ConciliacionDto,
  ) {
    const db = this.prisma.paraCentro(centroId);
    const { mes } = dto;
    const [centro, alcance] = await Promise.all([
      this.prisma.centro.findUniqueOrThrow({
        where: { id: centroId },
        select: { zonaHoraria: true },
      }),
      alcanceDe(db, quien),
    ]);
    const zona = centro.zonaHoraria;
    const profesionalId = alcance.profesionalId ?? dto.profesionalId;
    const financiadorId =
      dto.financiadorId === 'particular' ? null : dto.financiadorId;
    const filtro = {
      ...(profesionalId ? { profesionalId } : {}),
      ...(financiadorId !== undefined ? { financiadorId } : {}),
    };
    const { primero, ultimo } = diasDelMes(mes);
    const rango = rangoDeFechas(primero, ultimo, zona);

    const [prestaciones, sinPrestacion, pagosDelMes] = await Promise.all([
      db.prestacion.findMany({
        where: { ...filtro, periodo: periodoDe(mes), anuladaEn: null },
        include: INCLUDE_PRESTACION,
        orderBy: [{ fecha: 'asc' }, { turno: { inicio: 'asc' } }],
      }),
      db.turno.findMany({
        where: {
          ...(profesionalId ? { profesionalId } : {}),
          ...(financiadorId !== undefined
            ? { paciente: { financiadorId } }
            : {}),
          estadoAsistencia: EstadoAsistencia.presente,
          inicio: { gte: rango.desde, lt: rango.hasta },
          prestacion: { is: null },
        },
        select: {
          id: true,
          inicio: true,
          paciente: { select: { ...PACIENTE.select, financiador: COBERTURA } },
          profesional: PROFESIONAL,
        },
        orderBy: { inicio: 'asc' },
      }),
      db.pago.findMany({
        where: {
          estado: EstadoPago.cobrado,
          fecha: { gte: periodoDe(mes), lte: new Date(`${ultimo}T00:00:00Z`) },
          prestacion: { ...filtro, anuladaEn: null },
        },
        select: { monto: true, prestacion: { select: { periodo: true } } },
      }),
    ]);

    const sesiones: (SesionConciliacion & { renglon: Renglon })[] = [];
    for (const p of prestaciones) {
      const cobro = cobroDe(p.monto, p.pagos);
      const periodoFacturacion =
        aFechaSolo(p.periodoFacturacion)?.slice(0, 7) ?? null;
      const financiador = p.financiador
        ? {
            id: p.financiador.id,
            nombre: p.financiador.nombre,
            tipo: p.financiador.tipo,
          }
        : null;
      sesiones.push({
        profesional: p.profesional,
        financiador,
        tipo: p.tipo,
        monto: p.monto,
        facturada: p.facturada,
        periodoFacturacion,
        cobrado: cobro.cobrado,
        saldo: cobro.saldo,
        estadoCobro: cobro.estado,
        renglon: {
          prestacionId: p.id,
          turnoId: p.turnoId,
          fecha: aFechaSolo(p.fecha)!,
          hora: aLocal(p.turno.inicio, zona).hora,
          paciente: p.paciente,
          profesional: p.profesional,
          financiador,
          monto: num(p.monto),
          sinRegistrar: false,
          periodoFacturacion,
        },
      });
    }
    for (const t of sinPrestacion) {
      const ini = aLocal(t.inicio, zona);
      const { financiador, ...paciente } = t.paciente;
      sesiones.push({
        profesional: t.profesional,
        financiador,
        tipo: 'sin_registrar',
        monto: new Prisma.Decimal(0),
        facturada: false,
        periodoFacturacion: null,
        cobrado: new Prisma.Decimal(0),
        saldo: new Prisma.Decimal(0),
        estadoCobro: null,
        renglon: {
          prestacionId: null,
          turnoId: t.id,
          fecha: ini.fecha,
          hora: ini.hora,
          paciente,
          profesional: t.profesional,
          financiador,
          monto: 0,
          sinRegistrar: true,
          periodoFacturacion: null,
        },
      });
    }
    const porFecha = (a: Renglon, b: Renglon) =>
      a.fecha.localeCompare(b.fecha) || a.hora.localeCompare(b.hora);

    const { filas, totales } = armarConciliacion(mes, sesiones);
    const periodoMes = periodoDe(mes).getTime();
    const deOtrosMeses = pagosDelMes.filter(
      (p) => p.prestacion.periodo.getTime() !== periodoMes,
    );
    return {
      mes,
      filas,
      totales,
      /** Informativo: lo cobrado con fecha de pago en el mes, sea de la sesión que sea. */
      cobradoEnElMes: {
        pagos: pagosDelMes.length,
        monto: num(sumar(pagosDelMes.map((p) => p.monto))),
        deOtrosMeses: num(sumar(deOtrosMeses.map((p) => p.monto))),
      },
      sinFacturar: sesiones
        .filter((s) => s.tipo !== 'faltazo' && !s.facturada)
        .map((s) => s.renglon)
        .sort(porFecha),
      otroPeriodo: sesiones
        .filter((s) => s.tipo !== 'faltazo' && enOtroPeriodo(mes, s))
        .map((s) => s.renglon)
        .sort(porFecha),
    };
  }
}

@ApiTags('conciliacion')
@ApiBearerAuth()
@RequiereModulo(Modulo.conciliacion)
@Controller('conciliacion')
export class ConciliacionController {
  constructor(private readonly conciliacion: ConciliacionService) {}

  @Get()
  @Roles(Rol.admin, Rol.recepcion, Rol.profesional)
  delMes(
    @CentroActual() centroId: string,
    @UsuarioActual() quien: UsuarioAutenticado,
    @Query({ schema: conciliacionSchema }) q: ConciliacionDto,
  ) {
    return this.conciliacion.delMes(centroId, quien, q);
  }
}

@Module({
  controllers: [ConciliacionController],
  providers: [ConciliacionService],
})
export class ConciliacionModule {}
