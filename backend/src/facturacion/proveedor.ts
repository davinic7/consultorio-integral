import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Injectable,
  NotFoundException,
  Param,
  Post,
  Put,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { SoloSuperadmin } from '../auth/decoradores.js';
import { idParam } from '../common/comunes.js';
import { ApiBodyZod } from '../common/zod.js';
import {
  ConexionArca,
  ModoArca,
  type ProveedorArca,
} from '../generated/prisma/client.js';
import { CifradoService } from '../notas/cifrado.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  ClienteArca,
  generarCsr,
  leerCertificado,
  type ModoReal,
  type Ticket,
  type Transporte,
} from './arca.js';

// ───────── Schemas ─────────

const modoParam = z.enum([ModoArca.homologacion, ModoArca.produccion]);
const datosProveedorSchema = z.object({
  cuit: z
    .string()
    .transform((s) => s.replace(/\D/g, ''))
    .pipe(z.string().regex(/^\d{11}$/, 'el CUIT tiene 11 dígitos')),
  alias: z
    .string()
    .trim()
    .regex(/^[\w.-]{1,60}$/, 'el alias va sin espacios')
    .nullable()
    .optional(),
});
const certificadoSchema = z.object({
  certificado: z.string().min(100).max(20_000),
});
const aprobarSchema = z.object({ aprobada: z.boolean() });

const CONTEXTO_CLAVE = 'arca-clave-plataforma';
/** Razón social que va en el pedido de certificado de la plataforma. */
const NOMBRE_SISTEMA = 'Centro Integral';

/** Lo que un centro necesita saber para delegar (nada secreto). */
export interface ProveedorPublico {
  cuit: string | null;
  alias: string | null;
  /** Hay certificado cargado y vigente en ese ambiente. */
  listo: boolean;
}

/**
 * Certificado de ARCA de la plataforma, para que los centros y profesionales
 * facturen por delegación sin tramitar un certificado propio
 * (docs/decisiones.md §24).
 *
 * La clave privada se genera acá y queda cifrada con la clave de la plataforma;
 * el superadmin solo descarga el pedido (CSR) y sube el certificado.
 *
 * Una delegación sirve solo si el superadmin la aprobó para ese CUIT: si no, un
 * centro podría escribir el CUIT de otro contribuyente que delegó en la
 * plataforma y facturar en su nombre.
 */
@Injectable()
export class ProveedorArcaService {
  /** Para los tests: reemplaza la conexión con ARCA. */
  transporte?: Transporte;
  /** Un solo pedido de ticket a la vez por ambiente (WSAA rechaza el segundo). */
  private readonly pidiendo = new Map<ModoReal, Promise<Ticket>>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly cifrado: CifradoService,
  ) {}

  async estado() {
    const filas = await this.prisma.proveedorArca.findMany();
    return modoParam.options.map((modo) => {
      const f = filas.find((x) => x.modo === modo);
      return {
        modo,
        cuit: f?.cuit ?? null,
        alias: f?.alias ?? null,
        tieneClave: !!f?.clavePrivada,
        tieneCertificado: !!f?.certificado,
        certificadoVence: f?.certificadoVence?.toISOString() ?? null,
      };
    });
  }

  /** Datos para la guía de delegación de los centros, por ambiente. */
  async publico(): Promise<Record<ModoReal, ProveedorPublico>> {
    const filas = await this.prisma.proveedorArca.findMany();
    const de = (modo: ModoReal): ProveedorPublico => {
      const f = filas.find((x) => x.modo === modo);
      return {
        cuit: f?.cuit ?? null,
        alias: f?.alias ?? null,
        listo: !!f && this.vigente(f),
      };
    };
    return { homologacion: de('homologacion'), produccion: de('produccion') };
  }

  /** Cambiar el CUIT invalida la clave y el certificado (el pedido lleva el CUIT). */
  async guardarDatos(
    modo: ModoReal,
    dto: z.infer<typeof datosProveedorSchema>,
  ) {
    const antes = await this.prisma.proveedorArca.findUnique({
      where: { modo },
    });
    const otroCuit = !!antes?.cuit && antes.cuit !== dto.cuit;
    await this.prisma.proveedorArca.upsert({
      where: { modo },
      create: { modo, cuit: dto.cuit, alias: dto.alias ?? null },
      update: {
        cuit: dto.cuit,
        ...(dto.alias !== undefined ? { alias: dto.alias } : {}),
        ...(otroCuit ? this.sinCertificado() : {}),
      },
    });
    return this.estado();
  }

  async pedirCertificado(modo: ModoReal) {
    const f = await this.prisma.proveedorArca.findUnique({ where: { modo } });
    if (!f?.cuit) throw new BadRequestException('Primero guardá el CUIT');
    const { clavePem, csrPem } = generarCsr(f.cuit, NOMBRE_SISTEMA);
    await this.prisma.proveedorArca.update({
      where: { modo },
      data: {
        ...this.sinCertificado(),
        clavePrivada: this.cifrado.cifrarPlataforma(
          clavePem,
          `${CONTEXTO_CLAVE}:${modo}`,
        ),
      },
    });
    return { csr: csrPem };
  }

  async guardarCertificado(modo: ModoReal, pem: string) {
    const f = await this.prisma.proveedorArca.findUnique({ where: { modo } });
    const clave = f?.clavePrivada ? this.clave(f) : null;
    if (!clave)
      throw new BadRequestException(
        'Primero generá el pedido de certificado desde acá',
      );
    const info = leerCertificado(pem.trim(), clave);
    if (!info)
      throw new BadRequestException('El archivo no es un certificado válido');
    if (!info.coincide)
      throw new BadRequestException(
        'El certificado no corresponde a la clave generada acá',
      );
    await this.prisma.proveedorArca.update({
      where: { modo },
      data: {
        certificado: pem.trim(),
        certificadoVence: info.vence,
        ticketToken: null,
        ticketSign: null,
        ticketVence: null,
      },
    });
    return this.estado();
  }

  /** Estado de los servidores y un ticket de acceso: el certificado está autorizado. */
  async probar(modo: ModoReal, transporte = this.transporte) {
    const f = await this.listo(modo);
    const cliente = this.armar(f, f.cuit!, 1, transporte);
    const servidores = await cliente.dummy();
    await this.ticket(f, transporte);
    return {
      ok: true,
      mensaje: `${servidores}. Ticket de acceso obtenido: el certificado está autorizado para factura electrónica.`,
    };
  }

  /** Cliente que factura en nombre de `cuit` con el certificado de la plataforma. */
  async cliente(
    modo: ModoReal,
    cuit: string,
    ptoVta: number,
    transporte = this.transporte,
  ): Promise<ClienteArca> {
    const f = await this.listo(modo);
    const ticket = await this.ticket(f, transporte);
    return this.armar(f, cuit, ptoVta, transporte, ticket);
  }

  /**
   * Emisores que eligieron facturar por delegación, de todos los centros. Se lee
   * centro por centro con su filtro (los datos fiscales son de cada centro).
   */
  async delegaciones() {
    const centros = await this.prisma.centro.findMany({
      select: { id: true, nombre: true },
      orderBy: { nombre: 'asc' },
    });
    const filas = [];
    for (const centro of centros) {
      const configs = await this.prisma
        .paraCentro(centro.id)
        .configFiscal.findMany({
          where: { conexion: ConexionArca.delegacion },
          select: {
            id: true,
            cuit: true,
            razonSocial: true,
            modo: true,
            delegacionCuit: true,
            profesional: { select: { nombre: true, apellido: true } },
          },
        });
      for (const c of configs) {
        filas.push({
          centroId: centro.id,
          centro: centro.nombre,
          configId: c.id,
          emisor: c.profesional
            ? `${c.profesional.apellido}, ${c.profesional.nombre}`
            : null,
          cuit: c.cuit,
          razonSocial: c.razonSocial,
          modo: c.modo,
          aprobada: !!c.cuit && c.delegacionCuit === c.cuit,
        });
      }
    }
    return filas;
  }

  /** Aprueba la delegación para el CUIT que el emisor tiene cargado ahora, o la quita. */
  async aprobar(centroId: string, configId: string, aprobada: boolean) {
    const db = this.prisma.paraCentro(centroId);
    const c = await db.configFiscal.findFirst({
      where: { id: configId, conexion: ConexionArca.delegacion },
      select: { id: true, cuit: true },
    });
    if (!c) throw new NotFoundException('Delegación no encontrada');
    if (aprobada && !c.cuit)
      throw new ConflictException('El emisor todavía no cargó su CUIT');
    await db.configFiscal.update({
      where: { id: c.id },
      data: { delegacionCuit: aprobada ? c.cuit : null },
    });
    return this.delegaciones();
  }

  // ───────── Internos ─────────

  private vigente(f: ProveedorArca): boolean {
    return (
      !!f.cuit &&
      !!f.clavePrivada &&
      !!f.certificado &&
      (!f.certificadoVence || f.certificadoVence.getTime() > Date.now())
    );
  }

  private async listo(modo: ModoReal): Promise<ProveedorArca> {
    const f = await this.prisma.proveedorArca.findUnique({ where: { modo } });
    if (!f || !this.vigente(f)) {
      throw new ConflictException(
        modo === 'produccion'
          ? 'La plataforma todavía no tiene su certificado de ARCA de producción: avisá a quien la administra, o usá tu propio certificado'
          : 'La plataforma todavía no tiene su certificado de ARCA de homologación: avisá a quien la administra, o usá tu propio certificado',
      );
    }
    return f;
  }

  private clave(f: ProveedorArca): string | null {
    return f.clavePrivada
      ? this.cifrado.descifrarPlataforma(
          f.clavePrivada,
          `${CONTEXTO_CLAVE}:${f.modo}`,
        )
      : null;
  }

  private armar(
    f: ProveedorArca,
    cuit: string,
    ptoVta: number,
    transporte?: Transporte,
    ticket?: Ticket,
  ): ClienteArca {
    const clave = this.clave(f);
    if (!clave)
      throw new ConflictException(
        'No se pudo leer la clave del certificado de la plataforma',
      );
    return new ClienteArca({
      modo: f.modo as ModoReal,
      cuit,
      ptoVta,
      certificado: f.certificado!,
      clave,
      ticket: ticket ?? null,
      transporte,
    });
  }

  /**
   * Ticket de WSAA del certificado de la plataforma: uno para todos los emisores.
   * Se guarda en la base y, mientras se pide uno nuevo, los demás lo esperan.
   */
  private async ticket(
    f: ProveedorArca,
    transporte?: Transporte,
  ): Promise<Ticket> {
    if (
      f.ticketToken &&
      f.ticketSign &&
      f.ticketVence &&
      f.ticketVence.getTime() > Date.now() + 600_000
    ) {
      return { token: f.ticketToken, sign: f.ticketSign, vence: f.ticketVence };
    }
    const modo = f.modo as ModoReal;
    const enCurso = this.pidiendo.get(modo);
    if (enCurso) return enCurso;
    const pedido = (async () => {
      const nuevo = await this.armar(f, f.cuit!, 1, transporte).ticket();
      await this.prisma.proveedorArca.update({
        where: { modo },
        data: {
          ticketToken: nuevo.token,
          ticketSign: nuevo.sign,
          ticketVence: nuevo.vence,
        },
      });
      return nuevo;
    })();
    this.pidiendo.set(modo, pedido);
    try {
      return await pedido;
    } finally {
      this.pidiendo.delete(modo);
    }
  }

  private sinCertificado() {
    return {
      clavePrivada: null,
      certificado: null,
      certificadoVence: null,
      ticketToken: null,
      ticketSign: null,
      ticketVence: null,
    };
  }
}

// ───────── Controller ─────────

/** Certificado de la plataforma y aprobación de delegaciones (superadmin). */
@ApiTags('plataforma')
@ApiBearerAuth()
@SoloSuperadmin()
@Controller('plataforma/arca')
export class ProveedorArcaController {
  constructor(private readonly proveedor: ProveedorArcaService) {}

  @Get()
  estado() {
    return this.proveedor.estado();
  }

  @Get('delegaciones')
  delegaciones() {
    return this.proveedor.delegaciones();
  }

  @Put('delegaciones/:centroId/:configId')
  @ApiBodyZod(aprobarSchema)
  aprobar(
    @Param('centroId', { schema: idParam }) centroId: string,
    @Param('configId', { schema: idParam }) configId: string,
    @Body({ schema: aprobarSchema }) dto: z.infer<typeof aprobarSchema>,
  ) {
    return this.proveedor.aprobar(centroId, configId, dto.aprobada);
  }

  @Put(':modo')
  @ApiBodyZod(datosProveedorSchema)
  guardarDatos(
    @Param('modo', { schema: modoParam }) modo: ModoReal,
    @Body({ schema: datosProveedorSchema })
    dto: z.infer<typeof datosProveedorSchema>,
  ) {
    return this.proveedor.guardarDatos(modo, dto);
  }

  @Post(':modo/pedido-certificado')
  @HttpCode(HttpStatus.OK)
  pedirCertificado(@Param('modo', { schema: modoParam }) modo: ModoReal) {
    return this.proveedor.pedirCertificado(modo);
  }

  @Put(':modo/certificado')
  @ApiBodyZod(certificadoSchema)
  guardarCertificado(
    @Param('modo', { schema: modoParam }) modo: ModoReal,
    @Body({ schema: certificadoSchema }) dto: z.infer<typeof certificadoSchema>,
  ) {
    return this.proveedor.guardarCertificado(modo, dto.certificado);
  }

  @Post(':modo/probar')
  @HttpCode(HttpStatus.OK)
  probar(@Param('modo', { schema: modoParam }) modo: ModoReal) {
    return this.proveedor.probar(modo);
  }
}
