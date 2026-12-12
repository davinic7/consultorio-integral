import { RequiereModulo } from '../planes/planes.js';
import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import type { UsuarioAutenticado } from '../auth/auth.types.js';
import { CentroActual, Roles, UsuarioActual } from '../auth/decoradores.js';
import {
  aFechaSolo,
  fechaSolo,
  idParam,
  listadoSchema,
  textoObligatorio,
  textoOpcional,
  type Pagina,
} from '../common/comunes.js';
import { palabrasDeBusqueda, textoBusquedaPaciente } from '../common/texto.js';
import { ApiBodyZod } from '../common/zod.js';
import { aLocal, rangoDeFechas } from '../common/tiempo.js';
import {
  EstadoAsistencia,
  Modulo,
  Prisma,
  Rol,
  TipoFinanciador,
} from '../generated/prisma/client.js';
import { CifradoService } from '../notas/cifrado.js';
import { sinCentro, type ClienteDeCentro } from '../prisma/centro.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AvisosCudService } from './avisos-cud.js';
import {
  avisosCud,
  contextoCud,
  contextoCudAnterior,
  estadoCud,
  puedeVerDetalleCud,
  type AvisoCudFicha,
} from './cud.js';

// ───────── Schemas ─────────

const camposPaciente = {
  nombre: textoObligatorio(80),
  apellido: textoObligatorio(80),
  dni: z
    .string()
    .trim()
    .transform((s) => s.replace(/[.\s-]/g, ''))
    .pipe(z.string().regex(/^\d{6,10}$/, 'DNI: solo números (6 a 10 dígitos)'))
    .nullable()
    .optional()
    .or(z.literal('').transform(() => null)),
  fechaNacimiento: fechaSolo.nullable().optional(),
  telefono: textoOpcional(30),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.email('email inválido').max(160))
    .nullable()
    .optional()
    .or(z.literal('').transform(() => null)),
  responsableNombre: textoOpcional(120),
  responsableTelefono: textoOpcional(30),
  financiadorId: z.uuid().nullable().optional(),
  nroAfiliado: textoOpcional(40),
  /** Lugar donde se atiende habitualmente (null: sin lugar). */
  lugarId: z.uuid().nullable().optional(),
  tieneCud: z.boolean().optional(),
  cudVencimiento: fechaSolo.nullable().optional(),
  cudEmision: fechaSolo.nullable().optional(),
};

const MENSAJE_CUD = 'cudVencimiento y cudEmision: solo si el paciente tiene CUD';
const MENSAJE_FECHAS_CUD = 'cudEmision: no puede ser posterior al vencimiento';

type FechasCud = {
  tieneCud?: boolean;
  cudVencimiento?: Date | null;
  cudEmision?: Date | null;
};
const cudCoherente = (d: FechasCud) =>
  !(d.tieneCud === false && (d.cudVencimiento || d.cudEmision));
const fechasCudEnOrden = (d: FechasCud) =>
  !(d.cudEmision && d.cudVencimiento && d.cudEmision > d.cudVencimiento);

export const crearPacienteSchema = z
  .object({
    ...camposPaciente,
    profesionalIds: z.array(z.uuid()).max(20).optional(),
  })
  .refine(
    (d) => cudCoherente(d) && !((d.cudVencimiento || d.cudEmision) && !d.tieneCud),
    MENSAJE_CUD,
  )
  .refine(fechasCudEnOrden, MENSAJE_FECHAS_CUD);
export type CrearPacienteDto = z.infer<typeof crearPacienteSchema>;

export const actualizarPacienteSchema = z
  .object({ ...camposPaciente, activo: z.boolean().optional() })
  .partial()
  .refine((d) => Object.keys(d).length > 0, 'sin cambios')
  .refine(cudCoherente, MENSAJE_CUD)
  .refine(fechasCudEnOrden, MENSAJE_FECHAS_CUD);
export type ActualizarPacienteDto = z.infer<typeof actualizarPacienteSchema>;

/** Detalle del CUD (diagnóstico, lo que certifica la junta). null lo borra. */
export const detalleCudSchema = z.object({
  detalle: z
    .string()
    .trim()
    .max(4000)
    .nullable()
    .transform((s) => (s ? s : null)),
});
export type DetalleCudDto = z.infer<typeof detalleCudSchema>;

export const asignarProfesionalesSchema = z.object({
  profesionalIds: z.array(z.uuid()).max(20),
});

export const listarPacientesSchema = listadoSchema.extend({
  profesionalId: z.uuid().optional(),
  /** Un lugar, o "sin" para los que no tienen lugar asignado. */
  lugarId: z.union([z.uuid(), z.literal('sin')]).optional(),
});
export type ListarPacientesDto = z.infer<typeof listarPacientesSchema>;

const INCLUDE = {
  lugar: { select: { id: true, nombre: true, tipo: true } },
  financiador: {
    select: {
      id: true,
      nombre: true,
      tipo: true,
      maxSesionesSemana: true,
      requiereOrden: true,
      requiereToken: true,
    },
  },
  profesionales: {
    select: {
      profesional: {
        select: { id: true, nombre: true, apellido: true, disciplina: true },
      },
    },
  },
} satisfies Prisma.PacienteInclude;

type PacienteCompleto = Prisma.PacienteGetPayload<{ include: typeof INCLUDE }>;

export const DETALLE_CUD_ILEGIBLE =
  '[No se pudo descifrar el detalle del CUD: revisar DATOS_CLAVE_MAESTRA]';

const tieneCobertura = (p: PacienteCompleto) =>
  !!p.financiador && p.financiador.tipo !== TipoFinanciador.particular;

/** Datos del paciente para el listado (sin el detalle del CUD). */
function vista(p: PacienteCompleto, hoy: string) {
  const cudVencimiento = aFechaSolo(p.cudVencimiento);
  return {
    id: p.id,
    nombre: p.nombre,
    apellido: p.apellido,
    dni: p.dni,
    fechaNacimiento: aFechaSolo(p.fechaNacimiento),
    telefono: p.telefono,
    email: p.email,
    responsableNombre: p.responsableNombre,
    responsableTelefono: p.responsableTelefono,
    financiador: p.financiador,
    nroAfiliado: p.nroAfiliado,
    lugar: p.lugar,
    tieneCud: p.tieneCud,
    cudVencimiento,
    cudEmision: aFechaSolo(p.cudEmision),
    estadoCud: estadoCud(p.tieneCud, cudVencimiento, hoy),
    activo: p.activo,
    profesionales: p.profesionales.map((pp) => pp.profesional),
  };
}
export type PacienteVista = ReturnType<typeof vista>;

/**
 * Ficha: lo del listado, los avisos del CUD y, para los roles de
 * ROLES_VEN_DETALLE_CUD, el detalle descifrado. A los demás no les llega el campo.
 */
export type PacienteFicha = PacienteVista & {
  avisosCud: AvisoCudFicha[];
  puedeVerDetalleCud: boolean;
  cudDetalle?: string | null;
};

/** Filtro de búsqueda: cada palabra debe aparecer (sin importar tildes ni mayúsculas). */
export function filtroBusqueda(
  q: string | undefined,
): Prisma.PacienteWhereInput {
  const palabras = palabrasDeBusqueda(q);
  if (!palabras.length) return {};
  return { AND: palabras.map((p) => ({ busqueda: { contains: p } })) };
}

// ───────── Servicio ─────────

/**
 * Pacientes del centro. Admin y recepción ven y gestionan todos; un profesional
 * solo ve los pacientes que tiene asignados.
 */
@Injectable()
export class PacientesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cifrado: CifradoService,
  ) {}

  /** Fecha de hoy ("aaaa-mm-dd") en la zona horaria del centro. */
  private async hoy(centroId: string, ahora = new Date()): Promise<string> {
    const centro = await this.prisma.centro.findUniqueOrThrow({
      where: { id: centroId },
      select: { zonaHoraria: true },
    });
    return aLocal(ahora, centro.zonaHoraria).fecha;
  }

  async listar(
    centroId: string,
    quien: UsuarioAutenticado,
    dto: ListarPacientesDto,
  ): Promise<Pagina<PacienteVista>> {
    const db = this.prisma.paraCentro(centroId);
    const where: Prisma.PacienteWhereInput = {
      AND: [
        await this.alcance(db, quien),
        dto.incluirInactivos ? {} : { activo: true },
        dto.profesionalId
          ? { profesionales: { some: { profesionalId: dto.profesionalId } } }
          : {},
        dto.lugarId
          ? { lugarId: dto.lugarId === 'sin' ? null : dto.lugarId }
          : {},
        filtroBusqueda(dto.q),
      ],
    };
    const [items, total, hoy] = await Promise.all([
      db.paciente.findMany({
        where,
        include: INCLUDE,
        orderBy: [{ apellido: 'asc' }, { nombre: 'asc' }],
        skip: (dto.pagina - 1) * dto.porPagina,
        take: dto.porPagina,
      }),
      db.paciente.count({ where }),
      this.hoy(centroId),
    ]);
    return {
      items: items.map((p) => vista(p, hoy)),
      total,
      pagina: dto.pagina,
      porPagina: dto.porPagina,
    };
  }

  async obtener(
    centroId: string,
    id: string,
    quien: UsuarioAutenticado,
  ): Promise<PacienteFicha> {
    const db = this.prisma.paraCentro(centroId);
    const p = await db.paciente.findFirst({
      where: { AND: [{ id }, await this.alcance(db, quien)] },
      include: INCLUDE,
    });
    if (!p) throw new NotFoundException('Paciente no encontrado');
    const centro = await this.prisma.centro.findUniqueOrThrow({
      where: { id: centroId },
      select: { zonaHoraria: true },
    });
    const hoy = aLocal(new Date(), centro.zonaHoraria).fecha;
    const base = vista(p, hoy);

    // Turnos pendientes después del vencimiento (desde el día siguiente).
    let turnosDespues: { cantidad: number; primera: string | null } | undefined;
    if (p.tieneCud && base.cudVencimiento) {
      const desde = rangoDeFechas(
        base.cudVencimiento,
        base.cudVencimiento,
        centro.zonaHoraria,
      ).hasta;
      const filtro: Prisma.TurnoWhereInput = {
        pacienteId: p.id,
        inicio: { gte: desde },
        estadoAsistencia: EstadoAsistencia.pendiente,
      };
      const [cantidad, primero] = await Promise.all([
        db.turno.count({ where: filtro }),
        db.turno.findFirst({
          where: filtro,
          orderBy: { inicio: 'asc' },
          select: { inicio: true },
        }),
      ]);
      turnosDespues = {
        cantidad,
        primera: primero ? aLocal(primero.inicio, centro.zonaHoraria).fecha : null,
      };
    }

    const ficha: PacienteFicha = {
      ...base,
      avisosCud: avisosCud({
        tieneCud: p.tieneCud,
        vencimiento: base.cudVencimiento,
        tieneCobertura: tieneCobertura(p),
        hoy,
        turnosDespues,
      }),
      puedeVerDetalleCud: puedeVerDetalleCud(quien.rol),
    };
    if (ficha.puedeVerDetalleCud) {
      ficha.cudDetalle = p.cudDetalle
        ? ((await this.cifrado.descifrarDato(
            centroId,
            p.cudDetalle,
            contextoCud(p.id),
          )) ??
          (await this.cifrado.descifrarDato(
            centroId,
            p.cudDetalle,
            contextoCudAnterior(p.id),
          )) ??
          DETALLE_CUD_ILEGIBLE)
        : null;
    }
    return ficha;
  }

  /**
   * Carga o borra el detalle del CUD. Solo los roles de ROLES_VEN_DETALLE_CUD; un
   * profesional, solo de sus pacientes asignados. Se guarda cifrado.
   */
  async guardarDetalleCud(
    centroId: string,
    id: string,
    quien: UsuarioAutenticado,
    detalle: string | null,
  ): Promise<{ cudDetalle: string | null }> {
    if (!puedeVerDetalleCud(quien.rol)) {
      throw new ForbiddenException('Tu rol no puede cargar el detalle del CUD');
    }
    const db = this.prisma.paraCentro(centroId);
    const p = await db.paciente.findFirst({
      where: { AND: [{ id }, await this.alcance(db, quien)] },
      select: { id: true, tieneCud: true },
    });
    if (!p) throw new NotFoundException('Paciente no encontrado');
    if (!p.tieneCud && detalle) {
      throw new BadRequestException('detalle: el paciente no tiene CUD');
    }
    await db.paciente.update({
      where: { id },
      data: {
        cudDetalle: detalle
          ? await this.cifrado.cifrarDato(centroId, detalle, contextoCud(id))
          : null,
      },
    });
    return { cudDetalle: detalle };
  }

  async crear(centroId: string, dto: CrearPacienteDto) {
    const { profesionalIds = [], ...datos } = dto;
    const db = this.prisma.paraCentro(centroId);
    await this.validarProfesionales(db, profesionalIds);
    await this.validarFinanciador(db, datos.financiadorId);
    await this.validarLugar(db, datos.lugarId);
    const p = await db.$transaction(async (tx) => {
      const creado = await tx.paciente.create({
        data: sinCentro<Prisma.PacienteUncheckedCreateInput>({
          ...datos,
          busqueda: textoBusquedaPaciente(datos),
        }),
      });
      if (profesionalIds.length) {
        await tx.pacienteProfesional.createMany({
          data: profesionalIds.map((profesionalId) =>
            sinCentro<Prisma.PacienteProfesionalCreateManyInput>({
              pacienteId: creado.id,
              profesionalId,
            }),
          ),
        });
      }
      return tx.paciente.findUniqueOrThrow({
        where: { id: creado.id },
        include: INCLUDE,
      });
    });
    return vista(p, await this.hoy(centroId));
  }

  async actualizar(centroId: string, id: string, dto: ActualizarPacienteDto) {
    const db = this.prisma.paraCentro(centroId);
    const actual = await db.paciente.findUnique({ where: { id } });
    if (!actual) throw new NotFoundException('Paciente no encontrado');
    if (dto.financiadorId && dto.financiadorId !== actual.financiadorId) {
      await this.validarFinanciador(db, dto.financiadorId);
    }
    if (dto.lugarId && dto.lugarId !== actual.lugarId) {
      await this.validarLugar(db, dto.lugarId);
    }

    const datos: Prisma.PacienteUncheckedUpdateInput = {
      ...dto,
      busqueda: textoBusquedaPaciente({
        nombre: dto.nombre ?? actual.nombre,
        apellido: dto.apellido ?? actual.apellido,
        dni: dto.dni !== undefined ? dto.dni : actual.dni,
        telefono: dto.telefono !== undefined ? dto.telefono : actual.telefono,
      }),
    };
    const tieneCud = dto.tieneCud ?? actual.tieneCud;
    if (!tieneCud) {
      if (dto.cudVencimiento || dto.cudEmision) {
        throw new BadRequestException(MENSAJE_CUD);
      }
      // Sin CUD no quedan datos del certificado (lo exige también el CHECK de la base).
      datos.cudVencimiento = null;
      datos.cudEmision = null;
      datos.cudDetalle = null;
      datos.cudAvisado = null;
    } else {
      const vencimiento =
        dto.cudVencimiento !== undefined ? dto.cudVencimiento : actual.cudVencimiento;
      const emision =
        dto.cudEmision !== undefined ? dto.cudEmision : actual.cudEmision;
      if (!fechasCudEnOrden({ cudEmision: emision, cudVencimiento: vencimiento })) {
        throw new BadRequestException(MENSAJE_FECHAS_CUD);
      }
      // Vencimiento nuevo: los avisos de la campana vuelven a empezar.
      if ((vencimiento?.getTime() ?? null) !== (actual.cudVencimiento?.getTime() ?? null)) {
        datos.cudAvisado = null;
      }
    }
    const p = await db.paciente.update({
      where: { id },
      data: datos,
      include: INCLUDE,
    });
    return vista(p, await this.hoy(centroId));
  }

  /** Reemplaza la lista de profesionales que atienden al paciente. */
  async asignarProfesionales(
    centroId: string,
    id: string,
    profesionalIds: string[],
  ) {
    const db = this.prisma.paraCentro(centroId);
    const ids = [...new Set(profesionalIds)];
    if (!(await db.paciente.count({ where: { id } }))) {
      throw new NotFoundException('Paciente no encontrado');
    }
    await this.validarProfesionales(db, ids);
    await db.$transaction(async (tx) => {
      await tx.pacienteProfesional.deleteMany({
        where: { pacienteId: id, profesionalId: { notIn: ids } },
      });
      await tx.pacienteProfesional.createMany({
        data: ids.map((profesionalId) =>
          sinCentro<Prisma.PacienteProfesionalCreateManyInput>({
            pacienteId: id,
            profesionalId,
          }),
        ),
        skipDuplicates: true,
      });
    });
  }

  /** Para un profesional, restringe a sus pacientes; para admin y recepción, sin filtro. */
  private async alcance(
    db: ClienteDeCentro,
    quien: UsuarioAutenticado,
  ): Promise<Prisma.PacienteWhereInput> {
    if (quien.rol !== Rol.profesional) return {};
    const yo = await db.profesional.findFirst({
      where: { usuarioId: quien.usuarioId },
      select: { id: true },
    });
    if (!yo) return { id: { in: [] } };
    return { profesionales: { some: { profesionalId: yo.id } } };
  }

  private async validarFinanciador(
    db: ClienteDeCentro,
    id: string | null | undefined,
  ) {
    if (!id) return;
    if (!(await db.financiador.count({ where: { id, activo: true } }))) {
      throw new BadRequestException(
        'financiadorId: no existe o está dado de baja',
      );
    }
  }

  private async validarLugar(
    db: ClienteDeCentro,
    id: string | null | undefined,
  ) {
    if (!id) return;
    if (!(await db.sala.count({ where: { id, activa: true } }))) {
      throw new BadRequestException('lugarId: no existe o está dado de baja');
    }
  }

  private async validarProfesionales(db: ClienteDeCentro, ids: string[]) {
    if (!ids.length) return;
    const encontrados = await db.profesional.count({
      where: { id: { in: ids }, activo: true },
    });
    if (encontrados !== new Set(ids).size) {
      throw new BadRequestException(
        'profesionalIds: alguno no existe o está inactivo',
      );
    }
  }
}

// ───────── Controller ─────────

@ApiTags('pacientes')
@ApiBearerAuth()
@RequiereModulo(Modulo.pacientes)
@Controller('pacientes')
export class PacientesController {
  constructor(private readonly pacientes: PacientesService) {}

  @Get()
  @Roles(Rol.admin, Rol.recepcion, Rol.profesional)
  listar(
    @CentroActual() centroId: string,
    @UsuarioActual() quien: UsuarioAutenticado,
    @Query({ schema: listarPacientesSchema }) q: ListarPacientesDto,
  ) {
    return this.pacientes.listar(centroId, quien, q);
  }

  @Get(':id')
  @Roles(Rol.admin, Rol.recepcion, Rol.profesional)
  obtener(
    @CentroActual() centroId: string,
    @UsuarioActual() quien: UsuarioAutenticado,
    @Param('id', { schema: idParam }) id: string,
  ) {
    return this.pacientes.obtener(centroId, id, quien);
  }

  @Post()
  @Roles(Rol.admin, Rol.recepcion)
  @ApiBodyZod(crearPacienteSchema)
  crear(
    @CentroActual() centroId: string,
    @Body({ schema: crearPacienteSchema }) dto: CrearPacienteDto,
  ) {
    return this.pacientes.crear(centroId, dto);
  }

  @Patch(':id')
  @Roles(Rol.admin, Rol.recepcion)
  @ApiBodyZod(actualizarPacienteSchema)
  actualizar(
    @CentroActual() centroId: string,
    @Param('id', { schema: idParam }) id: string,
    @Body({ schema: actualizarPacienteSchema }) dto: ActualizarPacienteDto,
  ) {
    return this.pacientes.actualizar(centroId, id, dto);
  }

  @Put(':id/profesionales')
  @Roles(Rol.admin, Rol.recepcion)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiBodyZod(asignarProfesionalesSchema)
  async asignarProfesionales(
    @CentroActual() centroId: string,
    @Param('id', { schema: idParam }) id: string,
    @Body({ schema: asignarProfesionalesSchema })
    dto: z.infer<typeof asignarProfesionalesSchema>,
  ): Promise<void> {
    await this.pacientes.asignarProfesionales(centroId, id, dto.profesionalIds);
  }

  /** Detalle del CUD: el rol se controla en el servicio (ROLES_VEN_DETALLE_CUD). */
  @Put(':id/cud-detalle')
  @Roles(Rol.admin, Rol.recepcion, Rol.profesional)
  @ApiBodyZod(detalleCudSchema)
  guardarDetalleCud(
    @CentroActual() centroId: string,
    @UsuarioActual() quien: UsuarioAutenticado,
    @Param('id', { schema: idParam }) id: string,
    @Body({ schema: detalleCudSchema }) dto: DetalleCudDto,
  ) {
    return this.pacientes.guardarDetalleCud(centroId, id, quien, dto.detalle);
  }
}

@Module({
  controllers: [PacientesController],
  providers: [PacientesService, CifradoService, AvisosCudService],
  exports: [AvisosCudService],
})
export class PacientesModule {}
