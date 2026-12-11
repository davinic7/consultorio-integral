import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Injectable,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { CentroActual, Roles } from '../auth/decoradores.js';
import { idParam } from '../common/comunes.js';
import { horaTexto } from '../common/tiempo.js';
import { ApiBodyZod } from '../common/zod.js';
import { Modulo, Prisma, Rol } from '../generated/prisma/client.js';
import { RequiereModulo } from '../planes/planes.js';
import { sinCentro } from '../prisma/centro.js';
import { PrismaService } from '../prisma/prisma.service.js';

// ───────── Schemas ─────────

const franja = z.object({
  profesionalId: z.uuid(),
  salaId: z.uuid(),
  /** 1 = lunes … 7 = domingo. */
  diaSemana: z.number().int().min(1).max(7),
  desde: horaTexto,
  hasta: horaTexto,
});

export const crearHorarioSchema = franja.refine((d) => d.desde < d.hasta, {
  message: 'la hora de fin tiene que ser posterior a la de inicio',
  path: ['hasta'],
});
export type CrearHorarioDto = z.infer<typeof crearHorarioSchema>;

export const actualizarHorarioSchema = franja
  .partial()
  .refine((d) => Object.keys(d).length > 0, 'sin cambios');
export type ActualizarHorarioDto = z.infer<typeof actualizarHorarioSchema>;

const listarHorariosSchema = z.object({ profesionalId: z.uuid().optional() });

const SELECT_HORARIO = {
  id: true,
  profesionalId: true,
  diaSemana: true,
  desde: true,
  hasta: true,
  sala: { select: { id: true, nombre: true, direccion: true, activa: true } },
} satisfies Prisma.HorarioAtencionSelect;

// ───────── Servicio ─────────

/**
 * Horario semanal de cada profesional: qué día y en qué franja atiende en cada
 * sala o lugar. No reserva nada: la agenda lo usa para sugerir el lugar del turno.
 */
@Injectable()
export class HorariosService {
  constructor(private readonly prisma: PrismaService) {}

  listar(centroId: string, profesionalId?: string) {
    return this.prisma.paraCentro(centroId).horarioAtencion.findMany({
      where: profesionalId ? { profesionalId } : {},
      select: SELECT_HORARIO,
      orderBy: [
        { profesionalId: 'asc' },
        { diaSemana: 'asc' },
        { desde: 'asc' },
      ],
    });
  }

  async crear(centroId: string, dto: CrearHorarioDto) {
    await this.validar(centroId, dto);
    return this.prisma.paraCentro(centroId).horarioAtencion.create({
      data: sinCentro<Prisma.HorarioAtencionUncheckedCreateInput>(dto),
      select: SELECT_HORARIO,
    });
  }

  async actualizar(centroId: string, id: string, dto: ActualizarHorarioDto) {
    const db = this.prisma.paraCentro(centroId);
    const actual = await db.horarioAtencion.findUnique({
      where: { id },
      select: {
        profesionalId: true,
        salaId: true,
        diaSemana: true,
        desde: true,
        hasta: true,
      },
    });
    if (!actual) throw new NotFoundException('Horario no encontrado');
    const nuevo = { ...actual, ...dto };
    if (nuevo.desde >= nuevo.hasta)
      throw new BadRequestException(
        'La hora de fin tiene que ser posterior a la de inicio.',
      );
    await this.validar(centroId, nuevo, id);
    return db.horarioAtencion.update({
      where: { id },
      data: dto,
      select: SELECT_HORARIO,
    });
  }

  async borrar(centroId: string, id: string): Promise<void> {
    const { count } = await this.prisma
      .paraCentro(centroId)
      .horarioAtencion.deleteMany({ where: { id } });
    if (count === 0) throw new NotFoundException('Horario no encontrado');
  }

  /** El profesional y la sala son del centro, la sala está activa y no se pisa con otra franja. */
  private async validar(
    centroId: string,
    h: CrearHorarioDto,
    exceptoId?: string,
  ): Promise<void> {
    const db = this.prisma.paraCentro(centroId);
    const [profesional, sala] = await Promise.all([
      db.profesional.findUnique({
        where: { id: h.profesionalId },
        select: { id: true },
      }),
      db.sala.findUnique({ where: { id: h.salaId }, select: { activa: true } }),
    ]);
    if (!profesional) throw new NotFoundException('Profesional no encontrado');
    if (!sala) throw new NotFoundException('Lugar no encontrado');
    if (!sala.activa)
      throw new BadRequestException('Ese lugar está dado de baja.');
    const pisada = await db.horarioAtencion.findFirst({
      where: {
        profesionalId: h.profesionalId,
        diaSemana: h.diaSemana,
        desde: { lt: h.hasta },
        hasta: { gt: h.desde },
        ...(exceptoId ? { id: { not: exceptoId } } : {}),
      },
      select: { desde: true, hasta: true, sala: { select: { nombre: true } } },
    });
    if (pisada)
      throw new ConflictException(
        `Se superpone con ${pisada.desde} a ${pisada.hasta} en ${pisada.sala.nombre}.`,
      );
  }
}

// ───────── Controller ─────────

/** Horario semanal: lo ven todos; lo arman el admin y recepción (si el plan incluye salas). */
@ApiTags('salas')
@ApiBearerAuth()
@Controller('horarios')
export class HorariosController {
  constructor(private readonly horarios: HorariosService) {}

  @Get()
  @Roles(Rol.admin, Rol.recepcion, Rol.profesional)
  listar(
    @CentroActual() centroId: string,
    @Query({ schema: listarHorariosSchema })
    q: z.infer<typeof listarHorariosSchema>,
  ) {
    return this.horarios.listar(centroId, q.profesionalId);
  }

  @Post()
  @Roles(Rol.admin, Rol.recepcion)
  @RequiereModulo(Modulo.salas)
  @ApiBodyZod(crearHorarioSchema)
  crear(
    @CentroActual() centroId: string,
    @Body({ schema: crearHorarioSchema }) dto: CrearHorarioDto,
  ) {
    return this.horarios.crear(centroId, dto);
  }

  @Patch(':id')
  @Roles(Rol.admin, Rol.recepcion)
  @RequiereModulo(Modulo.salas)
  @ApiBodyZod(actualizarHorarioSchema)
  actualizar(
    @CentroActual() centroId: string,
    @Param('id', { schema: idParam }) id: string,
    @Body({ schema: actualizarHorarioSchema }) dto: ActualizarHorarioDto,
  ) {
    return this.horarios.actualizar(centroId, id, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @Roles(Rol.admin, Rol.recepcion)
  @RequiereModulo(Modulo.salas)
  borrar(
    @CentroActual() centroId: string,
    @Param('id', { schema: idParam }) id: string,
  ) {
    return this.horarios.borrar(centroId, id);
  }
}
