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
import { Modulo, Prisma, Rol } from '../generated/prisma/client.js';
import { CifradoService } from '../notas/cifrado.js';
import { sinCentro, type ClienteDeCentro } from '../prisma/centro.js';
import { PrismaService } from '../prisma/prisma.service.js';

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
  tieneCud: z.boolean().optional(),
  cudVencimiento: fechaSolo.nullable().optional(),
  /** Qué discapacidad acredita el CUD (dato de salud: se guarda cifrado). */
  cudDiscapacidad: textoOpcional(500),
};

const SOLO_CON_CUD =
  'cudVencimiento y cudDiscapacidad: solo si el paciente tiene CUD';

/** Con "tiene CUD" en falso no puede venir vencimiento ni discapacidad. */
const cudCoherente = (d: {
  tieneCud?: boolean;
  cudVencimiento?: Date | null;
  cudDiscapacidad?: string | null;
}) => !(d.tieneCud === false && (d.cudVencimiento || d.cudDiscapacidad));

export const crearPacienteSchema = z
  .object({
    ...camposPaciente,
    profesionalIds: z.array(z.uuid()).max(20).optional(),
  })
  .refine(
    (d) => !((d.cudVencimiento || d.cudDiscapacidad) && !d.tieneCud),
    SOLO_CON_CUD,
  );
export type CrearPacienteDto = z.infer<typeof crearPacienteSchema>;

export const actualizarPacienteSchema = z
  .object({ ...camposPaciente, activo: z.boolean().optional() })
  .partial()
  .refine((d) => Object.keys(d).length > 0, 'sin cambios')
  .refine(cudCoherente, SOLO_CON_CUD);
export type ActualizarPacienteDto = z.infer<typeof actualizarPacienteSchema>;

export const asignarProfesionalesSchema = z.object({
  profesionalIds: z.array(z.uuid()).max(20),
});

export const listarPacientesSchema = listadoSchema.extend({
  profesionalId: z.uuid().optional(),
});
export type ListarPacientesDto = z.infer<typeof listarPacientesSchema>;

const INCLUDE = {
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

/**
 * Roles que ven y cargan qué discapacidad acredita el CUD (dato de salud). Los
 * profesionales, solo de sus pacientes asignados. Recepción ve "tiene CUD" y el
 * vencimiento. Para abrirlo a recepción: sumarla acá y en el frontend
 * (core/auth/roles.ts, VEN_DISCAPACIDAD).
 */
export const ROLES_VEN_DISCAPACIDAD: readonly Rol[] = [
  Rol.admin,
  Rol.profesional,
];

export const veDiscapacidad = (rol: Rol | null) =>
  rol !== null && ROLES_VEN_DISCAPACIDAD.includes(rol);

/** Contexto del cifrado: el texto solo se descifra para ese paciente. */
const TEXTO_ILEGIBLE_DATO =
  '[No se pudo descifrar: revisar DATOS_CLAVE_MAESTRA]';

const contextoDiscapacidad = (pacienteId: string) =>
  `cud_discapacidad|${pacienteId}`;

/**
 * @param discapacidad texto ya descifrado; undefined si quien pide no lo puede ver
 *   (entonces el campo no viaja).
 */
function vista(p: PacienteCompleto, discapacidad?: string | null) {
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
    tieneCud: p.tieneCud,
    cudVencimiento: aFechaSolo(p.cudVencimiento),
    ...(discapacidad !== undefined ? { cudDiscapacidad: discapacidad } : {}),
    activo: p.activo,
    profesionales: p.profesionales.map((pp) => pp.profesional),
  };
}
export type PacienteVista = ReturnType<typeof vista>;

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
        filtroBusqueda(dto.q),
      ],
    };
    const [items, total] = await Promise.all([
      db.paciente.findMany({
        where,
        include: INCLUDE,
        orderBy: [{ apellido: 'asc' }, { nombre: 'asc' }],
        skip: (dto.pagina - 1) * dto.porPagina,
        take: dto.porPagina,
      }),
      db.paciente.count({ where }),
    ]);
    return {
      items: items.map((p) => vista(p)),
      total,
      pagina: dto.pagina,
      porPagina: dto.porPagina,
    };
  }

  async obtener(centroId: string, id: string, quien: UsuarioAutenticado) {
    const db = this.prisma.paraCentro(centroId);
    const p = await db.paciente.findFirst({
      where: { AND: [{ id }, await this.alcance(db, quien)] },
      include: INCLUDE,
    });
    if (!p) throw new NotFoundException('Paciente no encontrado');
    return vista(
      p,
      veDiscapacidad(quien.rol)
        ? await this.leerDiscapacidad(centroId, p)
        : undefined,
    );
  }

  async crear(
    centroId: string,
    quien: UsuarioAutenticado,
    dto: CrearPacienteDto,
  ) {
    const { profesionalIds = [], cudDiscapacidad, ...datos } = dto;
    this.exigirPermisoDiscapacidad(quien, cudDiscapacidad);
    const db = this.prisma.paraCentro(centroId);
    await this.validarProfesionales(db, profesionalIds);
    await this.validarFinanciador(db, datos.financiadorId);
    const p = await db.$transaction(async (tx) => {
      const creado = await tx.paciente.create({
        data: sinCentro<Prisma.PacienteUncheckedCreateInput>({
          ...datos,
          busqueda: textoBusquedaPaciente(datos),
        }),
      });
      // El cifrado va atado al id del paciente: se guarda después de crearlo.
      if (cudDiscapacidad) {
        await tx.paciente.update({
          where: { id: creado.id },
          data: {
            cudDiscapacidad: await this.cifrado.cifrarDato(
              centroId,
              cudDiscapacidad,
              contextoDiscapacidad(creado.id),
            ),
          },
        });
      }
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
    return vista(
      p,
      veDiscapacidad(quien.rol) ? (cudDiscapacidad ?? null) : undefined,
    );
  }

  async actualizar(
    centroId: string,
    quien: UsuarioAutenticado,
    id: string,
    dto: ActualizarPacienteDto,
  ) {
    const { cudDiscapacidad, ...cambios } = dto;
    this.exigirPermisoDiscapacidad(quien, cudDiscapacidad);
    const db = this.prisma.paraCentro(centroId);
    const actual = await db.paciente.findUnique({ where: { id } });
    if (!actual) throw new NotFoundException('Paciente no encontrado');
    if (dto.financiadorId && dto.financiadorId !== actual.financiadorId) {
      await this.validarFinanciador(db, dto.financiadorId);
    }

    const datos: Prisma.PacienteUncheckedUpdateInput = {
      ...cambios,
      busqueda: textoBusquedaPaciente({
        nombre: dto.nombre ?? actual.nombre,
        apellido: dto.apellido ?? actual.apellido,
        dni: dto.dni !== undefined ? dto.dni : actual.dni,
        telefono: dto.telefono !== undefined ? dto.telefono : actual.telefono,
      }),
    };
    const tieneCud = dto.tieneCud ?? actual.tieneCud;
    if (!tieneCud) {
      if (dto.cudVencimiento || cudDiscapacidad) {
        throw new BadRequestException(SOLO_CON_CUD);
      }
      // Sin CUD no quedan ni el vencimiento ni la discapacidad.
      datos.cudVencimiento = null;
      datos.cudDiscapacidad = null;
    } else if (cudDiscapacidad !== undefined) {
      datos.cudDiscapacidad = cudDiscapacidad
        ? await this.cifrado.cifrarDato(
            centroId,
            cudDiscapacidad,
            contextoDiscapacidad(id),
          )
        : null;
    }
    const p = await db.paciente.update({
      where: { id },
      data: datos,
      include: INCLUDE,
    });
    if (!veDiscapacidad(quien.rol)) return vista(p);
    return vista(
      p,
      cudDiscapacidad !== undefined && tieneCud
        ? cudDiscapacidad
        : await this.leerDiscapacidad(centroId, p),
    );
  }

  private async leerDiscapacidad(
    centroId: string,
    p: { id: string; cudDiscapacidad: string | null },
  ): Promise<string | null> {
    if (!p.cudDiscapacidad) return null;
    return (
      (await this.cifrado.descifrarDato(
        centroId,
        p.cudDiscapacidad,
        contextoDiscapacidad(p.id),
      )) ?? TEXTO_ILEGIBLE_DATO
    );
  }

  /** Quien no ve la discapacidad tampoco la carga (la API bloquea, no solo la pantalla). */
  private exigirPermisoDiscapacidad(
    quien: UsuarioAutenticado,
    cudDiscapacidad: string | null | undefined,
  ) {
    if (cudDiscapacidad !== undefined && !veDiscapacidad(quien.rol)) {
      throw new ForbiddenException('No podés cargar la discapacidad del CUD');
    }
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
    @UsuarioActual() quien: UsuarioAutenticado,
    @Body({ schema: crearPacienteSchema }) dto: CrearPacienteDto,
  ) {
    return this.pacientes.crear(centroId, quien, dto);
  }

  @Patch(':id')
  @Roles(Rol.admin, Rol.recepcion)
  @ApiBodyZod(actualizarPacienteSchema)
  actualizar(
    @CentroActual() centroId: string,
    @UsuarioActual() quien: UsuarioAutenticado,
    @Param('id', { schema: idParam }) id: string,
    @Body({ schema: actualizarPacienteSchema }) dto: ActualizarPacienteDto,
  ) {
    return this.pacientes.actualizar(centroId, quien, id, dto);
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
}

@Module({
  controllers: [PacientesController],
  providers: [PacientesService, CifradoService],
})
export class PacientesModule {}
