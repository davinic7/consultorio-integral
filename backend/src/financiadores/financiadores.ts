import {
  Body,
  Controller,
  Get,
  Injectable,
  Module,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { CentroActual, Roles } from '../auth/decoradores.js';
import {
  boolQuery,
  idParam,
  textoObligatorio,
  textoOpcional,
} from '../common/comunes.js';
import { ApiBodyZod } from '../common/zod.js';
import {
  Modulo,
  Prisma,
  Rol,
  TipoFinanciador,
} from '../generated/prisma/client.js';
import { RequiereModulo } from '../planes/planes.js';
import { sinCentro } from '../prisma/centro.js';
import { PrismaService } from '../prisma/prisma.service.js';

// ───────── Schemas ─────────

const reglas = {
  codigoPrestacion: textoOpcional(40),
  requiereOrden: z.boolean().optional(),
  requiereToken: z.boolean().optional(),
  maxSesionesSemana: z.number().int().min(1).max(14).nullable().optional(),
  diasValidezOrden: z.number().int().min(1).max(365).nullable().optional(),
  observaciones: textoOpcional(500),
  sesionesSemanaIdeal: z.number().int().min(1).max(14).nullable().optional(),
  maxSesionesMes: z.number().int().min(1).max(62).nullable().optional(),
  sesionesPorOrden: z.number().int().min(1).max(100).nullable().optional(),
  edadSinToken: z.number().int().min(1).max(120).nullable().optional(),
  diasGraciaCarga: z.number().int().min(0).max(28).nullable().optional(),
  corteAutorizacion: z.number().int().min(1).max(39).nullable().optional(),
  cargaAsistida: z.boolean().optional(),
  instruccionesCarga: textoOpcional(500),
  pagaPor: textoOpcional(120),
  descuentoPago: z
    .number()
    .min(0)
    .max(99.99)
    .multipleOf(0.01)
    .nullable()
    .optional(),
  diasEsperaPago: z.number().int().min(0).max(365).nullable().optional(),
};

export const crearFinanciadorSchema = z.object({
  nombre: textoObligatorio(120),
  tipo: z.enum(TipoFinanciador),
  ...reglas,
});
export type CrearFinanciadorDto = z.infer<typeof crearFinanciadorSchema>;

export const actualizarFinanciadorSchema = crearFinanciadorSchema
  .partial()
  .extend({ activo: z.boolean().optional() })
  .refine((d) => Object.keys(d).length > 0, 'sin cambios');
export type ActualizarFinanciadorDto = z.infer<
  typeof actualizarFinanciadorSchema
>;

const listarSchema = z.object({ incluirInactivos: boolQuery.optional() });

export const SELECT_FINANCIADOR = {
  id: true,
  nombre: true,
  tipo: true,
  activo: true,
  codigoPrestacion: true,
  requiereOrden: true,
  requiereToken: true,
  maxSesionesSemana: true,
  diasValidezOrden: true,
  observaciones: true,
  sesionesSemanaIdeal: true,
  maxSesionesMes: true,
  sesionesPorOrden: true,
  edadSinToken: true,
  diasGraciaCarga: true,
  corteAutorizacion: true,
  cargaAsistida: true,
  instruccionesCarga: true,
  pagaPor: true,
  descuentoPago: true,
  diasEsperaPago: true,
} satisfies Prisma.FinanciadorSelect;

type FinanciadorLeido = Prisma.FinanciadorGetPayload<{
  select: typeof SELECT_FINANCIADOR;
}>;

/** El porcentaje sale como número, no como el texto de Decimal. */
export function financiadorDeSalida(f: FinanciadorLeido) {
  return { ...f, descuentoPago: f.descuentoPago?.toNumber() ?? null };
}

// ───────── Servicio ─────────

@Injectable()
export class FinanciadoresService {
  constructor(private readonly prisma: PrismaService) {}

  async listar(centroId: string, incluirInactivos = false) {
    const lista = await this.prisma.paraCentro(centroId).financiador.findMany({
      where: incluirInactivos ? {} : { activo: true },
      select: SELECT_FINANCIADOR,
      orderBy: { nombre: 'asc' },
    });
    return lista.map(financiadorDeSalida);
  }

  async crear(centroId: string, dto: CrearFinanciadorDto) {
    return financiadorDeSalida(
      await this.prisma.paraCentro(centroId).financiador.create({
        data: sinCentro<Prisma.FinanciadorUncheckedCreateInput>(dto),
        select: SELECT_FINANCIADOR,
      }),
    );
  }

  async actualizar(
    centroId: string,
    id: string,
    dto: ActualizarFinanciadorDto,
  ) {
    return financiadorDeSalida(
      await this.prisma.paraCentro(centroId).financiador.update({
        where: { id },
        data: dto,
        select: SELECT_FINANCIADOR,
      }),
    );
  }
}

// ───────── Controller ─────────

/**
 * Obras sociales y prepagas del centro (también las coberturas estatales, como
 * Incluir Salud), con sus reglas (código de prestación, orden, token, máximo semanal y validez de la orden). Las ven todos
 * los roles; las administra el admin. La baja es activo = false.
 */
@ApiTags('financiadores')
@ApiBearerAuth()
@Controller('financiadores')
export class FinanciadoresController {
  constructor(private readonly financiadores: FinanciadoresService) {}

  @Get()
  @Roles(Rol.admin, Rol.recepcion, Rol.profesional)
  listar(
    @CentroActual() centroId: string,
    @Query({ schema: listarSchema }) q: z.infer<typeof listarSchema>,
  ) {
    return this.financiadores.listar(centroId, q.incluirInactivos);
  }

  @Post()
  @Roles(Rol.admin)
  @RequiereModulo(Modulo.obras_sociales)
  @ApiBodyZod(crearFinanciadorSchema)
  crear(
    @CentroActual() centroId: string,
    @Body({ schema: crearFinanciadorSchema }) dto: CrearFinanciadorDto,
  ) {
    return this.financiadores.crear(centroId, dto);
  }

  @Patch(':id')
  @Roles(Rol.admin)
  @RequiereModulo(Modulo.obras_sociales)
  @ApiBodyZod(actualizarFinanciadorSchema)
  actualizar(
    @CentroActual() centroId: string,
    @Param('id', { schema: idParam }) id: string,
    @Body({ schema: actualizarFinanciadorSchema })
    dto: ActualizarFinanciadorDto,
  ) {
    return this.financiadores.actualizar(centroId, id, dto);
  }
}

@Module({
  controllers: [FinanciadoresController],
  providers: [FinanciadoresService],
})
export class FinanciadoresModule {}
