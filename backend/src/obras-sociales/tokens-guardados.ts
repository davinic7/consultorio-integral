import {
  BadRequestException,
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
  Put,
  Req,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { z } from 'zod';
import type { UsuarioAutenticado } from '../auth/auth.types.js';
import { CentroActual, Roles, UsuarioActual } from '../auth/decoradores.js';
import { aFechaSolo, idParam } from '../common/comunes.js';
import { leerCuerpo } from '../common/cuerpo-crudo.js';
import { ApiBodyZod } from '../common/zod.js';
import { Modulo, Prisma, Rol } from '../generated/prisma/client.js';
import { RequiereModulo } from '../planes/planes.js';
import { sinCentro } from '../prisma/centro.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { FotosCargaService, MAX_FOTO, muyGrande } from './fotos.js';

/** Fecha y hora con zona (ISO 8601), como la manda el navegador. */
export const instanteCaptura = z.iso
  .datetime({ offset: true })
  .transform((v) => new Date(v));

const soloDigitos = (s: string | null | undefined) =>
  (s ?? '').replace(/\D/g, '');

const tokenLimpio = z
  .string()
  .trim()
  .transform((v) => v.replace(/[^0-9A-Za-z]/g, '').toUpperCase())
  .pipe(z.string().regex(/^[0-9A-Z]{4,20}$/, 'token inválido'));

export const identificarSchema = z.object({
  /** Lo leído de cada credencial: n.º de afiliado o DNI (con o sin puntos y guiones). */
  credenciales: z
    .array(
      z.object({
        afiliado: z.string().trim().max(40).optional(),
        dni: z.string().trim().max(15).optional(),
      }),
    )
    .min(1)
    .max(200),
});
export type IdentificarDto = z.infer<typeof identificarSchema>;

export const guardarTokenSchema = z.object({
  pacienteId: z.uuid(),
  token: tokenLimpio,
  capturadoEn: instanteCaptura.nullable().optional(),
});
export type GuardarTokenDto = z.infer<typeof guardarTokenSchema>;

export const usarTokenSchema = z.object({ prestacionId: z.uuid() });

const SELECT_PACIENTE = {
  id: true,
  nombre: true,
  apellido: true,
  dni: true,
  nroAfiliado: true,
  fechaNacimiento: true,
  financiadorId: true,
  activo: true,
} satisfies Prisma.PacienteSelect;

/**
 * Tokens de capturas que todavía no tienen sesión (decisiones.md §30) y la
 * búsqueda de pacientes por lo leído en la credencial de OSEP.
 */
@Injectable()
export class TokensGuardadosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly fotos: FotosCargaService,
  ) {}

  /**
   * Pacientes del centro (de cualquier cobertura) cuyo n.º de afiliado o DNI
   * coincide con lo leído. Se compara solo por dígitos: la credencial dice
   * 12-345678-00 y la ficha puede tener 1234567800.
   */
  async identificar(centroId: string, dto: IdentificarDto) {
    const db = this.prisma.paraCentro(centroId);
    const dnis = [
      ...new Set(
        dto.credenciales.map((c) => soloDigitos(c.dni)).filter(Boolean),
      ),
    ];
    const afiliados = new Set(
      dto.credenciales.map((c) => soloDigitos(c.afiliado)).filter(Boolean),
    );
    const [porDni, conAfiliado] = await Promise.all([
      dnis.length
        ? db.paciente.findMany({
            where: { dni: { in: dnis } },
            select: SELECT_PACIENTE,
          })
        : [],
      afiliados.size
        ? db.paciente.findMany({
            where: { nroAfiliado: { not: null } },
            select: SELECT_PACIENTE,
          })
        : [],
    ]);
    const vistos = new Map<string, (typeof porDni)[number]>();
    for (const p of porDni) vistos.set(p.id, p);
    for (const p of conAfiliado)
      if (afiliados.has(soloDigitos(p.nroAfiliado))) vistos.set(p.id, p);
    return [...vistos.values()].map((p) => ({
      ...p,
      fechaNacimiento: aFechaSolo(p.fechaNacimiento),
    }));
  }

  /** Tokens guardados de esa obra social que todavía no se usaron, del más viejo al más nuevo. */
  async listar(centroId: string, financiadorId: string) {
    const filas = await this.prisma
      .paraCentro(centroId)
      .tokenGuardado.findMany({
        where: { financiadorId },
        select: {
          id: true,
          token: true,
          capturadoEn: true,
          creadoEn: true,
          captura: { select: { id: true } },
          paciente: { select: SELECT_PACIENTE },
        },
        orderBy: [
          { capturadoEn: { sort: 'asc', nulls: 'last' } },
          { creadoEn: 'asc' },
        ],
      });
    return filas.map(({ captura, paciente, ...t }) => ({
      ...t,
      captura: captura?.id ?? null,
      paciente: {
        ...paciente,
        fechaNacimiento: aFechaSolo(paciente.fechaNacimiento),
      },
    }));
  }

  /**
   * Guarda un token con el paciente hasta que aparezca su sesión. Un token que el
   * paciente ya tiene (en una sesión o guardado) no se guarda dos veces.
   */
  async guardar(
    centroId: string,
    usuarioId: string,
    financiadorId: string,
    dto: GuardarTokenDto,
  ) {
    const db = this.prisma.paraCentro(centroId);
    const [f, p] = await Promise.all([
      db.financiador.findUnique({
        where: { id: financiadorId },
        select: { id: true },
      }),
      db.paciente.findUnique({
        where: { id: dto.pacienteId },
        select: { id: true },
      }),
    ]);
    if (!f) throw new NotFoundException('Obra social no encontrada');
    if (!p) throw new NotFoundException('Paciente no encontrado');
    const enSesion = await db.prestacion.findFirst({
      where: { pacienteId: dto.pacienteId, token: dto.token },
      select: { id: true },
    });
    if (enSesion)
      throw new ConflictException(
        'El paciente ya tiene ese token en una sesión',
      );
    try {
      return await db.tokenGuardado.create({
        data: sinCentro<Prisma.TokenGuardadoUncheckedCreateInput>({
          pacienteId: dto.pacienteId,
          financiadorId,
          token: dto.token,
          capturadoEn: dto.capturadoEn ?? null,
          creadoPorId: usuarioId,
        }),
        select: { id: true, pacienteId: true, token: true, capturadoEn: true },
      });
    } catch (e) {
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        e.code === 'P2002'
      )
        throw new ConflictException('Ese token ya está guardado');
      throw e;
    }
  }

  async subirCaptura(
    centroId: string,
    usuarioId: string,
    id: string,
    imagen: Buffer,
  ) {
    return this.fotos.guardar(
      centroId,
      usuarioId,
      { tipo: 'guardado', tokenGuardadoId: id },
      imagen,
    );
  }

  /**
   * Pasa el token a una sesión del mismo paciente y obra social que todavía no
   * tiene token: le pone el token, la hora de la captura y la captura, y lo saca
   * de los guardados.
   */
  async usar(centroId: string, id: string, prestacionId: string) {
    const db = this.prisma.paraCentro(centroId);
    return db.$transaction(async (tx) => {
      const t = await tx.tokenGuardado.findUnique({
        where: { id },
        select: {
          id: true,
          pacienteId: true,
          financiadorId: true,
          token: true,
          capturadoEn: true,
          captura: { select: { id: true } },
        },
      });
      if (!t) throw new NotFoundException('Token no encontrado');
      const s = await tx.prestacion.findUnique({
        where: { id: prestacionId },
        select: {
          id: true,
          pacienteId: true,
          financiadorId: true,
          anuladaEn: true,
          token: true,
          fecha: true,
        },
      });
      if (!s) throw new NotFoundException('Sesión no encontrada');
      if (s.anuladaEn) throw new BadRequestException('La sesión está anulada');
      if (s.pacienteId !== t.pacienteId || s.financiadorId !== t.financiadorId)
        throw new BadRequestException(
          'La sesión es de otro paciente u otra obra social',
        );
      if (s.token) throw new ConflictException('La sesión ya tiene token');
      await tx.prestacion.update({
        where: { id: s.id },
        data: { token: t.token, tokenCapturadoEn: t.capturadoEn },
      });
      if (t.captura) {
        await tx.fotoCarga.deleteMany({ where: { prestacionId: s.id } });
        await tx.fotoCarga.update({
          where: { id: t.captura.id },
          data: { tokenGuardadoId: null, prestacionId: s.id },
        });
      }
      await tx.tokenGuardado.delete({ where: { id: t.id } });
      return {
        prestacionId: s.id,
        fecha: aFechaSolo(s.fecha),
        token: t.token,
        tokenCapturadoEn: t.capturadoEn,
        captura: t.captura?.id ?? null,
      };
    });
  }

  async borrar(centroId: string, id: string): Promise<void> {
    const { count } = await this.prisma
      .paraCentro(centroId)
      .tokenGuardado.deleteMany({ where: { id } });
    if (!count) throw new NotFoundException('Token no encontrado');
  }
}

const esCrudo = (req: Request) =>
  (req.headers['content-type'] ?? '').startsWith('application/octet-stream');

@ApiTags('obras sociales')
@ApiBearerAuth()
@RequiereModulo(Modulo.obras_sociales)
@Roles(Rol.admin, Rol.recepcion)
@Controller('obras-sociales')
export class TokensGuardadosController {
  constructor(private readonly tokens: TokensGuardadosService) {}

  /** Pacientes que coinciden con lo leído en las credenciales (afiliado o DNI). */
  @Post('identificar')
  @HttpCode(200)
  @ApiBodyZod(identificarSchema)
  identificar(
    @CentroActual() centroId: string,
    @Body({ schema: identificarSchema }) dto: IdentificarDto,
  ) {
    return this.tokens.identificar(centroId, dto);
  }

  @Get(':id/tokens-guardados')
  listar(
    @CentroActual() centroId: string,
    @Param('id', { schema: idParam }) id: string,
  ) {
    return this.tokens.listar(centroId, id);
  }

  @Post(':id/tokens-guardados')
  @ApiBodyZod(guardarTokenSchema)
  guardar(
    @CentroActual() centroId: string,
    @UsuarioActual() quien: UsuarioAutenticado,
    @Param('id', { schema: idParam }) id: string,
    @Body({ schema: guardarTokenSchema }) dto: GuardarTokenDto,
  ) {
    return this.tokens.guardar(centroId, quien.usuarioId, id, dto);
  }

  /** Captura del token guardado (reemplaza la anterior). Cuerpo: la imagen, como octet-stream. */
  @Put('tokens-guardados/:tokenId/captura')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @ApiConsumes('application/octet-stream')
  @ApiBody({ schema: { type: 'string', format: 'binary' } })
  async captura(
    @CentroActual() centroId: string,
    @UsuarioActual() quien: UsuarioAutenticado,
    @Param('tokenId', { schema: idParam }) tokenId: string,
    @Req() req: Request,
  ) {
    if (!esCrudo(req))
      throw new UnsupportedMediaTypeException('Mandá la captura sola');
    const imagen = await leerCuerpo(
      req,
      MAX_FOTO,
      () =>
        new BadRequestException('La foto es demasiado grande (máximo 2 MB)'),
    );
    return this.tokens.subirCaptura(centroId, quien.usuarioId, tokenId, imagen);
  }

  @Post('tokens-guardados/:tokenId/usar')
  @HttpCode(200)
  @ApiBodyZod(usarTokenSchema)
  usar(
    @CentroActual() centroId: string,
    @Param('tokenId', { schema: idParam }) tokenId: string,
    @Body({ schema: usarTokenSchema }) dto: z.infer<typeof usarTokenSchema>,
  ) {
    return this.tokens.usar(centroId, tokenId, dto.prestacionId);
  }

  @Delete('tokens-guardados/:tokenId')
  @HttpCode(204)
  async borrar(
    @CentroActual() centroId: string,
    @Param('tokenId', { schema: idParam }) tokenId: string,
  ): Promise<void> {
    await this.tokens.borrar(centroId, tokenId);
  }
}
