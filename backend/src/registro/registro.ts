import {
  Body,
  ConflictException,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Injectable,
  Module,
  NotFoundException,
  Post,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { AuthModule } from '../auth/auth.module.js';
import { AuthService } from '../auth/auth.service.js';
import { responderSesion } from '../auth/cookie-sesion.js';
import { Publico } from '../auth/decoradores.js';
import { verificarPassword } from '../auth/password.js';
import { CentrosModule } from '../centros/centros.module.js';
import { CentrosService } from '../centros/centros.service.js';
import { aLocal } from '../common/tiempo.js';
import { ApiBodyZod, email, passwordNueva } from '../common/zod.js';
import type { Env } from '../config/env.js';
import { Modulo } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

/**
 * Registro público: una persona da de alta su centro (o su consultorio, si trabaja
 * sola) con días de prueba y entra en el momento. Al vencer la prueba el centro
 * queda en solo lectura hasta que el superadmin registra el pago
 * (docs/decisiones.md §25). Cerrado salvo REGISTRO_PUBLICO=true.
 */

/** Zona de los centros nuevos (la misma que el valor por defecto de la base). */
const ZONA_INICIAL = 'America/Argentina/Catamarca';
const REGISTROS_POR_HORA = Number(process.env.REGISTRO_LIMITE_POR_HORA ?? 5);

export const registroSchema = z.object({
  centro: z.string().trim().min(2).max(120),
  plan: z.string().trim().min(1).max(30),
  admin: z.object({
    nombre: z.string().trim().min(1).max(120),
    email,
    /** Si el email ya tiene cuenta, la contraseña de esa cuenta. */
    password: passwordNueva,
  }),
  /** Quien se registra también atiende pacientes: se le crea su ficha de profesional. */
  atiende: z
    .object({
      nombre: z.string().trim().min(1).max(80),
      apellido: z.string().trim().min(1).max(80),
      disciplina: z.string().trim().min(1).max(80),
      matricula: z.string().trim().max(40).optional(),
    })
    .optional(),
  /** Recordar la sesión en este dispositivo. */
  recordar: z.boolean().optional(),
});
export type RegistroDto = z.infer<typeof registroSchema>;

/** "Consultorio Ñandú & Cía." → "consultorio-nandu-cia". */
export function slugDe(nombre: string): string {
  const s = nombre
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50)
    .replace(/-+$/, '');
  return s || 'centro';
}

@Injectable()
export class RegistroService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly centros: CentrosService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  private abierto(): boolean {
    return this.config.get('REGISTRO_PUBLICO', { infer: true });
  }

  diasPrueba(): number {
    return this.config.get('REGISTRO_DIAS_PRUEBA', { infer: true });
  }

  /** Planes que se pueden elegir al registrarse. */
  async planes() {
    if (!this.abierto()) return { abierto: false, diasPrueba: 0, planes: [] };
    const planes = await this.prisma.plan.findMany({
      where: { activo: true },
      select: {
        codigo: true,
        nombre: true,
        precioMensual: true,
        maxProfesionales: true,
        maxSalas: true,
        maxUsuarios: true,
        modulos: { select: { modulo: true } },
      },
      orderBy: { precioMensual: 'asc' },
    });
    return {
      abierto: true,
      diasPrueba: this.diasPrueba(),
      planes: planes.map((p) => ({
        ...p,
        precioMensual: p.precioMensual.toNumber(),
        modulos: Object.values(Modulo).filter((m) =>
          p.modulos.some((x) => x.modulo === m),
        ),
      })),
    };
  }

  /** Crea el centro con su administrador y devuelve su id. */
  async registrar(dto: RegistroDto): Promise<string> {
    if (!this.abierto())
      throw new NotFoundException('El registro está cerrado');
    const existente = await this.prisma.usuario.findUnique({
      where: { email: dto.admin.email },
      select: { passwordHash: true, activo: true },
    });
    // Con una cuenta existente hace falta su contraseña: si no, cualquiera podría
    // sumar un centro a la cuenta de otra persona.
    if (
      existente &&
      (!existente.activo ||
        !(await verificarPassword(dto.admin.password, existente.passwordHash)))
    ) {
      throw new UnauthorizedException(
        'Ese email ya tiene cuenta: usá su contraseña o ingresá y pedí ayuda para sumar otro centro.',
      );
    }
    const hoy = aLocal(new Date(), ZONA_INICIAL).fecha;
    const pagoHasta = new Date(`${hoy}T00:00:00Z`);
    pagoHasta.setUTCDate(pagoHasta.getUTCDate() + this.diasPrueba());

    const base = slugDe(dto.centro);
    for (let intento = 0; intento < 5; intento++) {
      const slug = await this.slugLibre(base, intento);
      try {
        const centro = await this.centros.crear(
          {
            nombre: dto.centro,
            slug,
            plan: dto.plan,
            admin: dto.admin,
            atiende: dto.atiende,
          },
          { pagoHasta, registroPublico: true },
        );
        return centro.id;
      } catch (e) {
        // Otro registro tomó el mismo identificador al mismo tiempo: se prueba otro.
        if (e instanceof ConflictException) continue;
        throw e;
      }
    }
    throw new ConflictException('No se pudo crear el centro: probá de nuevo');
  }

  /** El identificador base, o con -2, -3… si ya está usado. */
  private async slugLibre(base: string, intento: number): Promise<string> {
    const usados = new Set(
      (
        await this.prisma.centro.findMany({
          where: { slug: { startsWith: base } },
          select: { slug: true },
        })
      ).map((c) => c.slug),
    );
    if (!usados.has(base) && intento === 0) return base;
    for (let n = 2 + intento; ; n++) {
      const slug = `${base.slice(0, 55)}-${n}`;
      if (!usados.has(slug)) return slug;
    }
  }
}

@ApiTags('registro')
@Publico()
@Controller('registro')
export class RegistroController {
  constructor(
    private readonly registro: RegistroService,
    private readonly auth: AuthService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  @Get('planes')
  planes() {
    return this.registro.planes();
  }

  @Throttle({ default: { limit: REGISTROS_POR_HORA, ttl: 3_600_000 } })
  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiBodyZod(registroSchema)
  async registrar(
    @Body({ schema: registroSchema }) dto: RegistroDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Headers('user-agent') userAgent?: string,
  ) {
    const centroId = await this.registro.registrar(dto);
    // Entra en el momento, con el centro nuevo elegido.
    const sesion = await this.auth.login(
      dto.admin.email,
      dto.admin.password,
      centroId,
      userAgent,
    );
    return responderSesion(req, res, sesion, {
      recordar: dto.recordar ?? false,
      dias: this.config.get('REFRESH_TOKEN_TTL_DIAS', { infer: true }),
      segura: this.config.get('NODE_ENV', { infer: true }) === 'production',
    });
  }
}

@Module({
  imports: [AuthModule, CentrosModule],
  controllers: [RegistroController],
  providers: [RegistroService],
})
export class RegistroModule {}
