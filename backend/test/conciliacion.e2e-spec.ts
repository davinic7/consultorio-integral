import 'dotenv/config';
import { TODOS_LOS_MODULOS } from './ayudas.js';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { hashPassword } from '../src/auth/password.js';
import { Modulo, PrismaClient, Rol } from '../src/generated/prisma/client.js';
import { adaptadorPg } from '../src/prisma/adaptador.js';

const url = process.env.TEST_DATABASE_URL;
const CLAVE = 'clave-de-prueba-123';
const MES = '2026-10';

type Cantidad = { sesiones: number; monto: number };
type Fila = {
  profesional: { id: string; apellido: string };
  financiador: { nombre: string } | null;
  asistidas: Cantidad;
  sinRegistrar: number;
  facturadas: Cantidad & { otroPeriodo: number };
  cobradas: Cantidad;
  sinFacturar: Cantidad;
  sinCobrar: Cantidad;
};
type Conciliacion = {
  filas: Fila[];
  totales: Omit<Fila, 'profesional' | 'financiador'>;
  cobradoEnElMes: { pagos: number; monto: number; deOtrosMeses: number };
  sinFacturar: {
    fecha: string;
    sinRegistrar: boolean;
    paciente: { apellido: string };
  }[];
  otroPeriodo: { fecha: string; periodoFacturacion: string }[];
};

const nombreFila = (f: Fila) =>
  `${f.profesional.apellido}/${f.financiador?.nombre ?? 'Particular'}`;

describe.skipIf(!url)('Conciliación (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaClient;
  const tokens: Record<string, string> = {};
  const ids: Record<string, string> = {};

  const http = () => request(app.getHttpServer());
  const como = (quien: string) => ({
    Authorization: `Bearer ${tokens[quien]}`,
  });
  const conciliacion = async (quien: string, filtros = '', mes = MES) =>
    (
      await http()
        .get(`/api/v1/conciliacion?mes=${mes}${filtros}`)
        .set(como(quien))
        .expect(200)
    ).body as Conciliacion;

  async function turno(
    pacienteId: string,
    profesionalId: string,
    fecha: string,
  ) {
    return (
      await prisma.turno.create({
        data: {
          centroId: ids.a,
          pacienteId,
          profesionalId,
          inicio: new Date(`${fecha}T10:00:00Z`),
          fin: new Date(`${fecha}T10:45:00Z`),
        },
      })
    ).id;
  }
  async function presente(turnoId: string) {
    await http()
      .post(`/api/v1/turnos/${turnoId}/asistencia`)
      .set(como('recep@a.com'))
      .send({ estado: 'presente' })
      .expect(200);
    return (await prisma.prestacion.findFirstOrThrow({ where: { turnoId } }))
      .id;
  }

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.LOGIN_LIMITE_POR_MIN = '1000';
    prisma = new PrismaClient({ adapter: adaptadorPg(url!) });
    await prisma.$executeRawUnsafe(
      'TRUNCATE centros, planes, usuarios RESTART IDENTITY CASCADE',
    );
    const full = await prisma.plan.create({
      data: {
        codigo: 'full',
        nombre: 'Full',
        precioMensual: 0,
        modulos: TODOS_LOS_MODULOS,
      },
    });
    const plan = (codigo: string, modulos: Modulo[]) =>
      prisma.plan.create({
        data: {
          codigo,
          nombre: codigo,
          precioMensual: 0,
          modulos: { create: modulos.map((modulo) => ({ modulo })) },
        },
      });
    const M = Modulo;
    // Los módulos de los planes reales (ver prisma/seed.ts).
    const individualIntermedio = await plan('individual-intermedio', [
      M.agenda,
      M.asistencia,
      M.pacientes,
      M.notas,
      M.cobros,
      M.facturacion_arca,
    ]);
    const centroIntermedio = await plan('centro-intermedio', [
      M.agenda,
      M.asistencia,
      M.pacientes,
      M.notas,
      M.salas,
      M.cobros,
      M.liquidacion,
      M.conciliacion,
    ]);
    const a = await prisma.centro.create({
      data: { nombre: 'A', slug: 'a', planId: full.id, zonaHoraria: 'UTC' },
    });
    const b = await prisma.centro.create({
      data: {
        nombre: 'B',
        slug: 'b',
        planId: individualIntermedio.id,
        zonaHoraria: 'UTC',
      },
    });
    const c = await prisma.centro.create({
      data: {
        nombre: 'C',
        slug: 'c',
        planId: centroIntermedio.id,
        zonaHoraria: 'UTC',
      },
    });
    ids.a = a.id;
    const passwordHash = await hashPassword(CLAVE);
    const usuarios: Record<string, string> = {};
    for (const [email, centroId, rol] of [
      ['admin@a.com', a.id, Rol.admin],
      ['recep@a.com', a.id, Rol.recepcion],
      ['prof@a.com', a.id, Rol.profesional],
      ['admin@b.com', b.id, Rol.admin],
      ['admin@c.com', c.id, Rol.admin],
    ] as const) {
      const u = await prisma.usuario.create({
        data: { email, nombre: email, passwordHash },
      });
      usuarios[email] = u.id;
      await prisma.miembro.create({ data: { centroId, usuarioId: u.id, rol } });
    }
    const prof = async (apellido: string, usuarioId?: string) =>
      (
        await prisma.profesional.create({
          data: {
            centroId: a.id,
            nombre: 'P',
            apellido,
            disciplina: 'Psicología',
            usuarioId,
          },
        })
      ).id;
    ids.uno = await prof('Uno', usuarios['prof@a.com']);
    ids.dos = await prof('Dos');
    ids.osep = (
      await prisma.financiador.create({
        data: { centroId: a.id, nombre: 'OSEP', tipo: 'obra_social' },
      })
    ).id;
    const paciente = async (apellido: string, financiadorId?: string) =>
      (
        await prisma.paciente.create({
          data: { centroId: a.id, nombre: 'X', apellido, financiadorId },
        })
      ).id;
    ids.ana = await paciente('Ana', ids.osep);
    ids.juan = await paciente('Juan');
    for (const [financiadorId, monto] of [
      [null, 10000],
      [ids.osep, 8000],
    ] as const)
      await prisma.precio.create({
        data: {
          centroId: a.id,
          financiadorId,
          monto,
          vigenteDesde: new Date('2026-01-01T00:00:00Z'),
        },
      });

    const { AppModule } = await import('../src/app.module.js');
    const { setupApp } = await import('../src/setup-app.js');
    const modulo = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = modulo.createNestApplication();
    setupApp(app);
    await app.init();
    for (const quien of Object.keys(usuarios)) {
      const res = await http()
        .post('/api/v1/auth/login')
        .send({ email: quien, password: CLAVE });
      tokens[quien] = res.body.accessToken;
    }

    // Uno: dos sesiones de Ana (OSEP) y una de Juan (particular).
    ids.prAna1 = await presente(await turno(ids.ana, ids.uno, '2026-10-05'));
    ids.prAna2 = await presente(await turno(ids.ana, ids.uno, '2026-10-12'));
    ids.prJuan = await presente(await turno(ids.juan, ids.uno, '2026-10-06'));
    // Dos: una sesión de Ana y una presente sin registrar (de antes de cobros).
    await presente(await turno(ids.ana, ids.dos, '2026-10-07'));
    await prisma.turno.update({
      where: { id: await turno(ids.ana, ids.dos, '2026-10-20') },
      data: { estadoAsistencia: 'presente' },
    });

    // Ana 05/10 se factura en octubre y se cobra en noviembre; Ana 12/10, en noviembre.
    await http()
      .post('/api/v1/prestaciones/facturar')
      .set(como('recep@a.com'))
      .send({ ids: [ids.prAna1], periodo: '2026-10' })
      .expect(200, { actualizadas: 1 });
    await http()
      .post('/api/v1/prestaciones/facturar')
      .set(como('recep@a.com'))
      .send({ ids: [ids.prAna2], periodo: '2026-11' })
      .expect(200, { actualizadas: 1 });
    await http()
      .post(`/api/v1/prestaciones/${ids.prAna1}/pagos`)
      .set(como('recep@a.com'))
      .send({ medio: 'transferencia', fecha: '2026-11-03' })
      .expect(201);
    // Juan paga en el momento y no se factura.
    await http()
      .post(`/api/v1/prestaciones/${ids.prJuan}/pagos`)
      .set(como('recep@a.com'))
      .send({ medio: 'efectivo', fecha: '2026-10-06' })
      .expect(201);
  });

  afterAll(async () => {
    await app?.close();
    await prisma?.$disconnect();
  });

  it('compara asistidas, facturadas y cobradas por profesional y cobertura', async () => {
    const r = await conciliacion('admin@a.com');
    expect(r.filas.map(nombreFila)).toEqual([
      'Dos/OSEP',
      'Uno/OSEP',
      'Uno/Particular',
    ]);
    expect(r.filas[0]).toMatchObject({
      asistidas: { sesiones: 2, monto: 8000 },
      sinRegistrar: 1,
      facturadas: { sesiones: 0, monto: 0, otroPeriodo: 0 },
      sinFacturar: { sesiones: 2, monto: 8000 },
    });
    expect(r.filas[1]).toMatchObject({
      asistidas: { sesiones: 2, monto: 16000 },
      facturadas: { sesiones: 2, monto: 16000, otroPeriodo: 1 },
      cobradas: { sesiones: 1, monto: 8000 },
      sinFacturar: { sesiones: 0, monto: 0 },
      sinCobrar: { sesiones: 1, monto: 8000 },
    });
    expect(r.filas[2]).toMatchObject({
      asistidas: { sesiones: 1, monto: 10000 },
      cobradas: { sesiones: 1, monto: 10000 },
      sinFacturar: { sesiones: 1, monto: 10000 },
      sinCobrar: { sesiones: 0, monto: 0 },
    });
    expect(r.totales).toMatchObject({
      asistidas: { sesiones: 5, monto: 34000 },
      facturadas: { sesiones: 2, monto: 16000, otroPeriodo: 1 },
      cobradas: { sesiones: 2, monto: 18000 },
      sinFacturar: { sesiones: 3, monto: 18000 },
      sinCobrar: { sesiones: 1, monto: 8000 },
    });
  });

  it('detalla lo sin facturar y lo facturado en otro período', async () => {
    const r = await conciliacion('recep@a.com');
    expect(r.sinFacturar.map((s) => [s.fecha, s.sinRegistrar])).toEqual([
      ['2026-10-06', false],
      ['2026-10-07', false],
      ['2026-10-20', true],
    ]);
    expect(r.otroPeriodo).toMatchObject([
      { fecha: '2026-10-12', periodoFacturacion: '2026-11' },
    ]);
  });

  it('informa aparte lo cobrado en el mes según la fecha del pago', async () => {
    expect((await conciliacion('admin@a.com')).cobradoEnElMes).toEqual({
      pagos: 1,
      monto: 10000,
      deOtrosMeses: 0,
    });
    const noviembre = await conciliacion('admin@a.com', '', '2026-11');
    expect(noviembre.filas).toEqual([]);
    expect(noviembre.cobradoEnElMes).toEqual({
      pagos: 1,
      monto: 8000,
      deOtrosMeses: 8000,
    });
  });

  it('filtra por profesional y por cobertura', async () => {
    const deUno = await conciliacion(
      'admin@a.com',
      `&profesionalId=${ids.uno}`,
    );
    expect(deUno.filas.map(nombreFila)).toEqual(['Uno/OSEP', 'Uno/Particular']);
    const particular = await conciliacion(
      'admin@a.com',
      '&financiadorId=particular',
    );
    expect(particular.filas.map(nombreFila)).toEqual(['Uno/Particular']);
    expect(particular.cobradoEnElMes.monto).toBe(10000);
    const osep = await conciliacion(
      'admin@a.com',
      `&financiadorId=${ids.osep}`,
    );
    expect(osep.filas.map(nombreFila)).toEqual(['Dos/OSEP', 'Uno/OSEP']);
    // La presente sin registrar entra por la cobertura del paciente.
    expect(osep.totales.sinRegistrar).toBe(1);
  });

  it('el profesional ve solo lo suyo, aunque pida otro', async () => {
    const r = await conciliacion('prof@a.com', `&profesionalId=${ids.dos}`);
    expect(r.filas.map(nombreFila)).toEqual(['Uno/OSEP', 'Uno/Particular']);
  });

  it('desmarcar borra el período; corregirlo pide que esté facturada', async () => {
    await http()
      .post('/api/v1/prestaciones/facturar')
      .set(como('recep@a.com'))
      .send({ ids: [ids.prAna2], facturada: false })
      .expect(200, { actualizadas: 1 });
    const fila = await prisma.prestacion.findUniqueOrThrow({
      where: { id: ids.prAna2 },
    });
    expect(fila).toMatchObject({ facturada: false, periodoFacturacion: null });

    await http()
      .patch(`/api/v1/prestaciones/${ids.prAna2}`)
      .set(como('recep@a.com'))
      .send({ facturada: true })
      .expect(400);
    await http()
      .patch(`/api/v1/prestaciones/${ids.prAna2}`)
      .set(como('recep@a.com'))
      .send({ periodoFacturacion: '2026-11' })
      .expect(409);
    const res = await http()
      .patch(`/api/v1/prestaciones/${ids.prAna2}`)
      .set(como('recep@a.com'))
      .send({ facturada: true, periodoFacturacion: '2026-11' })
      .expect(200);
    expect(res.body).toMatchObject({
      facturada: true,
      periodoFacturacion: '2026-11',
    });
  });

  it('el período de facturación no cambia la liquidación', async () => {
    const liquidacion = async () =>
      (
        await http()
          .get(`/api/v1/liquidaciones?mes=${MES}`)
          .set(como('admin@a.com'))
          .expect(200)
      ).body;
    const antes = await liquidacion();
    await http()
      .patch(`/api/v1/prestaciones/${ids.prAna2}`)
      .set(como('recep@a.com'))
      .send({ periodoFacturacion: '2026-12' })
      .expect(200);
    await http()
      .post('/api/v1/prestaciones/facturar')
      .set(como('recep@a.com'))
      .send({ ids: [ids.prJuan], periodo: '2026-10' })
      .expect(200);
    expect(await liquidacion()).toEqual(antes);
    // Vuelve como estaba para no depender del orden.
    await http()
      .post('/api/v1/prestaciones/facturar')
      .set(como('recep@a.com'))
      .send({ ids: [ids.prJuan], facturada: false })
      .expect(200);
  });

  it('el módulo va con el plan: Individual Intermedio no entra; Centro Intermedio, sí', async () => {
    await http()
      .get(`/api/v1/conciliacion?mes=${MES}`)
      .set(como('admin@b.com'))
      .expect(403);
    const c = await conciliacion('admin@c.com');
    expect(c.filas).toEqual([]);
  });
});
