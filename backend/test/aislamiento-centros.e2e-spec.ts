import 'dotenv/config';
import { TODOS_LOS_MODULOS } from './ayudas.js';
import { adaptadorPg } from '../src/prisma/adaptador.js';
import { PrismaClient } from '../src/generated/prisma/client.js';
import {
  clienteDeCentro,
  ErrorAislamientoCentro,
} from '../src/prisma/centro.js';

const url = process.env.TEST_DATABASE_URL;

/** Datos de un centro de prueba, creados con su cliente limitado. */
async function sembrarCentro(
  prisma: PrismaClient,
  planId: string,
  slug: string,
) {
  const centro = await prisma.centro.create({
    data: { nombre: slug, slug, planId },
  });
  const db = clienteDeCentro(prisma, centro.id);
  const sala = await db.sala.create({ data: { nombre: 'Sala 1' } as any });
  const profesional = await db.profesional.create({
    data: { nombre: 'Ana', apellido: slug, disciplina: 'Psicología' } as any,
  });
  const paciente = await db.paciente.create({
    data: { nombre: 'Juan', apellido: slug, dni: '30111222' } as any,
  });
  return { centro, db, sala, profesional, paciente };
}

describe.skipIf(!url)('Aislamiento entre centros (PostgreSQL)', () => {
  let prisma: PrismaClient;
  let a: Awaited<ReturnType<typeof sembrarCentro>>;
  let b: Awaited<ReturnType<typeof sembrarCentro>>;

  beforeAll(async () => {
    prisma = new PrismaClient({
      adapter: adaptadorPg(url!),
    });
    await prisma.$executeRawUnsafe(
      'TRUNCATE centros, planes, usuarios RESTART IDENTITY CASCADE',
    );
    const plan = await prisma.plan.create({
      data: {
        codigo: 'test',
        nombre: 'Test',
        precioMensual: 0,
        modulos: TODOS_LOS_MODULOS,
      },
    });
    a = await sembrarCentro(prisma, plan.id, 'centro-a');
    b = await sembrarCentro(prisma, plan.id, 'centro-b');
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it('cada centro ve solo sus pacientes (aunque compartan DNI)', async () => {
    const deA = await a.db.paciente.findMany();
    expect(deA.map((p) => p.id)).toEqual([a.paciente.id]);
    expect(await b.db.paciente.count()).toBe(1);
  });

  it('no encuentra por id un registro de otro centro', async () => {
    expect(
      await a.db.paciente.findUnique({ where: { id: b.paciente.id } }),
    ).toBeNull();
  });

  it('no puede modificar ni borrar registros de otro centro', async () => {
    await expect(
      a.db.paciente.update({
        where: { id: b.paciente.id },
        data: { nombre: 'X' },
      }),
    ).rejects.toMatchObject({ code: 'P2025' });
    const { count } = await a.db.sala.deleteMany({ where: { id: b.sala.id } });
    expect(count).toBe(0);
    expect(await b.db.sala.count()).toBe(1);
  });

  it('acuerdos de alquiler: cada centro ve los suyos y no apunta a un profesional ajeno', async () => {
    const vigenteDesde = new Date('2026-01-01T00:00:00Z');
    await a.db.acuerdoAlquiler.create({
      data: {
        profesionalId: a.profesional.id,
        vigenteDesde,
        porcentaje: 30,
      } as any,
    });
    expect(await a.db.acuerdoAlquiler.count()).toBe(1);
    expect(await b.db.acuerdoAlquiler.count()).toBe(0);
    // La clave compuesta (centro_id, profesional_id) impide cruzar centros.
    await expect(
      a.db.acuerdoAlquiler.create({
        data: {
          profesionalId: b.profesional.id,
          vigenteDesde,
          porcentaje: 1,
        } as any,
      }),
    ).rejects.toBeTruthy();
  });

  it('convenios y pagos a lugares: cada centro ve los suyos y no apuntan a un lugar ajeno', async () => {
    const vigenteDesde = new Date('2026-11-01T00:00:00Z');
    await a.db.convenioLugar.create({
      data: { salaId: a.sala.id, vigenteDesde, porcentaje: 20 } as any,
    });
    await a.db.pagoLugar.create({
      data: {
        salaId: a.sala.id,
        desde: vigenteDesde,
        hasta: new Date('2026-11-30T00:00:00Z'),
        monto: 100,
      } as any,
    });
    expect(await a.db.convenioLugar.count()).toBe(1);
    expect(await b.db.convenioLugar.count()).toBe(0);
    expect(await b.db.pagoLugar.count()).toBe(0);
    await expect(
      a.db.convenioLugar.create({
        data: { salaId: b.sala.id, vigenteDesde, porcentaje: 1 } as any,
      }),
    ).rejects.toBeTruthy();
    // Un paciente no puede tener como lugar habitual una sala de otro centro.
    await expect(
      a.db.paciente.update({
        where: { id: a.paciente.id },
        data: { lugarId: b.sala.id },
      }),
    ).rejects.toBeTruthy();
  });

  it('borradores del expediente: cada centro ve los suyos y no apunta a un paciente ajeno', async () => {
    await a.db.borradorNota.create({
      data: {
        pacienteId: a.paciente.id,
        profesionalId: a.profesional.id,
        texto: 'v1:cifrado',
      } as any,
    });
    expect(await a.db.borradorNota.count()).toBe(1);
    expect(await b.db.borradorNota.count()).toBe(0);
    // La clave compuesta (centro_id, paciente_id) impide cruzar centros.
    await expect(
      a.db.borradorNota.create({
        data: {
          pacienteId: b.paciente.id,
          profesionalId: a.profesional.id,
          texto: 'v1:cifrado',
        } as any,
      }),
    ).rejects.toMatchObject({ code: 'P2003' });
  });

  it('avisos de CUD: cada centro ve los suyos y no apuntan a un paciente ajeno', async () => {
    const usuario = await prisma.usuario.create({
      data: { email: 'avisos-cud@a.com', nombre: 'Avisos', passwordHash: 'x' },
    });
    await a.db.aviso.create({
      data: {
        destinatarioId: usuario.id,
        tipo: 'cud_vencido',
        mensaje: 'aviso de prueba',
        pacienteId: a.paciente.id,
      } as any,
    });
    expect(await a.db.aviso.count({ where: { tipo: 'cud_vencido' } })).toBe(1);
    expect(await b.db.aviso.count({ where: { tipo: 'cud_vencido' } })).toBe(0);
    // La clave compuesta (centro_id, paciente_id) impide cruzar centros.
    await expect(
      a.db.aviso.create({
        data: {
          destinatarioId: usuario.id,
          tipo: 'cud_vencido',
          mensaje: 'aviso de prueba',
          pacienteId: b.paciente.id,
        } as any,
      }),
    ).rejects.toMatchObject({ code: 'P2003' });
  });

  it('Mi jornada: los turnos del día y sus notas son solo del centro', async () => {
    const inicio = new Date('2026-03-02T13:00:00Z');
    const fin = new Date('2026-03-02T13:45:00Z');
    for (const c of [a, b]) {
      const t = await c.db.turno.create({
        data: {
          pacienteId: c.paciente.id,
          profesionalId: c.profesional.id,
          inicio,
          fin,
        } as any,
      });
      await c.db.notaSesion.create({
        data: {
          turnoId: t.id,
          pacienteId: c.paciente.id,
          profesionalId: c.profesional.id,
          texto: 'v1:cifrado',
        } as any,
      });
    }
    // La misma consulta que arma la jornada, desde el centro A.
    const delDia = await a.db.turno.findMany({
      where: { inicio: { lt: fin }, fin: { gt: inicio } },
      include: { prestacion: true, _count: { select: { notasSesion: true } } },
    });
    expect(delDia.map((t) => t.pacienteId)).toEqual([a.paciente.id]);
    expect(delDia[0]._count.notasSesion).toBe(1);
    // Una nota no puede apuntar a un turno de otro centro.
    await expect(
      a.db.notaSesion.create({
        data: {
          turnoId: (await b.db.turno.findFirstOrThrow({ where: { inicio } }))
            .id,
          pacienteId: a.paciente.id,
          profesionalId: a.profesional.id,
          texto: 'v1:cifrado',
        } as any,
      }),
    ).rejects.toMatchObject({ code: 'P2003' });
    // Sin rastro para los casos siguientes, que cuentan turnos.
    for (const c of [a, b]) {
      await c.db.notaSesion.deleteMany({ where: { turno: { inicio } } });
      await c.db.turno.deleteMany({ where: { inicio } });
    }
  });

  it('conciliación: sesiones facturadas y pagos del mes son solo del centro', async () => {
    const inicio = new Date('2026-04-06T13:00:00Z');
    const fin = new Date('2026-04-06T13:45:00Z');
    const periodo = new Date('2026-04-01T00:00:00Z');
    for (const c of [a, b]) {
      const t = await c.db.turno.create({
        data: {
          pacienteId: c.paciente.id,
          profesionalId: c.profesional.id,
          inicio,
          fin,
          estadoAsistencia: 'presente',
        } as any,
      });
      const p = await c.db.prestacion.create({
        data: {
          turnoId: t.id,
          pacienteId: c.paciente.id,
          profesionalId: c.profesional.id,
          fecha: periodo,
          periodo,
          monto: 8000,
          facturada: true,
          periodoFacturacion: periodo,
        } as any,
      });
      await c.db.pago.create({
        data: {
          prestacionId: p.id,
          monto: 8000,
          fecha: periodo,
          medio: 'transferencia',
          estado: 'cobrado',
        } as any,
      });
    }
    // Las mismas consultas que arma la conciliación, desde el centro A.
    const delMes = await a.db.prestacion.findMany({
      where: { periodo, anuladaEn: null },
      include: { pagos: true },
    });
    expect(delMes.map((p) => p.pacienteId)).toEqual([a.paciente.id]);
    const pagos = await a.db.pago.findMany({
      where: {
        estado: 'cobrado',
        fecha: periodo,
        prestacion: { anuladaEn: null },
      },
    });
    expect(pagos).toHaveLength(1);
    // Un pago no puede apuntar a una sesión de otro centro.
    const deB = await b.db.prestacion.findFirstOrThrow({ where: { periodo } });
    await expect(
      a.db.pago.create({
        data: {
          prestacionId: deB.id,
          monto: 1,
          fecha: periodo,
          medio: 'efectivo',
        } as any,
      }),
    ).rejects.toMatchObject({ code: 'P2003' });
    for (const c of [a, b]) {
      await c.db.pago.deleteMany({ where: { fecha: periodo } });
      await c.db.prestacion.deleteMany({ where: { periodo } });
      await c.db.turno.deleteMany({ where: { inicio } });
    }
  });

  it('claves del dictado: cada centro ve las suyas y hay una sola vigente por persona', async () => {
    const usuario = await prisma.usuario.create({
      data: { email: 'dicta@x.com', nombre: 'Dicta', passwordHash: 'x' },
    });
    const clave = (version: number) =>
      ({
        usuarioId: usuario.id,
        version,
        publica: '{}',
        privada: 'v1:x',
      }) as any;
    await a.db.claveDictado.create({ data: clave(1) });
    await b.db.claveDictado.create({ data: clave(1) });
    expect(await a.db.claveDictado.count()).toBe(1);
    expect(
      await b.db.claveDictado.findMany({ where: { usuarioId: usuario.id } }),
    ).toHaveLength(1);
    // La misma persona no puede tener dos vigentes en el mismo centro.
    await expect(
      a.db.claveDictado.create({ data: clave(2) }),
    ).rejects.toMatchObject({
      code: 'P2002',
    });
  });

  it('avisos al celular: preferencias y avisos enviados son de cada centro', async () => {
    const usuario = await prisma.usuario.create({
      data: { email: 'celu@x.com', nombre: 'Celu', passwordHash: 'x' },
    });
    await a.db.preferenciaAvisos.create({
      data: { usuarioId: usuario.id, minutosAntes: 30 } as any,
    });
    await b.db.preferenciaAvisos.create({
      data: { usuarioId: usuario.id, minutosAntes: 60 } as any,
    });
    expect(
      (await a.db.preferenciaAvisos.findMany()).map((p) => p.minutosAntes),
    ).toEqual([30]);
    // Una sola fila por persona y centro.
    await expect(
      a.db.preferenciaAvisos.create({ data: { usuarioId: usuario.id } as any }),
    ).rejects.toMatchObject({ code: 'P2002' });
    await a.db.avisoPushEnviado.create({
      data: { usuarioId: usuario.id, clave: 'resumen:2030-01-01' } as any,
    });
    // La misma clave en otro centro es otro aviso.
    await b.db.avisoPushEnviado.create({
      data: { usuarioId: usuario.id, clave: 'resumen:2030-01-01' } as any,
    });
    expect(await a.db.avisoPushEnviado.count()).toBe(1);
    const { count } = await a.db.avisoPushEnviado.deleteMany({});
    expect(count).toBe(1);
    expect(await b.db.avisoPushEnviado.count()).toBe(1);
  });

  it('rechaza pedir datos de otro centro de forma explícita', async () => {
    await expect(
      a.db.paciente.findMany({ where: { centroId: b.centro.id } }),
    ).rejects.toBeInstanceOf(ErrorAislamientoCentro);
  });

  it('la base rechaza un turno que mezcla datos de dos centros', async () => {
    const inicio = new Date('2026-11-10T13:00:00Z');
    await expect(
      a.db.turno.create({
        data: {
          pacienteId: b.paciente.id, // paciente de otro centro
          profesionalId: a.profesional.id,
          salaId: a.sala.id,
          inicio,
          fin: new Date(inicio.getTime() + 45 * 60_000),
        } as any,
      }),
    ).rejects.toMatchObject({ code: 'P2003' });
  });

  it('crea un turno válido y lo devuelve con sus relaciones', async () => {
    const inicio = new Date('2026-11-10T13:00:00Z');
    const turno = await a.db.turno.create({
      data: {
        pacienteId: a.paciente.id,
        profesionalId: a.profesional.id,
        salaId: a.sala.id,
        inicio,
        fin: new Date(inicio.getTime() + 45 * 60_000),
      } as any,
      include: { paciente: true, sala: true },
    });
    expect(turno.centroId).toBe(a.centro.id);
    expect(turno.paciente.id).toBe(a.paciente.id);
    expect(await b.db.turno.count()).toBe(0);
  });

  it('la base rechaza un turno que termina antes de empezar', async () => {
    const inicio = new Date('2026-11-11T13:00:00Z');
    await expect(
      a.db.turno.create({
        data: {
          pacienteId: a.paciente.id,
          profesionalId: a.profesional.id,
          inicio,
          fin: inicio,
        } as any,
      }),
    ).rejects.toThrow(/turnos_fin_despues_de_inicio/);
  });
});
