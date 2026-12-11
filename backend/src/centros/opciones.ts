import { Body, Controller, Get, Injectable, Patch } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { CentroActual, Roles } from '../auth/decoradores.js';
import { ApiBodyZod } from '../common/zod.js';
import { Rol } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

/**
 * Opciones de cómo trabaja cada centro (las que dependen del centro van acá, no en
 * el código). Hoy: si atiende particulares y qué palabras se resaltan en las
 * evoluciones.
 */
export const opcionesCentroSchema = z
  .object({
    atiendeParticulares: z.boolean(),
    /** Sin repetidas (sin importar mayúsculas); hasta 60 palabras o frases cortas. */
    palabrasDestacadas: z
      .array(z.string().trim().min(1).max(40))
      .max(60)
      .transform((lista) => {
        const vistas = new Set<string>();
        return lista.filter((p) => {
          const clave = p.toLocaleLowerCase('es');
          if (vistas.has(clave)) return false;
          vistas.add(clave);
          return true;
        });
      }),
  })
  .partial()
  .refine((d) => Object.keys(d).length > 0, 'sin cambios');
export type OpcionesCentroDto = z.infer<typeof opcionesCentroSchema>;

const SELECT = { atiendeParticulares: true, palabrasDestacadas: true } as const;

@Injectable()
export class OpcionesCentroService {
  constructor(private readonly prisma: PrismaService) {}

  obtener(centroId: string) {
    return this.prisma.centro.findUniqueOrThrow({
      where: { id: centroId },
      select: SELECT,
    });
  }

  actualizar(centroId: string, dto: OpcionesCentroDto) {
    return this.prisma.centro.update({
      where: { id: centroId },
      data: dto,
      select: SELECT,
    });
  }
}

/** Opciones del centro actual: las ven todos, las cambia el admin. */
@ApiTags('centro')
@ApiBearerAuth()
@Controller('centro/opciones')
export class OpcionesCentroController {
  constructor(private readonly opciones: OpcionesCentroService) {}

  @Get()
  @Roles(Rol.admin, Rol.recepcion, Rol.profesional)
  obtener(@CentroActual() centroId: string) {
    return this.opciones.obtener(centroId);
  }

  @Patch()
  @Roles(Rol.admin)
  @ApiBodyZod(opcionesCentroSchema)
  actualizar(
    @CentroActual() centroId: string,
    @Body({ schema: opcionesCentroSchema }) dto: OpcionesCentroDto,
  ) {
    return this.opciones.actualizar(centroId, dto);
  }
}
