import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Injectable,
  NotFoundException,
  Param,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { CentroActual, Roles } from '../auth/decoradores.js';
import { idParam, textoOpcional } from '../common/comunes.js';
import { aLocal, fechaTexto } from '../common/tiempo.js';
import { ApiBodyZod } from '../common/zod.js';
import { calcularAlquiler } from '../cobros/alquiler.js';
import { CERO } from '../cobros/reglas.js';
import {
  EstadoPago,
  FrecuenciaPago,
  Modulo,
  Prisma,
  Rol,
  TipoPrestacion,
  type ConvenioLugar,
} from '../generated/prisma/client.js';
import { RequiereModulo } from '../planes/planes.js';
import { sinCentro, type ClienteDeCentro } from '../prisma/centro.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  periodoAnterior,
  periodoCerrado,
  periodoQueContiene,
  type Periodo,
} from './periodos.js';

// ───────── Schemas ─────────

const monto = z.number().positive().max(9_999_999_999).multipleOf(0.01);

/**
 * Convenio con un lugar: se suman los componentes cargados (null o sin enviar:
 * no se usa). Sin ninguno, no se le pasa nada al lugar.
 */
export const convenioSchema = z.object({
  porcentaje: z
    .number()
    .positive()
    .max(100)
    .multipleOf(0.01)
    .nullable()
    .optional(),
  montoFijo: monto.nullable().optional(),
  montoPorSesion: monto.nullable().optional(),
  sesionesEquivalentes: z.number().int().min(1).max(999).nullable().optional(),
  frecuencia: z.enum(FrecuenciaPago).default(FrecuenciaPago.mensual),
  nota: textoOpcional(200),
});
export type ConvenioDto = z.infer<typeof convenioSchema>;

export const pagoLugarSchema = z
  .object({
    desde: fechaTexto,
    hasta: fechaTexto,
    monto: z.number().min(0).max(9_999_999_999).multipleOf(0.01),
    nota: textoOpcional(200),
  })
  .refine((d) => d.desde <= d.hasta, {
    message: 'hasta: no puede ser anterior a desde',
    path: ['hasta'],
  });
export type PagoLugarDto = z.infer<typeof pagoLugarSchema>;

const cuentasSchema = z.object({ fecha: fechaTexto.optional() });

const dec = (d: Prisma.Decimal | null) => (d === null ? null : d.toNumber());
const dia = (d: Date) => d.toISOString().slice(0, 10);
const fechaDb = (s: string) => new Date(`${s}T00:00:00Z`);

function vistaConvenio(c: ConvenioLugar) {
  return {
    id: c.id,
    vigenteDesde: dia(c.vigenteDesde),
    porcentaje: dec(c.porcentaje),
    montoFijo: dec(c.montoFijo),
    montoPorSesion: dec(c.montoPorSesion),
    sesionesEquivalentes: c.sesionesEquivalentes,
    frecuencia: c.frecuencia,
    nota: c.nota,
  };
}
export type ConvenioVista = ReturnType<typeof vistaConvenio>;

// ───────── Servicio ─────────

/**
 * Convenios del profesional con cada lugar donde atiende (Talita Note) y la cuenta
 * de lo que le toca pasarle en cada período. Lo cobrado en un lugar son los pagos
 * cobrados con fecha en el período, de sesiones cuyo turno fue en ese lugar.
 */
@Injectable()
export class ConveniosLugarService {
  constructor(private readonly prisma: PrismaService) {}

  private db(centroId: string): ClienteDeCentro {
    return this.prisma.paraCentro(centroId);
  }

  private async exigirLugar(db: ClienteDeCentro, salaId: string) {
    if (!(await db.sala.count({ where: { id: salaId } })))
      throw new NotFoundException('Lugar no encontrado');
  }

  async listar(centroId: string, salaId: string) {
    const db = this.db(centroId);
    await this.exigirLugar(db, salaId);
    const convenios = await db.convenioLugar.findMany({
      where: { salaId },
      orderBy: { vigenteDesde: 'desc' },
    });
    return convenios.map(vistaConvenio);
  }

  /** Carga (o reemplaza) el convenio que rige desde ese día. */
  async guardar(
    centroId: string,
    salaId: string,
    desde: string,
    dto: ConvenioDto,
  ) {
    const db = this.db(centroId);
    await this.exigirLugar(db, salaId);
    const vigenteDesde = fechaDb(desde);
    const datos = {
      porcentaje: dto.porcentaje ?? null,
      montoFijo: dto.montoFijo ?? null,
      montoPorSesion: dto.montoPorSesion ?? null,
      sesionesEquivalentes: dto.sesionesEquivalentes ?? null,
      frecuencia: dto.frecuencia,
      nota: dto.nota ?? null,
    };
    const c = await db.convenioLugar.upsert({
      where: {
        centroId_salaId_vigenteDesde: { centroId, salaId, vigenteDesde },
      },
      create: sinCentro<Prisma.ConvenioLugarUncheckedCreateInput>({
        salaId,
        vigenteDesde,
        ...datos,
      }),
      update: datos,
    });
    return vistaConvenio(c);
  }

  async borrar(centroId: string, salaId: string, desde: string) {
    const { count } = await this.db(centroId).convenioLugar.deleteMany({
      where: { salaId, vigenteDesde: fechaDb(desde) },
    });
    if (count === 0) throw new NotFoundException('Convenio no encontrado');
  }

  /** Marca como pagado lo de un período (si ya estaba, lo actualiza). */
  async marcarPagado(centroId: string, salaId: string, dto: PagoLugarDto) {
    const db = this.db(centroId);
    await this.exigirLugar(db, salaId);
    const desde = fechaDb(dto.desde);
    const datos = {
      hasta: fechaDb(dto.hasta),
      monto: dto.monto,
      nota: dto.nota ?? null,
    };
    const p = await db.pagoLugar.upsert({
      where: { centroId_salaId_desde: { centroId, salaId, desde } },
      create: sinCentro<Prisma.PagoLugarUncheckedCreateInput>({
        salaId,
        desde,
        ...datos,
      }),
      update: datos,
    });
    return {
      id: p.id,
      desde: dia(p.desde),
      hasta: dia(p.hasta),
      monto: p.monto.toNumber(),
      pagadoEn: p.pagadoEn.toISOString(),
      nota: p.nota,
    };
  }

  async desmarcarPago(centroId: string, id: string) {
    const { count } = await this.db(centroId).pagoLugar.deleteMany({
      where: { id },
    });
    if (count === 0) throw new NotFoundException('Pago no encontrado');
  }

  /**
   * Por cada lugar activo: el convenio vigente y la cuenta del período en curso y
   * del anterior (lo cobrado, las sesiones, lo que le toca y si ya se pagó).
   */
  async cuentas(centroId: string, fecha?: string) {
    const db = this.db(centroId);
    const hoy = fecha ?? (await this.hoy(centroId));
    const lugares = await db.sala.findMany({
      where: { activa: true },
      select: {
        id: true,
        nombre: true,
        tipo: true,
        convenios: { orderBy: { vigenteDesde: 'desc' } },
      },
      orderBy: { nombre: 'asc' },
    });
    return Promise.all(
      lugares.map(async (l) => {
        const vigente = l.convenios.find((c) => dia(c.vigenteDesde) <= hoy);
        if (!vigente) {
          return {
            lugar: { id: l.id, nombre: l.nombre, tipo: l.tipo },
            convenio: null,
            periodos: [],
          };
        }
        const actual = periodoQueContiene(hoy, vigente.frecuencia);
        const anterior = periodoAnterior(actual, vigente.frecuencia);
        const periodos = await Promise.all(
          [actual, anterior].map((p) =>
            this.cuentaDelPeriodo(db, l.id, l.convenios, p, hoy),
          ),
        );
        return {
          lugar: { id: l.id, nombre: l.nombre, tipo: l.tipo },
          convenio: vistaConvenio(vigente),
          periodos,
        };
      }),
    );
  }

  private async cuentaDelPeriodo(
    db: ClienteDeCentro,
    salaId: string,
    convenios: ConvenioLugar[],
    periodo: Periodo,
    hoy: string,
  ) {
    // Rige el convenio vigente al último día del período.
    const convenio =
      convenios.find((c) => dia(c.vigenteDesde) <= periodo.hasta) ?? null;
    const rango = { gte: fechaDb(periodo.desde), lte: fechaDb(periodo.hasta) };
    const [cobrado, sesiones, precio, pago] = await Promise.all([
      db.pago.aggregate({
        _sum: { monto: true },
        where: {
          estado: EstadoPago.cobrado,
          fecha: rango,
          prestacion: { turno: { salaId } },
        },
      }),
      db.prestacion.count({
        where: {
          fecha: rango,
          tipo: TipoPrestacion.sesion,
          anuladaEn: null,
          turno: { salaId },
        },
      }),
      convenio?.sesionesEquivalentes
        ? // Precio particular general vigente al último día ("N sesiones").
          db.precio.findFirst({
            where: {
              pacienteId: null,
              financiadorId: null,
              vigenteDesde: { lte: fechaDb(periodo.hasta) },
            },
            orderBy: [{ vigenteDesde: 'desc' }, { creadoEn: 'desc' }],
            select: { monto: true },
          })
        : null,
      db.pagoLugar.findFirst({
        where: { salaId, desde: fechaDb(periodo.desde) },
      }),
    ]);
    const totalCobrado = cobrado._sum.monto ?? CERO;
    const calculo = calcularAlquiler(
      convenio && {
        montoFijo: convenio.montoFijo,
        porcentaje: convenio.porcentaje,
        montoPorSesion: convenio.montoPorSesion,
        montoPorHora: null,
        sesionesEquivalentes: convenio.sesionesEquivalentes,
        cobraElCentro: false,
      },
      {
        facturado: totalCobrado,
        sesiones,
        horasSala: CERO,
        precioSesion: precio?.monto ?? CERO,
      },
    );
    return {
      desde: periodo.desde,
      hasta: periodo.hasta,
      cerrado: periodoCerrado(periodo, hoy),
      sesiones,
      cobrado: totalCobrado.toNumber(),
      aPasar: calculo.alquiler.toNumber(),
      componentes: calculo.componentes,
      /** Falta el precio particular para calcular "N sesiones". */
      faltaPrecio: !!convenio?.sesionesEquivalentes && !precio,
      pago: pago
        ? {
            id: pago.id,
            monto: pago.monto.toNumber(),
            pagadoEn: pago.pagadoEn.toISOString(),
            nota: pago.nota,
          }
        : null,
    };
  }

  private async hoy(centroId: string): Promise<string> {
    const centro = await this.prisma.centro.findUniqueOrThrow({
      where: { id: centroId },
      select: { zonaHoraria: true },
    });
    return aLocal(new Date(), centro.zonaHoraria).fecha;
  }
}

// ───────── Controller ─────────

/**
 * Convenios con los lugares y cuentas (Talita Note). Los maneja el admin del
 * centro, que en un plan Individual es el mismo profesional.
 */
@ApiTags('lugares')
@ApiBearerAuth()
@Controller('lugares')
@Roles(Rol.admin)
@RequiereModulo(Modulo.salas)
export class ConveniosLugarController {
  constructor(private readonly convenios: ConveniosLugarService) {}

  @Get('cuentas')
  cuentas(
    @CentroActual() centroId: string,
    @Query({ schema: cuentasSchema }) q: z.infer<typeof cuentasSchema>,
  ) {
    return this.convenios.cuentas(centroId, q.fecha);
  }

  @Get(':salaId/convenios')
  listar(
    @CentroActual() centroId: string,
    @Param('salaId', { schema: idParam }) salaId: string,
  ) {
    return this.convenios.listar(centroId, salaId);
  }

  @Put(':salaId/convenios/:desde')
  @ApiBodyZod(convenioSchema)
  guardar(
    @CentroActual() centroId: string,
    @Param('salaId', { schema: idParam }) salaId: string,
    @Param('desde', { schema: fechaTexto }) desde: string,
    @Body({ schema: convenioSchema }) dto: ConvenioDto,
  ) {
    return this.convenios.guardar(centroId, salaId, desde, dto);
  }

  @Delete(':salaId/convenios/:desde')
  @HttpCode(HttpStatus.NO_CONTENT)
  async borrar(
    @CentroActual() centroId: string,
    @Param('salaId', { schema: idParam }) salaId: string,
    @Param('desde', { schema: fechaTexto }) desde: string,
  ) {
    await this.convenios.borrar(centroId, salaId, desde);
  }

  @Post(':salaId/pagos')
  @ApiBodyZod(pagoLugarSchema)
  marcarPagado(
    @CentroActual() centroId: string,
    @Param('salaId', { schema: idParam }) salaId: string,
    @Body({ schema: pagoLugarSchema }) dto: PagoLugarDto,
  ) {
    return this.convenios.marcarPagado(centroId, salaId, dto);
  }

  @Delete('pagos/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async desmarcarPago(
    @CentroActual() centroId: string,
    @Param('id', { schema: idParam }) id: string,
  ) {
    await this.convenios.desmarcarPago(centroId, id);
  }
}
