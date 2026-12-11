import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Injectable,
  NotFoundException,
  Param,
  PayloadTooLargeException,
  Put,
  Req,
  StreamableFile,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import type { UsuarioAutenticado } from '../auth/auth.types.js';
import { CentroActual, Roles, UsuarioActual } from '../auth/decoradores.js';
import { idParam } from '../common/comunes.js';
import { leerCuerpo } from '../common/cuerpo-crudo.js';
import {
  Modulo,
  Prisma,
  Rol,
  TipoFotoCarga,
} from '../generated/prisma/client.js';
import { CifradoService } from '../notas/cifrado.js';
import { RequiereModulo } from '../planes/planes.js';
import { sinCentro } from '../prisma/centro.js';
import { PrismaService } from '../prisma/prisma.service.js';

/**
 * Tope por foto. La pantalla la achica antes de subirla (JPEG de unos 1600 px,
 * entre 150 y 400 KB): el tope deja margen sin llenar la base.
 */
export const MAX_FOTO = 2_000_000;
const FOTOS_POR_MIN = 60;

export const muyGrande = () =>
  new PayloadTooLargeException('La foto es demasiado grande (máximo 2 MB)');

/** Tipo de imagen según sus primeros bytes. null: no es JPEG, PNG ni WebP. */
export function tipoDeImagen(b: Buffer): string | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff)
    return 'image/jpeg';
  if (
    b.length >= 8 &&
    b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  )
    return 'image/png';
  if (
    b.length >= 12 &&
    b.subarray(0, 4).toString('latin1') === 'RIFF' &&
    b.subarray(8, 12).toString('latin1') === 'WEBP'
  )
    return 'image/webp';
  return null;
}

const contexto = (id: string) => `foto-carga:${id}`;

/**
 * Fotos de órdenes y capturas de token (decisiones.md §28). La imagen se lee en el
 * navegador (OCR en el celular o la computadora); acá solo se guarda cifrada con
 * la clave del centro, en la base, y se devuelve a quien tiene acceso.
 */
@Injectable()
export class FotosCargaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cifrado: CifradoService,
  ) {}

  async guardar(
    centroId: string,
    usuarioId: string,
    destino:
      | { tipo: 'orden'; ordenId: string }
      | { tipo: 'token'; prestacionId: string }
      | { tipo: 'guardado'; tokenGuardadoId: string },
    imagen: Buffer,
  ) {
    const mime = tipoDeImagen(imagen);
    if (!mime) {
      throw new UnsupportedMediaTypeException(
        'Tiene que ser una foto (JPEG, PNG o WebP)',
      );
    }
    const db = this.prisma.paraCentro(centroId);
    if (destino.tipo === 'orden') {
      const o = await db.orden.findUnique({
        where: { id: destino.ordenId },
        select: { id: true },
      });
      if (!o) throw new NotFoundException('Orden no encontrada');
    } else if (destino.tipo === 'guardado') {
      const t = await db.tokenGuardado.findUnique({
        where: { id: destino.tokenGuardadoId },
        select: { id: true },
      });
      if (!t) throw new NotFoundException('Token no encontrado');
    } else {
      const s = await db.prestacion.findUnique({
        where: { id: destino.prestacionId },
        select: { id: true, anuladaEn: true, financiadorId: true },
      });
      if (!s || !s.financiadorId)
        throw new NotFoundException('Sesión no encontrada');
      if (s.anuladaEn) throw new BadRequestException('La sesión está anulada');
    }
    const id = randomUUID();
    const datos = await this.cifrado.cifrarBytes(
      centroId,
      imagen,
      contexto(id),
    );
    const donde =
      destino.tipo === 'orden'
        ? { ordenId: destino.ordenId }
        : destino.tipo === 'guardado'
          ? { tokenGuardadoId: destino.tokenGuardadoId }
          : { prestacionId: destino.prestacionId };
    // Una por orden, por sesión y por token guardado: la nueva reemplaza a la anterior.
    await db.$transaction(async (tx) => {
      await tx.fotoCarga.deleteMany({ where: donde });
      await tx.fotoCarga.create({
        data: sinCentro<Prisma.FotoCargaUncheckedCreateInput>({
          id,
          tipo:
            destino.tipo === 'orden'
              ? TipoFotoCarga.orden
              : TipoFotoCarga.token,
          ...donde,
          mime,
          tamano: imagen.length,
          datos: new Uint8Array(datos),
          creadoPorId: usuarioId,
        }),
      });
    });
    return {
      id,
      tipo: destino.tipo === 'orden' ? 'orden' : 'token',
      ...donde,
      mime,
      tamano: imagen.length,
    };
  }

  async ver(centroId: string, id: string) {
    const f = await this.prisma.paraCentro(centroId).fotoCarga.findUnique({
      where: { id },
      select: { id: true, mime: true, datos: true },
    });
    if (!f) throw new NotFoundException('Foto no encontrada');
    const imagen = await this.cifrado.descifrarBytes(
      centroId,
      f.datos,
      contexto(f.id),
    );
    if (!imagen) throw new NotFoundException('No se pudo abrir la foto');
    return { mime: f.mime, imagen };
  }

  async borrar(centroId: string, id: string): Promise<void> {
    const { count } = await this.prisma
      .paraCentro(centroId)
      .fotoCarga.deleteMany({ where: { id } });
    if (!count) throw new NotFoundException('Foto no encontrada');
  }
}

const esCrudo = (req: Request) =>
  (req.headers['content-type'] ?? '').startsWith('application/octet-stream');

@ApiTags('obras sociales')
@ApiBearerAuth()
@RequiereModulo(Modulo.obras_sociales)
@Roles(Rol.admin, Rol.recepcion)
@Controller('obras-sociales')
export class FotosCargaController {
  constructor(private readonly fotos: FotosCargaService) {}

  /** Foto de la orden (reemplaza la anterior). Cuerpo: la imagen, como octet-stream. */
  @Put('ordenes/:ordenId/foto')
  @Throttle({ default: { limit: FOTOS_POR_MIN, ttl: 60_000 } })
  @ApiConsumes('application/octet-stream')
  @ApiBody({ schema: { type: 'string', format: 'binary' } })
  async fotoOrden(
    @CentroActual() centroId: string,
    @UsuarioActual() quien: UsuarioAutenticado,
    @Param('ordenId', { schema: idParam }) ordenId: string,
    @Req() req: Request,
  ) {
    if (!esCrudo(req))
      throw new UnsupportedMediaTypeException('Mandá la foto sola');
    const imagen = await leerCuerpo(req, MAX_FOTO, muyGrande);
    return this.fotos.guardar(
      centroId,
      quien.usuarioId,
      { tipo: 'orden', ordenId },
      imagen,
    );
  }

  /** Captura del token de una sesión (reemplaza la anterior). */
  @Put('sesiones/:prestacionId/captura')
  @Throttle({ default: { limit: FOTOS_POR_MIN, ttl: 60_000 } })
  @ApiConsumes('application/octet-stream')
  @ApiBody({ schema: { type: 'string', format: 'binary' } })
  async captura(
    @CentroActual() centroId: string,
    @UsuarioActual() quien: UsuarioAutenticado,
    @Param('prestacionId', { schema: idParam }) prestacionId: string,
    @Req() req: Request,
  ) {
    if (!esCrudo(req))
      throw new UnsupportedMediaTypeException('Mandá la captura sola');
    const imagen = await leerCuerpo(req, MAX_FOTO, muyGrande);
    return this.fotos.guardar(
      centroId,
      quien.usuarioId,
      { tipo: 'token', prestacionId },
      imagen,
    );
  }

  @Get('fotos/:id')
  @Header('Cache-Control', 'private, no-store')
  async ver(
    @CentroActual() centroId: string,
    @Param('id', { schema: idParam }) id: string,
  ) {
    const { mime, imagen } = await this.fotos.ver(centroId, id);
    return new StreamableFile(imagen, { type: mime, disposition: 'inline' });
  }

  @Delete('fotos/:id')
  @HttpCode(204)
  async borrar(
    @CentroActual() centroId: string,
    @Param('id', { schema: idParam }) id: string,
  ): Promise<void> {
    await this.fotos.borrar(centroId, id);
  }
}
