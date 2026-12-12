import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Post,
  Put,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';
import type { UsuarioAutenticado } from '../auth/auth.types.js';
import { CentroActual, Roles, UsuarioActual } from '../auth/decoradores.js';
import { idParam } from '../common/comunes.js';
import { horaTexto } from '../common/tiempo.js';
import { Prisma, Rol } from '../generated/prisma/client.js';
import { sinCentro } from '../prisma/centro.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  EnvioPushService,
  TransportePush,
  TransportePushFetch,
} from './envio.js';
import { avisoDePrueba, nombreDispositivo } from './mensajes.js';
import {
  AvisosProgramadosService,
  MAX_MINUTOS_ANTES,
  PREFERENCIAS_POR_DEFECTO,
} from './programados.js';
import { endpointPermitido } from './web-push.js';

const base64url = (min: number, max: number) =>
  z
    .string()
    .regex(/^[A-Za-z0-9_-]+={0,2}$/, 'base64url')
    .min(min)
    .max(max);

const suscripcionSchema = z.object({
  endpoint: z
    .string()
    .max(1000)
    .refine(endpointPermitido, 'servicio de avisos no reconocido'),
  keys: z.object({
    // 65 bytes en base64url: 87 caracteres (88 con relleno).
    p256dh: base64url(86, 90),
    // 16 bytes: 22 caracteres (24 con relleno).
    auth: base64url(22, 24),
  }),
});
type SuscripcionDto = z.infer<typeof suscripcionSchema>;

const bajaSchema = z.object({ endpoint: z.string().max(1000) });

const preferenciasSchema = z.object({
  proximaConsulta: z.boolean(),
  minutosAntes: z.number().int().min(5).max(MAX_MINUTOS_ANTES),
  resumenDelDia: z.boolean(),
  horaResumen: horaTexto,
  avisosCampana: z.boolean(),
  mostrarNombre: z.boolean(),
});
type PreferenciasDto = z.infer<typeof preferenciasSchema>;

const SELECT_PREFERENCIAS = {
  proximaConsulta: true,
  minutosAntes: true,
  resumenDelDia: true,
  horaResumen: true,
  avisosCampana: true,
  mostrarNombre: true,
} as const;

/** Hasta cuántos equipos por persona (el más viejo se quita al pasarse). */
const MAX_EQUIPOS = 10;

@Injectable()
export class NotificacionesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly envio: EnvioPushService,
  ) {}

  async estado(usuarioId: string) {
    const equipos = await this.prisma.suscripcionPush.findMany({
      where: { usuarioId },
      orderBy: { creadaEn: 'desc' },
      select: {
        id: true,
        dispositivo: true,
        creadaEn: true,
        ultimoEnvio: true,
      },
    });
    return { clavePublica: this.envio.clavePublica(), equipos };
  }

  /**
   * Guarda (o renueva) la suscripción de este equipo. Si la dirección era de otra
   * cuenta (otra persona usó este celular antes), pasa a ser de quien la registra:
   * un equipo recibe los avisos de una sola cuenta.
   */
  async suscribir(
    usuarioId: string,
    dto: SuscripcionDto,
    userAgent: string | undefined,
  ): Promise<{ id: string }> {
    const datos = {
      usuarioId,
      p256dh: dto.keys.p256dh.replace(/=+$/, ''),
      auth: dto.keys.auth.replace(/=+$/, ''),
      fallas: 0,
    };
    const dispositivo = nombreDispositivo(userAgent)?.slice(0, 60);
    const s = await this.prisma.suscripcionPush.upsert({
      where: { endpoint: dto.endpoint },
      create: { endpoint: dto.endpoint, ...datos, dispositivo },
      update: { ...datos, ...(dispositivo ? { dispositivo } : {}) },
      select: { id: true },
    });
    const sobrantes = await this.prisma.suscripcionPush.findMany({
      where: { usuarioId },
      orderBy: { creadaEn: 'desc' },
      skip: MAX_EQUIPOS,
      select: { id: true },
    });
    if (sobrantes.length) {
      await this.prisma.suscripcionPush.deleteMany({
        where: { id: { in: sobrantes.map((x) => x.id) } },
      });
    }
    return s;
  }

  /** Baja de este equipo (al desactivar o al cerrar sesión). */
  async bajaPorEndpoint(usuarioId: string, endpoint: string): Promise<void> {
    await this.prisma.suscripcionPush.deleteMany({
      where: { usuarioId, endpoint },
    });
  }

  /** Quita otro equipo de la lista (por ejemplo, un celular perdido). */
  async quitarEquipo(usuarioId: string, id: string): Promise<void> {
    const { count } = await this.prisma.suscripcionPush.deleteMany({
      where: { id, usuarioId },
    });
    if (!count) throw new NotFoundException('Equipo no encontrado');
  }

  async preferencias(centroId: string, usuarioId: string) {
    const db = this.prisma.paraCentro(centroId);
    const [fila, ficha] = await Promise.all([
      db.preferenciaAvisos.findUnique({
        where: { centroId_usuarioId: { centroId, usuarioId } },
        select: SELECT_PREFERENCIAS,
      }),
      db.profesional.count({ where: { usuarioId, activo: true } }),
    ]);
    return {
      ...(fila ?? PREFERENCIAS_POR_DEFECTO),
      // Los avisos de consultas son para quien atiende (tiene ficha de profesional).
      atiende: ficha > 0,
    };
  }

  async guardarPreferencias(
    centroId: string,
    usuarioId: string,
    dto: PreferenciasDto,
  ) {
    const db = this.prisma.paraCentro(centroId);
    await db.preferenciaAvisos.upsert({
      where: { centroId_usuarioId: { centroId, usuarioId } },
      create: sinCentro<Prisma.PreferenciaAvisosUncheckedCreateInput>({
        usuarioId,
        ...dto,
      }),
      update: dto,
    });
    return this.preferencias(centroId, usuarioId);
  }

  async prueba(usuarioId: string): Promise<{ enviados: number }> {
    const equipos = await this.prisma.suscripcionPush.count({
      where: { usuarioId },
    });
    if (!equipos) {
      throw new BadRequestException(
        'Todavía no activaste los avisos en ningún equipo',
      );
    }
    const enviados = await this.envio.enviarAUsuario(
      usuarioId,
      avisoDePrueba(),
      {
        ttlSeg: 600,
      },
    );
    return { enviados };
  }
}

/** Avisos al celular de la persona logueada (decisiones.md §31). */
@ApiTags('notificaciones')
@ApiBearerAuth()
@Roles(Rol.admin, Rol.recepcion, Rol.profesional)
@Controller('notificaciones')
export class NotificacionesController {
  constructor(private readonly servicio: NotificacionesService) {}

  @Get()
  estado(@UsuarioActual() quien: UsuarioAutenticado) {
    return this.servicio.estado(quien.usuarioId);
  }

  @Post('suscripciones')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  suscribir(
    @UsuarioActual() quien: UsuarioAutenticado,
    @Body({ schema: suscripcionSchema }) dto: SuscripcionDto,
    @Headers('user-agent') userAgent?: string,
  ) {
    return this.servicio.suscribir(quien.usuarioId, dto, userAgent);
  }

  @Post('suscripciones/baja')
  @HttpCode(HttpStatus.NO_CONTENT)
  async baja(
    @UsuarioActual() quien: UsuarioAutenticado,
    @Body({ schema: bajaSchema }) dto: z.infer<typeof bajaSchema>,
  ): Promise<void> {
    await this.servicio.bajaPorEndpoint(quien.usuarioId, dto.endpoint);
  }

  @Delete('suscripciones/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async quitar(
    @UsuarioActual() quien: UsuarioAutenticado,
    @Param('id', { schema: idParam }) id: string,
  ): Promise<void> {
    await this.servicio.quitarEquipo(quien.usuarioId, id);
  }

  @Get('preferencias')
  preferencias(
    @CentroActual() centroId: string,
    @UsuarioActual() quien: UsuarioAutenticado,
  ) {
    return this.servicio.preferencias(centroId, quien.usuarioId);
  }

  @Put('preferencias')
  guardar(
    @CentroActual() centroId: string,
    @UsuarioActual() quien: UsuarioAutenticado,
    @Body({ schema: preferenciasSchema }) dto: PreferenciasDto,
  ) {
    return this.servicio.guardarPreferencias(centroId, quien.usuarioId, dto);
  }

  @Post('prueba')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  prueba(@UsuarioActual() quien: UsuarioAutenticado) {
    return this.servicio.prueba(quien.usuarioId);
  }
}

@Module({
  controllers: [NotificacionesController],
  providers: [
    NotificacionesService,
    EnvioPushService,
    AvisosProgramadosService,
    { provide: TransportePush, useClass: TransportePushFetch },
  ],
  exports: [AvisosProgramadosService, EnvioPushService],
})
export class NotificacionesModule {}
