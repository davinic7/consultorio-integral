import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Patch,
  Query,
  StreamableFile,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { CentroActual, Roles } from '../auth/decoradores.js';
import { aFechaSolo, idParam, textoOpcional } from '../common/comunes.js';
import {
  aLocal,
  diasDelMes,
  mesTexto,
  periodoDe,
  sumarDias,
} from '../common/tiempo.js';
import { ApiBodyZod } from '../common/zod.js';
import {
  EstadoAsistencia,
  EstadoCarga,
  Modulo,
  Prisma,
  Rol,
} from '../generated/prisma/client.js';
import { RequiereModulo } from '../planes/planes.js';
import type { ClienteDeCentro } from '../prisma/centro.js';
import { NotasModule } from '../notas/notas.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CruceController, CruceService } from './cruce.js';
import { FotosCargaController, FotosCargaService } from './fotos.js';
import { pdfPlanilla } from './planilla-pdf.js';
import {
  instanteCaptura,
  TokensGuardadosController,
  TokensGuardadosService,
} from './tokens-guardados.js';
import {
  edadEn,
  partesAutorizacion,
  plazoCarga,
  revisarSesiones,
  sinTokenPorEdad,
  type SesionCarga,
} from './reglas-carga.js';

const mesSchema = z.object({ mes: mesTexto });
const cargaSchema = mesSchema.extend({
  profesionalId: z.uuid().optional(),
});
const planillaSchema = cargaSchema.extend({ pacienteId: z.uuid().optional() });

export const marcarCargaSchema = z
  .object({
    estadoCarga: z.enum(EstadoCarga).optional(),
    motivoRechazo: textoOpcional(200),
    /** Token de la sesión (vacío: lo borra). */
    token: z
      .string()
      .trim()
      .max(20)
      .nullable()
      .optional()
      .transform((v) =>
        v === undefined
          ? undefined
          : v
            ? v.replace(/[^0-9A-Za-z]/g, '').toUpperCase() || null
            : null,
      ),
    /** Cuándo se generó el token, según la captura (decisiones.md §30). */
    tokenCapturadoEn: instanteCaptura.nullable().optional(),
  })
  .refine((d) => Object.keys(d).length > 0, 'sin cambios');
export type MarcarCargaDto = z.infer<typeof marcarCargaSchema>;

const dia = (f: string) => new Date(`${f}T00:00:00Z`);

const SELECT_REGLAS = {
  id: true,
  nombre: true,
  tipo: true,
  activo: true,
  codigoPrestacion: true,
  requiereOrden: true,
  requiereToken: true,
  maxSesionesSemana: true,
  sesionesSemanaIdeal: true,
  maxSesionesMes: true,
  sesionesPorOrden: true,
  edadSinToken: true,
  diasGraciaCarga: true,
  corteAutorizacion: true,
  cargaAsistida: true,
  instruccionesCarga: true,
} satisfies Prisma.FinanciadorSelect;

type Reglas = Prisma.FinanciadorGetPayload<{ select: typeof SELECT_REGLAS }>;

const SELECT_SESION = {
  id: true,
  pacienteId: true,
  profesionalId: true,
  fecha: true,
  periodo: true,
  fechaDeclarada: true,
  token: true,
  tokenCapturadoEn: true,
  estadoCarga: true,
  cargadaEn: true,
  motivoRechazo: true,
  ordenId: true,
  paciente: {
    select: {
      id: true,
      nombre: true,
      apellido: true,
      dni: true,
      nroAfiliado: true,
      fechaNacimiento: true,
    },
  },
  profesional: { select: { id: true, nombre: true, apellido: true } },
  orden: {
    select: {
      id: true,
      numero: true,
      fechaEmision: true,
      vence: true,
      sesiones: true,
      foto: { select: { id: true } },
    },
  },
  captura: { select: { id: true } },
} satisfies Prisma.PrestacionSelect;

type FilaSesion = Prisma.PrestacionGetPayload<{
  select: typeof SELECT_SESION;
}>;

const fechaEfectiva = (s: FilaSesion) =>
  aFechaSolo(s.fechaDeclarada) ?? aFechaSolo(s.fecha)!;

/**
 * Obras sociales: cada una con sus reglas (OSEP es la primera configurada).
 * Carga asistida en el sistema del financiador, pedidos de orden del mes,
 * resumen por profesional y planilla para quienes no usan token.
 */
@Injectable()
export class ObrasSocialesService {
  constructor(private readonly prisma: PrismaService) {}

  /** Cada obra social activa con lo que falta cargar del mes y su plazo. */
  async tablero(centroId: string, mes: string) {
    const db = this.db(centroId);
    const hoy = await this.hoy(centroId);
    const financiadores = await db.financiador.findMany({
      where: { activo: true, tipo: { not: 'particular' } },
      select: SELECT_REGLAS,
      orderBy: { nombre: 'asc' },
    });
    const conteo = await db.prestacion.groupBy({
      by: ['financiadorId', 'estadoCarga'],
      where: {
        periodo: periodoDe(mes),
        anuladaEn: null,
        financiadorId: { in: financiadores.map((f) => f.id) },
      },
      _count: { _all: true },
    });
    return financiadores.map((f) => {
      const de = (e: EstadoCarga) =>
        conteo.find((c) => c.financiadorId === f.id && c.estadoCarga === e)
          ?._count._all ?? 0;
      return {
        ...f,
        sesiones: {
          pendientes: de(EstadoCarga.pendiente),
          cargadas: de(EstadoCarga.cargada),
          rechazadas: de(EstadoCarga.rechazada),
        },
        plazo: plazoCarga(mes, hoy, f.diasGraciaCarga),
      };
    });
  }

  /**
   * Sesiones del mes con esa obra social, listas para copiar en su sistema:
   * autorización (en partes), afiliado, fecha y token, con lo que falte.
   */
  async carga(
    centroId: string,
    financiadorId: string,
    mes: string,
    profesionalId?: string,
  ) {
    const db = this.db(centroId);
    const f = await this.financiador(db, financiadorId);
    const hoy = await this.hoy(centroId);
    const delMes = await db.prestacion.findMany({
      where: {
        financiadorId,
        periodo: periodoDe(mes),
        anuladaEn: null,
        ...(profesionalId ? { profesionalId } : {}),
      },
      select: SELECT_SESION,
      orderBy: [{ fecha: 'asc' }],
    });
    const revisadas = await this.revisar(db, f, mes, delMes);

    const sesiones = delMes
      .map((s) => {
        const fecha = fechaEfectiva(s);
        const nac = aFechaSolo(s.paciente.fechaNacimiento);
        return {
          prestacionId: s.id,
          fechaReal: aFechaSolo(s.fecha)!,
          fecha,
          paciente: {
            id: s.paciente.id,
            nombre: s.paciente.nombre,
            apellido: s.paciente.apellido,
            dni: s.paciente.dni,
            nroAfiliado: s.paciente.nroAfiliado,
            edad: nac ? edadEn(nac, fecha) : null,
          },
          profesional: s.profesional,
          orden: s.orden && {
            id: s.orden.id,
            numero: s.orden.numero,
            partes: partesAutorizacion(s.orden.numero, f.corteAutorizacion),
            fechaEmision: aFechaSolo(s.orden.fechaEmision),
            sesiones: s.orden.sesiones,
            posicion: revisadas.posicion.get(s.id) ?? null,
            foto: s.orden.foto?.id ?? null,
          },
          token: s.token,
          tokenCapturadoEn: s.tokenCapturadoEn,
          captura: s.captura?.id ?? null,
          sinToken: f.requiereToken && sinTokenPorEdad(f, nac, fecha),
          estadoCarga: s.estadoCarga,
          cargadaEn: s.cargadaEn,
          motivoRechazo: s.motivoRechazo,
          avisos: revisadas.avisos.get(s.id) ?? [],
        };
      })
      .sort(
        (a, b) =>
          a.paciente.apellido.localeCompare(b.paciente.apellido, 'es') ||
          a.paciente.nombre.localeCompare(b.paciente.nombre, 'es') ||
          a.fecha.localeCompare(b.fecha),
      );

    const listas = sesiones.filter(
      (s) =>
        s.estadoCarga === 'pendiente' &&
        !s.avisos.some((a) => a.nivel === 'bloquea'),
    ).length;
    return {
      mes,
      financiador: f,
      plazo: plazoCarga(mes, hoy, f.diasGraciaCarga),
      resumen: {
        sesiones: sesiones.length,
        listas,
        conFaltantes: sesiones.filter(
          (s) =>
            s.estadoCarga === 'pendiente' &&
            s.avisos.some((a) => a.nivel === 'bloquea'),
        ).length,
        cargadas: sesiones.filter((s) => s.estadoCarga === 'cargada').length,
        rechazadas: sesiones.filter((s) => s.estadoCarga === 'rechazada')
          .length,
      },
      sesiones,
    };
  }

  /**
   * Marca una sesión como cargada en el sistema del financiador (cuenta como
   * presentada), rechazada o pendiente, y guarda su token.
   */
  async marcar(centroId: string, prestacionId: string, dto: MarcarCargaDto) {
    const db = this.db(centroId);
    const s = await db.prestacion.findUnique({
      where: { id: prestacionId },
      select: {
        id: true,
        fecha: true,
        periodo: true,
        fechaDeclarada: true,
        facturaId: true,
        anuladaEn: true,
        financiadorId: true,
      },
    });
    if (!s || !s.financiadorId)
      throw new NotFoundException('Sesión no encontrada');
    if (s.anuladaEn) throw new BadRequestException('La sesión está anulada');
    const data: Prisma.PrestacionUpdateInput = {};
    if (dto.token !== undefined) data.token = dto.token;
    // La hora va con el token: sin token no queda; un token escrito a mano no la tiene.
    if (dto.token === null) data.tokenCapturadoEn = null;
    else if (dto.tokenCapturadoEn !== undefined)
      data.tokenCapturadoEn = dto.tokenCapturadoEn;
    else if (dto.token !== undefined) data.tokenCapturadoEn = null;
    if (dto.estadoCarga) {
      data.estadoCarga = dto.estadoCarga;
      data.motivoRechazo =
        dto.estadoCarga === EstadoCarga.rechazada
          ? (dto.motivoRechazo ?? null)
          : null;
      if (dto.estadoCarga === EstadoCarga.cargada) {
        data.cargadaEn = new Date();
        if (!s.facturaId) {
          data.facturada = true;
          data.periodoFacturacion = s.periodo;
        }
        if (!s.fechaDeclarada) data.fechaDeclarada = s.fecha;
      } else {
        data.cargadaEn = null;
        if (!s.facturaId) {
          data.facturada = false;
          data.periodoFacturacion = null;
        }
      }
    } else if (dto.motivoRechazo !== undefined) {
      data.motivoRechazo = dto.motivoRechazo;
    }
    const { id, ...act } = await db.prestacion.update({
      where: { id: prestacionId },
      data,
      select: {
        id: true,
        token: true,
        tokenCapturadoEn: true,
        estadoCarga: true,
        cargadaEn: true,
        motivoRechazo: true,
      },
    });
    return { prestacionId: id, ...act };
  }

  /**
   * Pacientes de esa obra social con turnos en el mes y la orden que los cubre:
   * a quién hay que pedirle la orden, cuáles esperan autorización y cuáles están listas.
   */
  async pedidos(centroId: string, financiadorId: string, mes: string) {
    const db = this.db(centroId);
    await this.financiador(db, financiadorId);
    const { primero, ultimo } = diasDelMes(mes);
    const zona = await this.zona(centroId);
    const desde = new Date(`${sumarDias(primero, -1)}T00:00:00Z`);
    const hasta = new Date(`${sumarDias(ultimo, 2)}T00:00:00Z`);
    const pacientes = await db.paciente.findMany({
      where: { financiadorId, activo: true },
      select: {
        id: true,
        nombre: true,
        apellido: true,
        dni: true,
        nroAfiliado: true,
        turnos: {
          where: {
            inicio: { gte: desde, lt: hasta },
            estadoAsistencia: { not: EstadoAsistencia.cancelado_profesional },
          },
          select: {
            inicio: true,
            profesional: { select: { id: true, nombre: true, apellido: true } },
          },
          orderBy: { inicio: 'asc' },
        },
        ordenes: {
          where: {
            financiadorId,
            fechaEmision: { lte: dia(ultimo) },
            OR: [{ vence: null }, { vence: { gte: dia(primero) } }],
          },
          select: {
            id: true,
            numero: true,
            fechaEmision: true,
            sesiones: true,
            foto: { select: { id: true } },
            _count: { select: { prestaciones: true } },
          },
          orderBy: { fechaEmision: 'asc' },
        },
      },
      orderBy: [{ apellido: 'asc' }, { nombre: 'asc' }],
    });
    return (
      pacientes
        .map((p) => {
          const turnos = p.turnos.filter((t) => {
            const f = aLocal(t.inicio, zona).fecha;
            return f >= primero && f <= ultimo;
          });
          const orden =
            p.ordenes.find((o) => o._count.prestaciones < o.sesiones) ??
            p.ordenes.at(-1) ??
            null;
          const estado = !orden
            ? 'pedir'
            : !orden.numero
              ? 'esperando'
              : orden._count.prestaciones >= orden.sesiones
                ? 'agotada'
                : 'lista';
          const profesionales = new Map(
            turnos.map((t) => [t.profesional.id, t.profesional]),
          );
          return {
            paciente: {
              id: p.id,
              nombre: p.nombre,
              apellido: p.apellido,
              dni: p.dni,
              nroAfiliado: p.nroAfiliado,
            },
            profesionales: [...profesionales.values()],
            turnos: turnos.length,
            orden: orden && {
              id: orden.id,
              numero: orden.numero,
              fechaEmision: aFechaSolo(orden.fechaEmision),
              sesiones: orden.sesiones,
              usadas: orden._count.prestaciones,
              foto: orden.foto?.id ?? null,
            },
            estado,
          };
        })
        // Con turnos en el mes, o con una orden emitida en el mes (pedida o no).
        .filter(
          (p) => p.turnos > 0 || (p.orden?.fechaEmision ?? '').startsWith(mes),
        )
    );
  }

  /** Por profesional: sesiones del mes y cuántas se cargaron, faltan o se rechazaron. */
  async resumen(centroId: string, financiadorId: string, mes: string) {
    const db = this.db(centroId);
    const f = await this.financiador(db, financiadorId);
    const sesiones = await db.prestacion.findMany({
      where: { financiadorId, periodo: periodoDe(mes), anuladaEn: null },
      select: SELECT_SESION,
    });
    const revisadas = await this.revisar(db, f, mes, sesiones);
    const filas = new Map<
      string,
      {
        profesional: FilaSesion['profesional'];
        ordenes: Set<string>;
        sesiones: number;
        cargadas: number;
        pendientes: number;
        conFaltantes: number;
        rechazadas: number;
      }
    >();
    for (const s of sesiones) {
      const r = filas.get(s.profesionalId) ?? {
        profesional: s.profesional,
        ordenes: new Set<string>(),
        sesiones: 0,
        cargadas: 0,
        pendientes: 0,
        conFaltantes: 0,
        rechazadas: 0,
      };
      filas.set(s.profesionalId, r);
      r.sesiones++;
      if (s.ordenId) r.ordenes.add(s.ordenId);
      if (s.estadoCarga === EstadoCarga.cargada) r.cargadas++;
      else if (s.estadoCarga === EstadoCarga.rechazada) r.rechazadas++;
      else {
        r.pendientes++;
        if (revisadas.avisos.get(s.id)?.some((a) => a.nivel === 'bloquea'))
          r.conFaltantes++;
      }
    }
    return [...filas.values()]
      .map(({ ordenes, ...r }) => ({ ...r, ordenes: ordenes.size }))
      .sort((a, b) =>
        a.profesional.apellido.localeCompare(b.profesional.apellido, 'es'),
      );
  }

  /**
   * PDF con las sesiones del mes de los pacientes que no usan token (por edad),
   * con lugar para la firma en cada una, para presentar en papel.
   */
  async planilla(
    centroId: string,
    financiadorId: string,
    q: z.infer<typeof planillaSchema>,
  ) {
    const db = this.db(centroId);
    const f = await this.financiador(db, financiadorId);
    const centro = await this.prisma.centro.findUniqueOrThrow({
      where: { id: centroId },
      select: { nombre: true },
    });
    const sesiones = await db.prestacion.findMany({
      where: {
        financiadorId,
        periodo: periodoDe(q.mes),
        anuladaEn: null,
        estadoCarga: { not: EstadoCarga.rechazada },
        ...(q.profesionalId ? { profesionalId: q.profesionalId } : {}),
        ...(q.pacienteId ? { pacienteId: q.pacienteId } : {}),
      },
      select: SELECT_SESION,
      orderBy: [{ fecha: 'asc' }],
    });
    const grupos = new Map<
      string,
      {
        paciente: FilaSesion['paciente'];
        profesional: FilaSesion['profesional'];
        autorizacion: string | null;
        fechas: string[];
      }
    >();
    for (const s of sesiones) {
      const fecha = fechaEfectiva(s);
      if (!sinTokenPorEdad(f, aFechaSolo(s.paciente.fechaNacimiento), fecha))
        continue;
      const k = `${s.pacienteId}|${s.profesionalId}`;
      const g = grupos.get(k) ?? {
        paciente: s.paciente,
        profesional: s.profesional,
        autorizacion: s.orden?.numero ?? null,
        fechas: [],
      };
      grupos.set(k, g);
      g.fechas.push(fecha);
    }
    const datos = await pdfPlanilla({
      centro: centro.nombre,
      financiador: f.nombre,
      codigoPrestacion: f.codigoPrestacion,
      mes: q.mes,
      pacientes: [...grupos.values()]
        .sort((a, b) =>
          a.paciente.apellido.localeCompare(b.paciente.apellido, 'es'),
        )
        .map((g) => ({
          nombre: `${g.paciente.apellido}, ${g.paciente.nombre}`,
          dni: g.paciente.dni,
          afiliado: g.paciente.nroAfiliado,
          profesional: `${g.profesional.nombre} ${g.profesional.apellido}`,
          autorizacion: g.autorizacion,
          fechas: g.fechas.sort(),
        })),
    });
    const nombre = `planilla-${f.nombre.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${q.mes}.pdf`;
    return { nombre, datos };
  }

  // ───────── Internos ─────────

  /**
   * Avisos de cada sesión (con las sesiones vecinas del mes anterior y el
   * siguiente para las semanas que cruzan) y su lugar dentro de su orden.
   */
  private async revisar(
    db: ClienteDeCentro,
    f: Reglas,
    mes: string,
    delMes: FilaSesion[],
  ) {
    const { primero, ultimo } = diasDelMes(mes);
    const pacientes = [...new Set(delMes.map((s) => s.pacienteId))];
    const vecinas = pacientes.length
      ? await db.prestacion.findMany({
          where: {
            financiadorId: f.id,
            anuladaEn: null,
            pacienteId: { in: pacientes },
            periodo: { not: periodoDe(mes) },
            fecha: {
              gte: dia(sumarDias(primero, -7)),
              lte: dia(sumarDias(ultimo, 7)),
            },
          },
          select: SELECT_SESION,
        })
      : [];
    const ordenes = [
      ...new Set(delMes.map((s) => s.ordenId).filter((x): x is string => !!x)),
    ];
    const deOrdenes = ordenes.length
      ? await db.prestacion.findMany({
          where: { ordenId: { in: ordenes } },
          select: { id: true, ordenId: true },
          orderBy: [{ fecha: 'asc' }, { creadaEn: 'asc' }],
        })
      : [];
    const posicion = new Map<string, number>();
    const cuenta = new Map<string, number>();
    for (const p of deOrdenes) {
      const n = (cuenta.get(p.ordenId!) ?? 0) + 1;
      cuenta.set(p.ordenId!, n);
      posicion.set(p.id, n);
    }
    const aCarga = (s: FilaSesion): SesionCarga => ({
      id: s.id,
      pacienteId: s.pacienteId,
      fecha: fechaEfectiva(s),
      token: s.token,
      fechaNacimiento: aFechaSolo(s.paciente.fechaNacimiento),
      estadoCarga: s.estadoCarga,
      orden: s.orden && {
        id: s.orden.id,
        numero: s.orden.numero,
        emision: aFechaSolo(s.orden.fechaEmision)!,
        vence: aFechaSolo(s.orden.vence),
        sesiones: s.orden.sesiones,
      },
      posicion: posicion.get(s.id) ?? null,
    });
    // revisarSesiones solo devuelve avisos de las sesiones cuya fecha cae en
    // el mes; una declarada en otro mes se revisa con su propio mes.
    const todas = [...delMes, ...vecinas].map(aCarga);
    const avisos = new Map(revisarSesiones(f, mes, todas));
    for (const s of delMes) {
      const fecha = fechaEfectiva(s);
      if (!avisos.has(s.id))
        avisos.set(
          s.id,
          revisarSesiones(f, fecha.slice(0, 7), todas).get(s.id) ?? [],
        );
    }
    return { avisos, posicion };
  }

  private async financiador(db: ClienteDeCentro, id: string): Promise<Reglas> {
    const f = await db.financiador.findUnique({
      where: { id },
      select: SELECT_REGLAS,
    });
    if (!f) throw new NotFoundException('Obra social no encontrada');
    return f;
  }

  private async zona(centroId: string): Promise<string> {
    const c = await this.prisma.centro.findUniqueOrThrow({
      where: { id: centroId },
      select: { zonaHoraria: true },
    });
    return c.zonaHoraria;
  }

  private async hoy(centroId: string): Promise<string> {
    return aLocal(new Date(), await this.zona(centroId)).fecha;
  }

  private db(centroId: string): ClienteDeCentro {
    return this.prisma.paraCentro(centroId);
  }
}

@ApiTags('obras sociales')
@ApiBearerAuth()
@RequiereModulo(Modulo.obras_sociales)
@Roles(Rol.admin, Rol.recepcion)
@Controller('obras-sociales')
export class ObrasSocialesController {
  constructor(private readonly os: ObrasSocialesService) {}

  /** Obras sociales activas con lo pendiente de cargar en el mes y su plazo. */
  @Get()
  tablero(
    @CentroActual() centroId: string,
    @Query({ schema: mesSchema }) q: z.infer<typeof mesSchema>,
  ) {
    return this.os.tablero(centroId, q.mes);
  }

  @Get(':id/carga')
  carga(
    @CentroActual() centroId: string,
    @Param('id', { schema: idParam }) id: string,
    @Query({ schema: cargaSchema }) q: z.infer<typeof cargaSchema>,
  ) {
    return this.os.carga(centroId, id, q.mes, q.profesionalId);
  }

  @Get(':id/pedidos')
  pedidos(
    @CentroActual() centroId: string,
    @Param('id', { schema: idParam }) id: string,
    @Query({ schema: mesSchema }) q: z.infer<typeof mesSchema>,
  ) {
    return this.os.pedidos(centroId, id, q.mes);
  }

  @Get(':id/resumen')
  resumen(
    @CentroActual() centroId: string,
    @Param('id', { schema: idParam }) id: string,
    @Query({ schema: mesSchema }) q: z.infer<typeof mesSchema>,
  ) {
    return this.os.resumen(centroId, id, q.mes);
  }

  @Get(':id/planilla')
  async planilla(
    @CentroActual() centroId: string,
    @Param('id', { schema: idParam }) id: string,
    @Query({ schema: planillaSchema }) q: z.infer<typeof planillaSchema>,
  ) {
    const { nombre, datos } = await this.os.planilla(centroId, id, q);
    return new StreamableFile(datos, {
      type: 'application/pdf',
      disposition: `inline; filename="${nombre}"`,
    });
  }

  /** Marca la carga de una sesión (cargada, rechazada o pendiente) y su token. */
  @Patch('sesiones/:prestacionId')
  @ApiBodyZod(marcarCargaSchema)
  marcar(
    @CentroActual() centroId: string,
    @Param('prestacionId', { schema: idParam }) id: string,
    @Body({ schema: marcarCargaSchema }) dto: MarcarCargaDto,
  ) {
    return this.os.marcar(centroId, id, dto);
  }
}

@Module({
  imports: [NotasModule],
  controllers: [
    ObrasSocialesController,
    FotosCargaController,
    CruceController,
    TokensGuardadosController,
  ],
  providers: [
    ObrasSocialesService,
    FotosCargaService,
    CruceService,
    TokensGuardadosService,
  ],
})
export class ObrasSocialesModule {}
