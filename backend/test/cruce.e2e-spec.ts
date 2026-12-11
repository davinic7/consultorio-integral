import 'dotenv/config';
import { TODOS_LOS_MODULOS } from './ayudas.js';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { hashPassword } from '../src/auth/password.js';
import { PrismaClient, Rol } from '../src/generated/prisma/client.js';
import { adaptadorPg } from '../src/prisma/adaptador.js';

const url = process.env.TEST_DATABASE_URL;
const CLAVE = 'clave-de-prueba-123';

interface Fila {
  atendidas: number;
  presentadas: number;
  rechazadas: number;
  sinPresentar: number;
  sinValor: number;
  esperado: number;
  netoEsperado: number;
  pagadoBruto: number;
  descuentos: number;
  pagadoNeto: number;
  diferencia: number | null;
  cobradoSesiones: number;
  estado: string | null;
}
interface Cruce {
  financiador: Record<string, unknown>;
  desde: string;
  hasta: string;
  hoy: string;
  periodos: {
    mes: string;
    esperadoPara: string | null;
    total: Fila;
    profesionales: (Fila & { profesional: { apellido: string } })[];
    pagos: { id: string; profesional: unknown; sesionesCobradas: number }[];
  }[];
}

describe.skipIf(!url)('Obras sociales: cruce de pagos (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaClient;
  const tokens: Record<string, string> = {};
  const ids: Record<string, string> = {};

  const http = () => request(app.getHttpServer());
  const como = (quien: string) => ({
    Authorization: `Bearer ${tokens[quien]}`,
  });
  const cruce = async () =>
    (
      await http()
        .get(
          `/api/v1/obras-sociales/${ids.osep}/cruce?desde=2026-09&hasta=2026-12`,
        )
        .set(como('recep@a.com'))
        .expect(200)
    ).body as Cruce;
  const fila = (c: Cruce, mes: string, apellido: string) =>
    c.periodos
      .find((p) => p.mes === mes)!
      .profesionales.find((f) => f.profesional.apellido === apellido)!;

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.LOGIN_LIMITE_POR_MIN = '1000';
    prisma = new PrismaClient({ adapter: adaptadorPg(url!) });
    await prisma.$executeRawUnsafe(
      'TRUNCATE centros, planes, usuarios RESTART IDENTITY CASCADE',
    );
    const plan = await prisma.plan.create({
      data: {
        codigo: 'integral',
        nombre: 'Integral',
        precioMensual: 0,
        modulos: TODOS_LOS_MODULOS,
      },
    });
    const a = await prisma.centro.create({
      data: { nombre: 'A', slug: 'a', planId: plan.id },
    });
    const b = await prisma.centro.create({
      data: { nombre: 'B', slug: 'b', planId: plan.id },
    });
    ids.centroA = a.id;
    const passwordHash = await hashPassword(CLAVE);
    for (const [email, centroId, rol] of [
      ['admin@a.com', a.id, Rol.admin],
      ['recep@a.com', a.id, Rol.recepcion],
      ['prof@a.com', a.id, Rol.profesional],
      ['admin@b.com', b.id, Rol.admin],
    ] as const) {
      const u = await prisma.usuario.create({
        data: { email, nombre: email, passwordHash },
      });
      await prisma.miembro.create({ data: { centroId, usuarioId: u.id, rol } });
    }
    const profesional = async (nombre: string, apellido: string) =>
      (
        await prisma.profesional.create({
          data: { centroId: a.id, nombre, apellido, disciplina: 'Psicología' },
        })
      ).id;
    ids.paz = await profesional('Pablo', 'Paz');
    ids.arias = await profesional('Ana', 'Arias');
    ids.osep = (
      await prisma.financiador.create({
        data: { centroId: a.id, nombre: 'OSEP', tipo: 'obra_social' },
      })
    ).id;
    const paciente = async (nombre: string, profesionalId: string) => {
      const p = await prisma.paciente.create({
        data: {
          centroId: a.id,
          nombre,
          apellido: 'Test',
          financiadorId: ids.osep,
          nroAfiliado: nombre,
        },
      });
      await prisma.pacienteProfesional.create({
        data: { centroId: a.id, pacienteId: p.id, profesionalId },
      });
      return p.id;
    };
    ids.juan = await paciente('Juan', ids.paz);
    ids.rosa = await paciente('Rosa', ids.paz);
    ids.luis = await paciente('Luis', ids.arias);

    const { AppModule } = await import('../src/app.module.js');
    const { setupApp } = await import('../src/setup-app.js');
    const modulo = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = modulo.createNestApplication();
    setupApp(app);
    await app.init();
    for (const quien of [
      'admin@a.com',
      'recep@a.com',
      'prof@a.com',
      'admin@b.com',
    ]) {
      const res = await http()
        .post('/api/v1/auth/login')
        .send({ email: quien, password: CLAVE });
      tokens[quien] = res.body.accessToken;
    }

    // Valor de la sesión de OSEP: $10.000 desde septiembre.
    await http()
      .post('/api/v1/precios')
      .set(como('admin@a.com'))
      .send({
        financiadorId: ids.osep,
        monto: 10000,
        vigenteDesde: '2026-09-01',
      })
      .expect(201);

    const presente = async (
      pacienteId: string,
      profesionalId: string,
      fecha: string,
    ) => {
      const t = await http()
        .post('/api/v1/turnos')
        .set(como('admin@a.com'))
        .send({
          pacienteId,
          profesionalId,
          fecha,
          hora: '09:00',
          duracionMin: 45,
        })
        .expect(201);
      await http()
        .post(`/api/v1/turnos/${t.body.id}/asistencia`)
        .set(como('recep@a.com'))
        .send({ estado: 'presente' })
        .expect(200);
      return t.body.id as string;
    };
    // Octubre: Paz atiende 3 (una la rechazan), Arias 1. Noviembre: Paz 1 sin presentar.
    await presente(ids.juan, ids.paz, '2026-10-05');
    await presente(ids.juan, ids.paz, '2026-10-12');
    ids.turnoRechazado = await presente(ids.rosa, ids.paz, '2026-10-06');
    await presente(ids.luis, ids.arias, '2026-10-07');
    await presente(ids.juan, ids.paz, '2026-11-02');
    const octubre = new Date('2026-10-01T00:00:00Z');
    await prisma.prestacion.updateMany({
      where: { periodo: octubre },
      data: { facturada: true, periodoFacturacion: octubre },
    });
    await prisma.prestacion.updateMany({
      where: { turnoId: ids.turnoRechazado },
      data: { estadoCarga: 'rechazada', motivoRechazo: 'Token vencido' },
    });
  });

  afterAll(async () => {
    await app?.close();
    await prisma?.$disconnect();
  });

  it('el admin carga quién paga, el descuento y la espera habitual', async () => {
    const res = await http()
      .patch(`/api/v1/financiadores/${ids.osep}`)
      .set(como('admin@a.com'))
      .send({
        pagaPor: 'Colegio de Psicólogos',
        descuentoPago: 10,
        diasEsperaPago: 60,
      })
      .expect(200);
    expect(res.body).toMatchObject({
      pagaPor: 'Colegio de Psicólogos',
      descuentoPago: 10,
      diasEsperaPago: 60,
    });
    await http()
      .patch(`/api/v1/financiadores/${ids.osep}`)
      .set(como('admin@a.com'))
      .send({ descuentoPago: 100 })
      .expect(400);
    const lista = await http()
      .get('/api/v1/financiadores')
      .set(como('recep@a.com'))
      .expect(200);
    expect(lista.body[0].descuentoPago).toBe(10);
  });

  it('cruza atendidas, presentadas, rechazadas y lo esperado por mes y profesional', async () => {
    const c = await cruce();
    expect(c.financiador).toMatchObject({
      nombre: 'OSEP',
      pagaPor: 'Colegio de Psicólogos',
      descuentoPago: 10,
      diasEsperaPago: 60,
    });
    expect(c.periodos.map((p) => p.mes)).toEqual(['2026-11', '2026-10']);
    const oct = c.periodos[1];
    expect(oct.esperadoPara).toBe('2026-12-30');
    const enPlazo = c.hoy > '2026-12-30' ? 'atrasado' : 'esperando';
    expect(oct.total).toMatchObject({
      atendidas: 4,
      presentadas: 3,
      rechazadas: 1,
      sinPresentar: 0,
      esperado: 30000,
      netoEsperado: 27000,
      pagadoBruto: 0,
      diferencia: null,
      estado: enPlazo,
    });
    expect(oct.profesionales.map((f) => f.profesional.apellido)).toEqual([
      'Arias',
      'Paz',
    ]);
    expect(fila(c, '2026-10', 'Paz')).toMatchObject({
      atendidas: 3,
      presentadas: 2,
      rechazadas: 1,
      esperado: 20000,
      netoEsperado: 18000,
    });
    expect(fila(c, '2026-11', 'Paz')).toMatchObject({
      atendidas: 1,
      presentadas: 0,
      sinPresentar: 1,
      esperado: 0,
      estado: 'sin_presentar',
    });
  });

  it('no da por cobradas las sesiones si el pago no alcanza', async () => {
    const res = await http()
      .post(`/api/v1/obras-sociales/${ids.osep}/pagos`)
      .set(como('recep@a.com'))
      .send({
        mes: '2026-10',
        profesionalId: ids.paz,
        fecha: '2026-12-10',
        montoBruto: 15000,
        darPorCobradas: true,
      })
      .expect(409);
    expect(res.body.message).toContain('no alcanza');
    expect(await prisma.pagoFinanciador.count()).toBe(0);
    await http()
      .post(`/api/v1/obras-sociales/${ids.osep}/pagos`)
      .set(como('recep@a.com'))
      .send({
        mes: '2026-10',
        fecha: '2026-12-10',
        montoBruto: 100,
        descuentos: 200,
      })
      .expect(400);
    await http()
      .post(`/api/v1/obras-sociales/${ids.osep}/pagos`)
      .set(como('recep@a.com'))
      .send({ mes: '2026-10', fecha: '2026-12-10', montoBruto: 0 })
      .expect(400);
  });

  it('registra el pago a un profesional y cobra sus sesiones presentadas', async () => {
    const res = await http()
      .post(`/api/v1/obras-sociales/${ids.osep}/pagos`)
      .set(como('recep@a.com'))
      .send({
        mes: '2026-10',
        profesionalId: ids.paz,
        fecha: '2026-12-10',
        montoBruto: 20000,
        descuentos: 2000,
        sesiones: 2,
        referencia: 'Liq. 10/2026',
        darPorCobradas: true,
      })
      .expect(201);
    expect(res.body.sesionesCobradas).toBe(2);
    ids.pagoPaz = res.body.id;
    const cobros = await prisma.pago.findMany({
      where: { pagoFinanciadorId: ids.pagoPaz },
    });
    expect(cobros).toHaveLength(2);
    expect(cobros.every((p) => p.estado === 'cobrado')).toBe(true);
    expect(cobros[0].observaciones).toBe(
      'Pago de Colegio de Psicólogos por 2026-10',
    );

    const c = await cruce();
    expect(fila(c, '2026-10', 'Paz')).toMatchObject({
      pagadoBruto: 20000,
      descuentos: 2000,
      pagadoNeto: 18000,
      diferencia: 0,
      cobradoSesiones: 20000,
      estado: 'pagado',
    });
    const oct = c.periodos.find((p) => p.mes === '2026-10')!;
    expect(oct.total).toMatchObject({
      pagadoBruto: 20000,
      diferencia: 10000,
      estado: 'pagado_de_menos',
    });
    expect(fila(c, '2026-10', 'Arias').estado).not.toBeNull();
  });

  it('un pago al centro por todos completa el mes', async () => {
    const res = await http()
      .post(`/api/v1/obras-sociales/${ids.osep}/pagos`)
      .set(como('admin@a.com'))
      .send({ mes: '2026-10', fecha: '2026-12-11', montoBruto: 10000 })
      .expect(201);
    expect(res.body.sesionesCobradas).toBe(0);
    ids.pagoCentro = res.body.id;
    const c = await cruce();
    const oct = c.periodos.find((p) => p.mes === '2026-10')!;
    expect(oct.total).toMatchObject({
      pagadoBruto: 30000,
      descuentos: 2000,
      diferencia: 0,
      estado: 'pagado',
    });
    expect(oct.pagos).toHaveLength(2);
    // Arias no tiene pago propio: vale el estado del mes.
    expect(fila(c, '2026-10', 'Arias')).toMatchObject({
      pagadoBruto: 0,
      estado: null,
    });
  });

  it('borrar un pago borra los cobros de sesiones que generó', async () => {
    await http()
      .delete(`/api/v1/obras-sociales/pagos/${ids.pagoPaz}`)
      .set(como('recep@a.com'))
      .expect(204);
    expect(await prisma.pago.count()).toBe(0);
    const c = await cruce();
    expect(fila(c, '2026-10', 'Paz')).toMatchObject({
      pagadoBruto: 0,
      cobradoSesiones: 0,
    });
    await http()
      .delete(`/api/v1/obras-sociales/pagos/${ids.pagoPaz}`)
      .set(como('recep@a.com'))
      .expect(404);
  });

  it('un profesional no lo ve y otro centro no llega', async () => {
    await http()
      .get(`/api/v1/obras-sociales/${ids.osep}/cruce`)
      .set(como('prof@a.com'))
      .expect(403);
    await http()
      .post(`/api/v1/obras-sociales/${ids.osep}/pagos`)
      .set(como('prof@a.com'))
      .send({ mes: '2026-10', fecha: '2026-12-10', montoBruto: 100 })
      .expect(403);
    await http()
      .get(`/api/v1/obras-sociales/${ids.osep}/cruce`)
      .set(como('admin@b.com'))
      .expect(404);
    await http()
      .delete(`/api/v1/obras-sociales/pagos/${ids.pagoCentro}`)
      .set(como('admin@b.com'))
      .expect(404);
    await http()
      .post(`/api/v1/obras-sociales/${ids.osep}/pagos`)
      .set(como('admin@a.com'))
      .send({
        mes: '2026-10',
        profesionalId: '00000000-0000-7000-8000-000000000000',
        fecha: '2026-12-10',
        montoBruto: 100,
      })
      .expect(404);
  });

  it('por defecto muestra los últimos 12 meses', async () => {
    const res = await http()
      .get(`/api/v1/obras-sociales/${ids.osep}/cruce`)
      .set(como('recep@a.com'))
      .expect(200);
    const c = res.body as Cruce;
    expect(c.hasta).toBe(c.hoy.slice(0, 7));
    expect(c.desde < c.hasta).toBe(true);
    await http()
      .get(
        `/api/v1/obras-sociales/${ids.osep}/cruce?desde=2026-12&hasta=2026-10`,
      )
      .set(como('recep@a.com'))
      .expect(400);
  });
});
