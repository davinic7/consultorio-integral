import { Body, Controller, Get, Injectable, Patch } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { CentroActual, Roles } from '../auth/decoradores.js';
import { ApiBodyZod } from '../common/zod.js';
import { Rol } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

/**
 * Configuración del propio centro que maneja su administración (no el superadmin).
 * La tabla centros es global: se filtra por el id de la sesión a mano.
 */

const hora = z.number().int().min(0).max(24);

export const horarioAgendaSchema = z
  .object({ horaInicio: hora, horaFin: hora })
  .refine((d) => d.horaFin - d.horaInicio >= 2, {
    message: 'El horario visible tiene que abarcar al menos 2 horas',
    path: ['horaFin'],
  });
export type HorarioAgendaDto = z.infer<typeof horarioAgendaSchema>;

@Injectable()
export class ConfigCentroService {
  constructor(private readonly prisma: PrismaService) {}

  async horarioAgenda(centroId: string) {
    const c = await this.prisma.centro.findUniqueOrThrow({
      where: { id: centroId },
      select: { agendaHoraInicio: true, agendaHoraFin: true },
    });
    return { horaInicio: c.agendaHoraInicio, horaFin: c.agendaHoraFin };
  }

  async cambiarHorarioAgenda(centroId: string, dto: HorarioAgendaDto) {
    const c = await this.prisma.centro.update({
      where: { id: centroId },
      data: { agendaHoraInicio: dto.horaInicio, agendaHoraFin: dto.horaFin },
      select: { agendaHoraInicio: true, agendaHoraFin: true },
    });
    return { horaInicio: c.agendaHoraInicio, horaFin: c.agendaHoraFin };
  }
}

@ApiTags('centro')
@ApiBearerAuth()
@Controller('centro')
export class ConfigCentroController {
  constructor(private readonly config: ConfigCentroService) {}

  @Get('agenda')
  @Roles(Rol.admin, Rol.recepcion, Rol.profesional)
  horario(@CentroActual() centroId: string) {
    return this.config.horarioAgenda(centroId);
  }

  @Patch('agenda')
  @Roles(Rol.admin)
  @ApiBodyZod(horarioAgendaSchema)
  cambiar(
    @CentroActual() centroId: string,
    @Body({ schema: horarioAgendaSchema }) dto: HorarioAgendaDto,
  ) {
    return this.config.cambiarHorarioAgenda(centroId, dto);
  }
}
