import {
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  HttpCode,
  Injectable,
  NotFoundException,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import type { UsuarioAutenticado } from '../auth/auth.types.js';
import { CentroActual, Roles, UsuarioActual } from '../auth/decoradores.js';
import { cobroDe, num, sumar } from '../cobros/reglas.js';
import { aFechaSolo, idParam, textoOpcional } from '../common/comunes.js';
import { aLocal, fechaTexto, mesTexto, periodoDe } from '../common/tiempo.js';
import { ApiBodyZod } from '../common/zod.js';
import {
  EstadoCarga,
  EstadoPago,
  MedioPago,
  Modulo,
  Prisma,
  Rol,
} from '../generated/prisma/client.js';
import { RequiereModulo } from '../planes/planes.js';
import { sinCentro } from '../prisma/centro.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  estadoCruce,
  fechaEsperada,
  mesesEntre,
  netoEsperado,
  restarMeses,
  type EstadoCruce,
} from './cruce-reglas.js';

const MAX_MESES = 24;

const cruceSchema = z
  .object({ desde: mesTexto.optional(), hasta: mesTexto.optional() })
  .refine(
    (q) => !q.desde || !q.hasta || q.desde <= q.hasta,
    'desde tiene que ser anterior a hasta',
  );

const monto = z.number().min(0).max(9_999_999_999).multipleOf(0.01);

export const registrarPagoSchema = z
  .object({
    /** Mes de las sesiones que paga. */
    mes: mesTexto,
    /** A quién le pagaron (sin profesional: al centro, por todos). */
    profesionalId: z.uuid().nullable().optional(),
    fecha: fechaTexto,
    montoBruto: monto.refine((m) => m > 0, 'tiene que ser mayor a 0'),
    descuentos: monto.optional(),
    sesiones: z.number().int().min(0).max(5000).nullable().optional(),
    referencia: textoOpcional(60),
    observaciones: textoOpcional(300),
    /** Dar por cobradas las sesiones presentadas de ese mes (con su saldo). */
    darPorCobradas: z.boolean().optional(),
  })
  .refine((d) => (d.descuentos ?? 0) <= d.montoBruto, {
    message: 'los descuentos no pueden superar lo pagado',
    path: ['descuentos'],
  });
export type RegistrarPagoDto = z.infer<typeof registrarPagoSchema>;

const PROFESIONAL = {
  select: { id: true, nombre: true, apellido: true },
} as const;

type Decimal = Prisma.Decimal;
type ProfesionalCruce = { id: string; nombre: string; apellido: string };

interface Acumulado {
  atendidas: number;
  presentadas: number;
  rechazadas: number;
  sinPresentar: number;
  sinValor: number;
  esperado: Decimal;
  cobradoSesiones: Decimal;
  pagadoBruto: Decimal;
  descuentos: Decimal;
  pagos: number;
}

const nuevo = (): Acumulado => ({
  atendidas: 0,
  presentadas: 0,
  rechazadas: 0,
  sinPresentar: 0,
  sinValor: 0,
  esperado: new Prisma.Decimal(0),
  cobradoSesiones: new Prisma.Decimal(0),
  pagadoBruto: new Prisma.Decimal(0),
  descuentos: new Prisma.Decimal(0),
  pagos: 0,
});

/**
 * Cruce de pagos de una obra social (decisiones.md §29): por mes y por
 * profesional, las sesiones atendidas, presentadas y rechazadas, lo que se
 * esperaba cobrar según los valores cargados, y lo que pagó la obra social (o
 * quien paga por ella, como el Colegio de Psicólogos), que llega meses después.
 */
@Injectable()
export class CruceService {
  constructor(private readonly prisma: PrismaService) {}

  async cruce(
    centroId: string,
    financiadorId: string,
    q: z.infer<typeof cruceSchema>,
  ) {
    const db = this.prisma.paraCentro(centroId);
    const [f, hoy] = await Promise.all([
      this.financiador(centroId, financiadorId),
      this.hoy(centroId),
    ]);
    const hasta = q.hasta ?? hoy.slice(0, 7);
    let desde = q.desde ?? restarMeses(hasta, 11);
    if (desde < restarMeses(hasta, MAX_MESES - 1))
      desde = restarMeses(hasta, MAX_MESES - 1);
    const meses = mesesEntre(desde, hasta);
    const rango = { gte: periodoDe(desde), lte: periodoDe(hasta) };

    const [sesiones, pagos] = await Promise.all([
      db.prestacion.findMany({
        where: { financiadorId, periodo: rango, anuladaEn: null },
        select: {
          profesionalId: true,
          profesional: PROFESIONAL,
          periodo: true,
          monto: true,
          facturada: true,
          estadoCarga: true,
          pagos: { select: { monto: true, estado: true } },
        },
      }),
      db.pagoFinanciador.findMany({
        where: { financiadorId, periodo: rango },
        orderBy: [{ fecha: 'asc' }, { creadoEn: 'asc' }],
        select: {
          id: true,
          profesionalId: true,
          profesional: PROFESIONAL,
          periodo: true,
          fecha: true,
          montoBruto: true,
          descuentos: true,
          sesiones: true,
          referencia: true,
          observaciones: true,
          _count: { select: { pagos: true } },
        },
      }),
    ]);

    // mes → profesional (o "" para lo pagado al centro) → acumulado.
    const porMes = new Map<
      string,
      { total: Acumulado; filas: Map<string, Acumulado> }
    >();
    const profesionales = new Map<string, ProfesionalCruce>();
    const bloque = (mes: string) => {
      let b = porMes.get(mes);
      if (!b) porMes.set(mes, (b = { total: nuevo(), filas: new Map() }));
      return b;
    };
    const fila = (mes: string, profesionalId: string) => {
      const b = bloque(mes);
      let a = b.filas.get(profesionalId);
      if (!a) b.filas.set(profesionalId, (a = nuevo()));
      return a;
    };

    for (const s of sesiones) {
      const mes = aFechaSolo(s.periodo)!.slice(0, 7);
      profesionales.set(s.profesionalId, s.profesional);
      const cobro = cobroDe(s.monto, s.pagos);
      const rechazada =
        s.estadoCarga === EstadoCarga.rechazada || cobro.estado === 'rechazada';
      for (const a of [bloque(mes).total, fila(mes, s.profesionalId)]) {
        a.atendidas++;
        a.cobradoSesiones = a.cobradoSesiones.plus(cobro.cobrado);
        if (rechazada) a.rechazadas++;
        else if (s.facturada) {
          a.presentadas++;
          a.esperado = a.esperado.plus(s.monto);
          if (s.monto.isZero()) a.sinValor++;
        } else a.sinPresentar++;
      }
    }

    const pagosPorMes = new Map<string, typeof pagos>();
    for (const p of pagos) {
      const mes = aFechaSolo(p.periodo)!.slice(0, 7);
      pagosPorMes.set(mes, [...(pagosPorMes.get(mes) ?? []), p]);
      const destinos = [bloque(mes).total];
      if (p.profesionalId) {
        profesionales.set(p.profesionalId, p.profesional!);
        destinos.push(fila(mes, p.profesionalId));
      }
      for (const a of destinos) {
        a.pagos++;
        a.pagadoBruto = a.pagadoBruto.plus(p.montoBruto);
        a.descuentos = a.descuentos.plus(p.descuentos);
      }
    }

    const salida = (
      a: Acumulado,
      esperadoPara: string | null,
      estado: EstadoCruce | null,
    ) => {
      const neto = netoEsperado(a.esperado, f.descuentoPago);
      return {
        atendidas: a.atendidas,
        presentadas: a.presentadas,
        rechazadas: a.rechazadas,
        sinPresentar: a.sinPresentar,
        sinValor: a.sinValor,
        esperado: num(a.esperado),
        netoEsperado: num(neto),
        pagadoBruto: num(a.pagadoBruto),
        descuentos: num(a.descuentos),
        pagadoNeto: num(a.pagadoBruto.minus(a.descuentos)),
        /** Positivo: falta que paguen; negativo: pagaron de más. */
        diferencia: a.pagos ? num(a.esperado.minus(a.pagadoBruto)) : null,
        cobradoSesiones: num(a.cobradoSesiones),
        estado:
          estado ??
          estadoCruce({
            esperado: a.esperado,
            pagadoBruto: a.pagadoBruto,
            hayPagos: a.pagos > 0,
            presentadas: a.presentadas,
            esperadoPara,
            hoy,
          }),
      };
    };

    const periodos = meses
      .filter((m) => porMes.has(m))
      .reverse()
      .map((mes) => {
        const b = porMes.get(mes)!;
        const esperadoPara = fechaEsperada(mes, f.diasEsperaPago);
        const pagosMes = pagosPorMes.get(mes) ?? [];
        const alCentro = pagosMes.some((p) => !p.profesionalId);
        return {
          mes,
          esperadoPara,
          total: salida(b.total, esperadoPara, null),
          profesionales: [...b.filas.entries()]
            .map(([id, a]) => {
              const r = salida(a, esperadoPara, null);
              return {
                profesional: profesionales.get(id)!,
                ...r,
                // Con un pago al centro por todos, la fila de un profesional
                // sin pago propio no tiene estado: vale el total del mes.
                estado: alCentro && !a.pagos ? null : r.estado,
              };
            })
            .sort((x, y) =>
              x.profesional.apellido.localeCompare(
                y.profesional.apellido,
                'es',
              ),
            ),
          pagos: pagosMes.map((p) => ({
            id: p.id,
            profesional: p.profesional,
            fecha: aFechaSolo(p.fecha)!,
            montoBruto: num(p.montoBruto),
            descuentos: num(p.descuentos),
            neto: num(p.montoBruto.minus(p.descuentos)),
            sesiones: p.sesiones,
            referencia: p.referencia,
            observaciones: p.observaciones,
            sesionesCobradas: p._count.pagos,
          })),
        };
      });

    return {
      financiador: {
        id: f.id,
        nombre: f.nombre,
        pagaPor: f.pagaPor,
        descuentoPago: f.descuentoPago?.toNumber() ?? null,
        diasEsperaPago: f.diasEsperaPago,
      },
      desde,
      hasta,
      hoy,
      periodos,
    };
  }

  /**
   * Registra un pago de la obra social por las sesiones de un mes. Si se pide,
   * da por cobradas las sesiones presentadas de ese mes (y de ese profesional),
   * con un cobro por el saldo de cada una que se borra si se borra el pago.
   */
  async registrar(
    centroId: string,
    usuarioId: string,
    financiadorId: string,
    dto: RegistrarPagoDto,
  ) {
    const db = this.prisma.paraCentro(centroId);
    const f = await this.financiador(centroId, financiadorId);
    const profesionalId = dto.profesionalId ?? null;
    if (profesionalId) {
      const p = await db.profesional.findUnique({
        where: { id: profesionalId },
        select: { id: true },
      });
      if (!p) throw new NotFoundException('Profesional no encontrado');
    }
    const periodo = periodoDe(dto.mes);
    const fecha = new Date(`${dto.fecha}T00:00:00Z`);
    const montoBruto = new Prisma.Decimal(dto.montoBruto);

    return db.$transaction(async (tx) => {
      const pago = await tx.pagoFinanciador.create({
        data: sinCentro<Prisma.PagoFinanciadorUncheckedCreateInput>({
          financiadorId,
          profesionalId,
          periodo,
          fecha,
          montoBruto,
          descuentos: new Prisma.Decimal(dto.descuentos ?? 0),
          sesiones: dto.sesiones ?? null,
          referencia: dto.referencia ?? null,
          observaciones: dto.observaciones ?? null,
          creadoPorId: usuarioId,
        }),
        select: { id: true },
      });
      let sesionesCobradas = 0;
      if (dto.darPorCobradas) {
        const sesiones = await tx.prestacion.findMany({
          where: {
            financiadorId,
            periodo,
            anuladaEn: null,
            facturada: true,
            estadoCarga: { not: EstadoCarga.rechazada },
            ...(profesionalId ? { profesionalId } : {}),
          },
          select: {
            id: true,
            monto: true,
            pagos: { select: { monto: true, estado: true } },
          },
        });
        const porCobrar = sesiones
          .map((s) => ({ id: s.id, ...cobroDe(s.monto, s.pagos) }))
          .filter((s) => s.estado !== 'rechazada' && s.saldo.gt(0));
        const total = sumar(porCobrar.map((s) => s.saldo));
        if (montoBruto.lt(total)) {
          throw new ConflictException(
            `Lo que pagaron ($${num(montoBruto)}) no alcanza para las ` +
              `${porCobrar.length} sesiones sin cobrar ($${num(total)}). ` +
              'Marcá primero las que rechazaron, o guardalo sin darlas por cobradas.',
          );
        }
        const quien = f.pagaPor || f.nombre;
        for (const s of porCobrar) {
          await tx.pago.create({
            data: sinCentro<Prisma.PagoUncheckedCreateInput>({
              prestacionId: s.id,
              monto: s.saldo,
              fecha,
              medio: MedioPago.transferencia,
              estado: EstadoPago.cobrado,
              observaciones: `Pago de ${quien} por ${dto.mes}`.slice(0, 200),
              pagoFinanciadorId: pago.id,
            }),
          });
        }
        sesionesCobradas = porCobrar.length;
      }
      return { id: pago.id, sesionesCobradas };
    });
  }

  /** Borra el pago y los cobros de sesiones que generó. */
  async borrar(centroId: string, id: string): Promise<void> {
    const { count } = await this.prisma
      .paraCentro(centroId)
      .pagoFinanciador.deleteMany({ where: { id } });
    if (!count) throw new NotFoundException('Pago no encontrado');
  }

  private async financiador(centroId: string, id: string) {
    const f = await this.prisma.paraCentro(centroId).financiador.findUnique({
      where: { id },
      select: {
        id: true,
        nombre: true,
        pagaPor: true,
        descuentoPago: true,
        diasEsperaPago: true,
      },
    });
    if (!f) throw new NotFoundException('Obra social no encontrada');
    return f;
  }

  private async hoy(centroId: string): Promise<string> {
    const c = await this.prisma.centro.findUniqueOrThrow({
      where: { id: centroId },
      select: { zonaHoraria: true },
    });
    return aLocal(new Date(), c.zonaHoraria).fecha;
  }
}

@ApiTags('obras sociales')
@ApiBearerAuth()
@RequiereModulo(Modulo.obras_sociales)
@Roles(Rol.admin, Rol.recepcion)
@Controller('obras-sociales')
export class CruceController {
  constructor(private readonly cruce: CruceService) {}

  /** Por mes y profesional: atendido, presentado, esperado y pagado. */
  @Get(':id/cruce')
  ver(
    @CentroActual() centroId: string,
    @Param('id', { schema: idParam }) id: string,
    @Query({ schema: cruceSchema }) q: z.infer<typeof cruceSchema>,
  ) {
    return this.cruce.cruce(centroId, id, q);
  }

  @Post(':id/pagos')
  @ApiBodyZod(registrarPagoSchema)
  registrar(
    @CentroActual() centroId: string,
    @UsuarioActual() quien: UsuarioAutenticado,
    @Param('id', { schema: idParam }) id: string,
    @Body({ schema: registrarPagoSchema }) dto: RegistrarPagoDto,
  ) {
    return this.cruce.registrar(centroId, quien.usuarioId, id, dto);
  }

  @Delete('pagos/:pagoId')
  @HttpCode(204)
  async borrar(
    @CentroActual() centroId: string,
    @Param('pagoId', { schema: idParam }) id: string,
  ): Promise<void> {
    await this.cruce.borrar(centroId, id);
  }
}
