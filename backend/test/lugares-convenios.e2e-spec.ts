import 'dotenv/config';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { hashPassword } from '../src/auth/password.js';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { adaptadorPg } from '../src/prisma/adaptador.js';
import { TODOS_LOS_MODULOS } from './ayudas.js';

const url = process.env.TEST_DATABASE_URL;
const CLAVE = 'clave-de-prueba-123';

/**
 * Talita Note, primer paso: lugares presenciales o virtuales, pacientes por lugar
 * y la cuenta de lo que le toca a cada lugar según su convenio.
 */
describe.skipIf(!url)('Lugares y convenios (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaClient;
  let token = '';
  const ids: Record<string, string> = {};

  const http = () => request(app.getHttpServer());
  const como = () => ({ Authorization: `Bearer ${token}` });

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.LOGIN_LIMITE_POR_MIN = '1000';
    prisma = new PrismaClient({ adapter: adaptadorPg(url!) });
    await prisma.$executeRawUnsafe(
      'TRUNCATE centros, planes, usuarios RESTART IDENTITY CASCADE',
    );
    await prisma.plan.create({
      data: {
        codigo: 'individual-prueba',
        nombre: 'Individual',
        precioMensual: 0,
        modulos: TODOS_LOS_MODULOS,
      },
    });
    await prisma.usuario.create({
      data: {
        email: 'sa@x.com',
        nombre: 'SA',
        passwordHash: await hashPassword(CLAVE),
        esSuperadmin: true,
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

    const sa = (
      await http()
        .post('/api/v1/auth/login')
        .send({ email: 'sa@x.com', password: CLAVE })
        .expect(200)
    ).body.accessToken as string;
    await http()
      .post('/api/v1/centros')
      .set({ Authorization: `Bearer ${sa}` })
      .send({
        nombre: 'Lic. Ana Ruiz',
        slug: 'ana-ruiz',
        plan: 'individual-prueba',
        admin: { email: 'ana@x.com', nombre: 'Ana Ruiz', password: CLAVE },
        atiende: { nombre: 'Ana', apellido: 'Ruiz', disciplina: 'Psicología' },
      })
      .expect(201);
    token = (
      await http()
        .post('/api/v1/auth/login')
        .send({ email: 'ana@x.com', password: CLAVE })
        .expect(200)
    ).body.accessToken;
    ids.prof = (
      await prisma.profesional.findFirstOrThrow({
        where: { usuario: { email: 'ana@x.com' } },
      })
    ).id;
  });

  afterAll(async () => {
    await app?.close();
    await prisma?.$disconnect();
  });

  it('arma sus lugares: un centro presencial y la atención virtual', async () => {
    const centro = await http()
      .post('/api/v1/salas')
      .set(como())
      .send({ nombre: 'Renacer', direccion: 'Rivadavia 640' })
      .expect(201);
    expect(centro.body).toMatchObject({ tipo: 'presencial', enlace: null });
    ids.renacer = centro.body.id;

    // El enlace solo puede ser http(s).
    await http()
      .post('/api/v1/salas')
      .set(como())
      .send({
        nombre: 'Virtual',
        tipo: 'virtual',
        enlace: 'javascript:alert(1)',
      })
      .expect(400);
    const virtual = await http()
      .post('/api/v1/salas')
      .set(como())
      .send({
        nombre: 'Virtual',
        tipo: 'virtual',
        enlace: 'https://meet.example.com/ana',
      })
      .expect(201);
    expect(virtual.body).toMatchObject({ tipo: 'virtual' });
    ids.virtual = virtual.body.id;
  });

  it('asigna cada paciente a un lugar y los filtra por lugar', async () => {
    const crear = (nombre: string, lugarId?: string) =>
      http()
        .post('/api/v1/pacientes')
        .set(como())
        .send({
          nombre,
          apellido: 'Paz',
          profesionalIds: [ids.prof],
          ...(lugarId ? { lugarId } : {}),
        });
    const tomas = await crear('Tomás', ids.renacer).expect(201);
    expect(tomas.body.lugar).toMatchObject({
      id: ids.renacer,
      nombre: 'Renacer',
    });
    ids.tomas = tomas.body.id;
    await crear('Lola', ids.virtual).expect(201);
    await crear('Juan').expect(201);
    // Un lugar que no existe: no.
    await crear('Eva', '0190f1c4-0000-7000-8000-000000000000').expect(400);

    const nombres = async (filtro: string) =>
      (
        await http()
          .get(`/api/v1/pacientes?lugarId=${filtro}`)
          .set(como())
          .expect(200)
      ).body.items.map((p: { nombre: string }) => p.nombre);
    expect(await nombres(ids.renacer)).toEqual(['Tomás']);
    expect(await nombres(ids.virtual)).toEqual(['Lola']);
    expect(await nombres('sin')).toEqual(['Juan']);

    // Se puede cambiar o sacar el lugar.
    const sin = await http()
      .patch(`/api/v1/pacientes/${ids.tomas}`)
      .set(como())
      .send({ lugarId: null })
      .expect(200);
    expect(sin.body.lugar).toBeNull();
    await http()
      .patch(`/api/v1/pacientes/${ids.tomas}`)
      .set(como())
      .send({ lugarId: ids.renacer })
      .expect(200);
  });

  it('carga el convenio de cada lugar y lo cambia desde una fecha', async () => {
    await http()
      .put(`/api/v1/lugares/${ids.renacer}/convenios/2026-11-01`)
      .set(como())
      .send({ porcentaje: 150 })
      .expect(400);
    const c = await http()
      .put(`/api/v1/lugares/${ids.renacer}/convenios/2026-11-01`)
      .set(como())
      .send({ porcentaje: 20, frecuencia: 'semanal', nota: 'De lo cobrado' })
      .expect(200);
    expect(c.body).toMatchObject({
      vigenteDesde: '2026-11-01',
      porcentaje: 20,
      frecuencia: 'semanal',
    });
    await http()
      .put(`/api/v1/lugares/${ids.virtual}/convenios/2026-11-01`)
      .set(como())
      .send({ sesionesEquivalentes: 2, frecuencia: 'mensual' })
      .expect(200);
    const lista = await http()
      .get(`/api/v1/lugares/${ids.renacer}/convenios`)
      .set(como())
      .expect(200);
    expect(lista.body).toHaveLength(1);
  });

  it('calcula lo que le toca a cada lugar y lo marca pagado', async () => {
    await http()
      .post('/api/v1/precios')
      .set(como())
      .send({ financiadorId: null, monto: 10000, vigenteDesde: '2026-01-01' })
      .expect(201);
    // Sesión en Renacer el lunes 7/12, cobrada ese día.
    const turno = await http()
      .post('/api/v1/turnos')
      .set(como())
      .send({
        pacienteId: ids.tomas,
        profesionalId: ids.prof,
        salaId: ids.renacer,
        fecha: '2026-12-07',
        hora: '10:00',
        duracionMin: 45,
      })
      .expect(201);
    await http()
      .post(`/api/v1/turnos/${turno.body.id}/asistencia`)
      .set(como())
      .send({ estado: 'presente' })
      .expect(200);
    const prestacion = await prisma.prestacion.findFirstOrThrow({
      where: { turnoId: turno.body.id },
    });
    await http()
      .post(`/api/v1/prestaciones/${prestacion.id}/pagos`)
      .set(como())
      .send({ medio: 'efectivo', fecha: '2026-12-07' })
      .expect(201);

    const cuentas = await http()
      .get('/api/v1/lugares/cuentas?fecha=2026-12-12')
      .set(como())
      .expect(200);
    const renacer = cuentas.body.find(
      (c: { lugar: { id: string } }) => c.lugar.id === ids.renacer,
    );
    expect(renacer.convenio).toMatchObject({ porcentaje: 20 });
    // Período en curso: lunes 7 a domingo 13.
    expect(renacer.periodos[0]).toMatchObject({
      desde: '2026-12-07',
      hasta: '2026-12-13',
      cerrado: false,
      sesiones: 1,
      cobrado: 10000,
      aPasar: 2000,
      pago: null,
    });
    // La semana anterior, cerrada y sin movimiento.
    expect(renacer.periodos[1]).toMatchObject({
      desde: '2026-11-30',
      cerrado: true,
      aPasar: 0,
    });
    // El virtual cobra el valor de 2 sesiones por mes, al precio particular.
    const virtual = cuentas.body.find(
      (c: { lugar: { id: string } }) => c.lugar.id === ids.virtual,
    );
    expect(virtual.periodos[0]).toMatchObject({
      desde: '2026-12-01',
      hasta: '2026-12-31',
      aPasar: 20000,
      faltaPrecio: false,
    });

    const pago = await http()
      .post(`/api/v1/lugares/${ids.renacer}/pagos`)
      .set(como())
      .send({ desde: '2026-12-07', hasta: '2026-12-13', monto: 2000 })
      .expect(201);
    const despues = await http()
      .get('/api/v1/lugares/cuentas?fecha=2026-12-12')
      .set(como())
      .expect(200);
    expect(
      despues.body.find(
        (c: { lugar: { id: string } }) => c.lugar.id === ids.renacer,
      ).periodos[0].pago,
    ).toMatchObject({ monto: 2000 });

    await http()
      .delete(`/api/v1/lugares/pagos/${pago.body.id}`)
      .set(como())
      .expect(204);
    await http()
      .delete(`/api/v1/lugares/${ids.renacer}/convenios/2026-11-01`)
      .set(como())
      .expect(204);
    const sinConvenio = await http()
      .get('/api/v1/lugares/cuentas?fecha=2026-12-12')
      .set(como())
      .expect(200);
    expect(
      sinConvenio.body.find(
        (c: { lugar: { id: string } }) => c.lugar.id === ids.renacer,
      ),
    ).toMatchObject({ convenio: null, periodos: [] });
  });
});
