import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import type { UsuarioAutenticado } from '../auth/auth.types.js';
import { CentroActual, Roles, UsuarioActual } from '../auth/decoradores.js';
import {
  boolQuery,
  idParam,
  textoObligatorio,
  textoOpcional,
} from '../common/comunes.js';
import { hashPassword } from '../auth/password.js';
import { ApiBodyZod, email, passwordNueva } from '../common/zod.js';
import { Prisma, Rol, type Profesional } from '../generated/prisma/client.js';
import { sinCentro } from '../prisma/centro.js';
import { LimitesPlan } from '../planes/planes.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  ReglaFaltazoController,
  ReglaFaltazoService,
} from './faltazo-regla.js';

// ───────── Schemas ─────────

export const crearProfesionalSchema = z.object({
  nombre: textoObligatorio(80),
  apellido: textoObligatorio(80),
  disciplina: textoObligatorio(80),
  matricula: textoOpcional(40),
  /** Usuario del centro con el que inicia sesión (opcional). */
  usuarioId: z.uuid().nullable().optional(),
});

/**
 * Alta en un solo paso: además de vincular una cuenta que ya existe (usuarioId),
 * se le puede crear la suya (cuenta). Con cuenta, la persona queda en el centro con
 * rol profesional y la ficha vinculada, sin pasar antes por Usuarios.
 */
export const altaProfesionalSchema = crearProfesionalSchema
  .extend({
    cuenta: z
      .object({
        email,
        /** Obligatoria si el email todavía no tiene cuenta; se ignora si ya existe. */
        password: passwordNueva.optional(),
      })
      .optional(),
  })
  .refine((d) => !(d.cuenta && d.usuarioId), {
    message: 'indicá usuarioId o cuenta, no los dos',
    path: ['cuenta'],
  });
export type CrearProfesionalDto = z.infer<typeof altaProfesionalSchema>;

export const actualizarProfesionalSchema = crearProfesionalSchema
  .extend({ activo: z.boolean().optional() })
  .partial()
  .refine((d) => Object.keys(d).length > 0, 'sin cambios');
export type ActualizarProfesionalDto = z.infer<
  typeof actualizarProfesionalSchema
>;

const listarSchema = z.object({ incluirInactivos: boolQuery.optional() });

export interface ProfesionalVista {
  id: string;
  nombre: string;
  apellido: string;
  disciplina: string;
  matricula: string | null;
  usuarioId: string | null;
  activo: boolean;
  /** Regla de faltazo: si está activa y la tolerancia (para preguntar al marcar). */
  faltazo: { activo: boolean; toleranciaHoras: number };
}

// ───────── Servicio ─────────

@Injectable()
export class ProfesionalesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly limites: LimitesPlan,
  ) {}

  async listar(
    centroId: string,
    quien: UsuarioAutenticado,
    incluirInactivos = false,
  ) {
    const lista = await this.prisma.paraCentro(centroId).profesional.findMany({
      where: incluirInactivos ? {} : { activo: true },
      orderBy: [{ apellido: 'asc' }, { nombre: 'asc' }],
    });
    return lista.map((p) => vista(p));
  }

  async obtener(centroId: string, id: string, quien: UsuarioAutenticado) {
    const p = await this.prisma
      .paraCentro(centroId)
      .profesional.findUnique({ where: { id } });
    if (!p) throw new NotFoundException('Profesional no encontrado');
    return vista(p);
  }

  async crear(
    centroId: string,
    dto: CrearProfesionalDto,
    quien: UsuarioAutenticado,
  ) {
    if (dto.cuenta) return this.crearConCuenta(centroId, dto, dto.cuenta);
    if (dto.usuarioId) await this.validarUsuario(centroId, dto.usuarioId);
    // Nace activo: cuenta para el límite del plan.
    await this.limites.exigirLugar(centroId, 'profesionales');
    const { cuenta: _sinCuenta, ...datos } = dto;
    const p = await this.prisma.paraCentro(centroId).profesional.create({
      data: sinCentro<Prisma.ProfesionalUncheckedCreateInput>(datos),
    });
    return vista(p);
  }

  async actualizar(
    centroId: string,
    id: string,
    dto: ActualizarProfesionalDto,
    quien: UsuarioAutenticado,
  ) {
    if (dto.usuarioId) await this.validarUsuario(centroId, dto.usuarioId);
    if (dto.activo === true) {
      const actual = await this.prisma
        .paraCentro(centroId)
        .profesional.findUnique({ where: { id }, select: { activo: true } });
      if (actual && !actual.activo)
        await this.limites.exigirLugar(centroId, 'profesionales');
    }
    const p = await this.prisma.paraCentro(centroId).profesional.update({
      where: { id },
      data: dto,
    });
    return vista(p);
  }

  /**
   * Ficha y cuenta en una transacción. Si el email ya tiene cuenta (por ejemplo,
   * trabaja en otro centro), se reutiliza sin tocar su nombre ni su contraseña. Si ya
   * es parte del centro, tiene que estar activo y con rol profesional o administración.
   */
  private async crearConCuenta(
    centroId: string,
    { cuenta: _cuenta, usuarioId: _sinUsar, ...datos }: CrearProfesionalDto,
    { email, password }: NonNullable<CrearProfesionalDto['cuenta']>,
  ) {
    const db = this.prisma.paraCentro(centroId);
    // El plan se lee antes de abrir la transacción (ver LimitesPlan.exigirLugar).
    const plan = await this.limites.limitesDe(centroId);
    const p = await db.$transaction(async (tx) => {
      let usuario = await tx.usuario.findUnique({ where: { email } });
      if (!usuario) {
        if (!password) {
          throw new BadRequestException(
            'cuenta.password: obligatoria para una cuenta nueva',
          );
        }
        usuario = await tx.usuario.create({
          data: {
            email,
            nombre: `${datos.nombre} ${datos.apellido}`,
            passwordHash: await hashPassword(password),
          },
        });
      }
      const miembro = await tx.miembro.findFirst({
        where: { usuarioId: usuario.id },
      });
      if (!miembro) {
        await this.limites.exigirLugar(centroId, 'usuarios', tx, plan);
        await tx.miembro.create({
          data: sinCentro<Prisma.MiembroUncheckedCreateInput>({
            usuarioId: usuario.id,
            rol: Rol.profesional,
          }),
        });
      } else if (!miembro.activo) {
        throw new ConflictException(
          'Esa persona está dada de baja en el centro: reactivala en Usuarios',
        );
      } else if (miembro.rol !== Rol.profesional && miembro.rol !== Rol.admin) {
        throw new ConflictException(
          'Esa persona ya está en el centro con otro rol: cambiáselo en Usuarios',
        );
      }
      const ficha = await tx.profesional.findFirst({
        where: { usuarioId: usuario.id },
        select: { id: true },
      });
      if (ficha) {
        throw new ConflictException(
          'Esa cuenta ya tiene su ficha de profesional',
        );
      }
      await this.limites.exigirLugar(centroId, 'profesionales', tx, plan);
      return tx.profesional.create({
        data: sinCentro<Prisma.ProfesionalUncheckedCreateInput>({
          ...datos,
          usuarioId: usuario.id,
        }),
      });
    });
    return vista(p);
  }

  /**
   * El usuario a vincular tiene que ser miembro activo del centro con rol profesional
   * o administración (un profesional que trabaja solo administra su propio espacio).
   */
  private async validarUsuario(centroId: string, usuarioId: string) {
    const miembro = await this.prisma
      .paraCentro(centroId)
      .miembro.findFirst({ where: { usuarioId, activo: true } });
    if (!miembro)
      throw new BadRequestException(
        'usuarioId: no es miembro activo de este centro',
      );
    if (miembro.rol !== Rol.profesional && miembro.rol !== Rol.admin) {
      throw new BadRequestException(
        'usuarioId: el usuario tiene que tener rol profesional o administración',
      );
    }
  }
}

function vista(p: Profesional): ProfesionalVista {
  return {
    id: p.id,
    nombre: p.nombre,
    apellido: p.apellido,
    disciplina: p.disciplina,
    matricula: p.matricula,
    usuarioId: p.usuarioId,
    activo: p.activo,
    faltazo: {
      activo: p.faltazoActivo,
      toleranciaHoras: p.faltazoToleranciaHoras,
    },
  };
}

// ───────── Controller ─────────

@ApiTags('profesionales')
@ApiBearerAuth()
@Controller('profesionales')
export class ProfesionalesController {
  constructor(private readonly profesionales: ProfesionalesService) {}

  @Get()
  @Roles(Rol.admin, Rol.recepcion, Rol.profesional)
  listar(
    @CentroActual() centroId: string,
    @UsuarioActual() quien: UsuarioAutenticado,
    @Query({ schema: listarSchema }) q: z.infer<typeof listarSchema>,
  ) {
    return this.profesionales.listar(centroId, quien, q.incluirInactivos);
  }

  @Get(':id')
  @Roles(Rol.admin, Rol.recepcion, Rol.profesional)
  obtener(
    @CentroActual() centroId: string,
    @UsuarioActual() quien: UsuarioAutenticado,
    @Param('id', { schema: idParam }) id: string,
  ) {
    return this.profesionales.obtener(centroId, id, quien);
  }

  @Post()
  @Roles(Rol.admin)
  @ApiBodyZod(altaProfesionalSchema)
  crear(
    @CentroActual() centroId: string,
    @UsuarioActual() quien: UsuarioAutenticado,
    @Body({ schema: altaProfesionalSchema }) dto: CrearProfesionalDto,
  ) {
    return this.profesionales.crear(centroId, dto, quien);
  }

  @Patch(':id')
  @Roles(Rol.admin)
  @ApiBodyZod(actualizarProfesionalSchema)
  actualizar(
    @CentroActual() centroId: string,
    @UsuarioActual() quien: UsuarioAutenticado,
    @Param('id', { schema: idParam }) id: string,
    @Body({ schema: actualizarProfesionalSchema })
    dto: ActualizarProfesionalDto,
  ) {
    return this.profesionales.actualizar(centroId, id, dto, quien);
  }
}

@Module({
  controllers: [ProfesionalesController, ReglaFaltazoController],
  providers: [ProfesionalesService, ReglaFaltazoService],
  exports: [ProfesionalesService],
})
export class ProfesionalesModule {}
