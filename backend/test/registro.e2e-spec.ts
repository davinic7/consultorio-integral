import 'dotenv/config';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { hashPassword } from '../src/auth/password.js';
import { aLocal } from '../src/common/tiempo.js';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { adaptadorPg } from '../src/prisma/adaptador.js';
import { TODOS_LOS_MODULOS } from './ayudas.js';

const url = process.env.TEST_DATABASE_URL;
const CLAVE = 'clave-de-prueba-123';
const ZONA = 'America/Argentina/Catamarca';

function masDias(dias: number): string {
  const d = new Date(`${aLocal(new Date(), ZONA).fecha}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

describe.skipIf(!url)('Registro público y pago vencido (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaClient;
  let tokenSa: string;

  const http = () => request(app.getHttpServer());
  const con = (token: string) => ({ Authorization: `Bearer ${token}` });
  const registro = (extra: Record<string, unknown> = {}) => ({
    centro: 'Consultorio Ñandú',
    plan: 'individual',
    admin: { nombre: 'Laura Ríos', email: 'laura@x.com', password: CLAVE },
    ...extra,
  });

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.LOGIN_LIMITE_POR_MIN = '1000';
    process.env.REGISTRO_LIMITE_POR_HORA = '1000';
    process.env.REGISTRO_PUBLICO = 'true';
    process.env.REGISTRO_DIAS_PRUEBA = '14';
    prisma = new PrismaClient({ adapter: adaptadorPg(url!) });
    await prisma.$executeRawUnsafe(
      'TRUNCATE centros, planes, usuarios RESTART IDENTITY CASCADE',
    );
    await prisma.plan.create({
      data: {
        codigo: 'individual',
        nombre: 'Individual',
        precioMensual: 15000,
        modulos: TODOS_LOS_MODULOS,
      },
    });
    await prisma.plan.create({
      data: {
        codigo: 'viejo',
        nombre: 'Viejo',
        precioMensual: 0,
        activo: false,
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
    tokenSa = (
      await http()
        .post('/api/v1/auth/login')
        .send({ email: 'sa@x.com', password: CLAVE })
        .expect(200)
    ).body.accessToken;
  });

  afterAll(async () => {
    delete process.env.REGISTRO_PUBLICO;
    await app?.close();
    await prisma?.$disconnect();
  });

  it('muestra solo los planes activos y los días de prueba', async () => {
    const res = await http().get('/api/v1/registro/planes').expect(200);
    expect(res.body.abierto).toBe(true);
    expect(res.body.diasPrueba).toBe(14);
    expect(res.body.planes.map((p: { codigo: string }) => p.codigo)).toEqual([
      'individual',
    ]);
    expect(res.body.planes[0].precioMensual).toBe(15000);
  });

  it('crea el centro con prueba, el profesional, y entra en el momento', async () => {
    const res = await http()
      .post('/api/v1/registro')
      .send(
        registro({
          atiende: {
            nombre: 'Laura',
            apellido: 'Ríos',
            disciplina: 'Psicología',
          },
        }),
      )
      .expect(201);
    expect(res.body.accessToken).toBeTruthy();
    expect(res.body.rol).toBe('admin');
    expect(res.body.atiende).toBe(true);
    expect(res.body.centro).toMatchObject({
      nombre: 'Consultorio Ñandú',
      slug: 'consultorio-nandu',
      pagoHasta: masDias(14),
      vencido: false,
    });
    const centro = await prisma.centro.findUniqueOrThrow({
      where: { slug: 'consultorio-nandu' },
    });
    expect(centro.registroPublico).toBe(true);
    // Puede cargar datos durante la prueba.
    await http()
      .post('/api/v1/salas')
      .set(con(res.body.accessToken))
      .send({ nombre: 'Consultorio 1' })
      .expect(201);
  });

  it('un nombre repetido lleva otro identificador', async () => {
    const res = await http()
      .post('/api/v1/registro')
      .send(
        registro({
          admin: { nombre: 'Otra', email: 'otra@x.com', password: CLAVE },
        }),
      )
      .expect(201);
    expect(res.body.centro.slug).toBe('consultorio-nandu-2');
  });

  it('un email con cuenta necesita su contraseña', async () => {
    await http()
      .post('/api/v1/registro')
      .send(
        registro({
          centro: 'Segundo',
          admin: {
            nombre: 'X',
            email: 'laura@x.com',
            password: 'otra-clave-distinta',
          },
        }),
      )
      .expect(401);
    const res = await http()
      .post('/api/v1/registro')
      .send(registro({ centro: 'Segundo' }))
      .expect(201);
    expect(res.body.centros).toHaveLength(2);
  });

  it('rechaza un plan inactivo o inexistente', async () => {
    for (const plan of ['viejo', 'no-existe']) {
      await http()
        .post('/api/v1/registro')
        .send(
          registro({
            centro: `Con ${plan}`,
            plan,
            admin: { nombre: 'Y', email: `${plan}@x.com`, password: CLAVE },
          }),
        )
        .expect(400);
    }
  });

  it('con el pago vencido el centro queda en solo lectura, y el superadmin lo reactiva', async () => {
    const login = await http()
      .post('/api/v1/auth/login')
      .send({ email: 'otra@x.com', password: CLAVE })
      .expect(200);
    const token = login.body.accessToken;
    const centroId = login.body.centro.id;

    // Solo el superadmin cambia el pago.
    await http()
      .patch(`/api/v1/centros/${centroId}`)
      .set(con(token))
      .send({ pagoHasta: masDias(365) })
      .expect(403);
    const vencido = await http()
      .patch(`/api/v1/centros/${centroId}`)
      .set(con(tokenSa))
      .send({ pagoHasta: masDias(-1) })
      .expect(200);
    expect(vencido.body.pagoHasta).toBe(masDias(-1));

    const bloqueado = await http()
      .post('/api/v1/salas')
      .set(con(token))
      .send({ nombre: 'Sala' })
      .expect(403);
    expect(bloqueado.body.message).toMatch(/solo lectura/);
    await http().get('/api/v1/salas').set(con(token)).expect(200);
    // La sesión sigue andando y avisa que venció.
    const sesion = await http()
      .post('/api/v1/auth/centro')
      .set(con(token))
      .send({ centroId })
      .expect(200);
    expect(sesion.body.centro.vencido).toBe(true);

    // Hoy todavía cubre: no está vencido.
    await http()
      .patch(`/api/v1/centros/${centroId}`)
      .set(con(tokenSa))
      .send({ pagoHasta: masDias(0) })
      .expect(200);
    await http()
      .post('/api/v1/salas')
      .set(con(token))
      .send({ nombre: 'Sala' })
      .expect(201);

    // Sin vencimiento.
    const libre = await http()
      .patch(`/api/v1/centros/${centroId}`)
      .set(con(tokenSa))
      .send({ pagoHasta: null })
      .expect(200);
    expect(libre.body.pagoHasta).toBeNull();
    const lista = await http()
      .get('/api/v1/centros')
      .set(con(tokenSa))
      .expect(200);
    expect(
      lista.body.find((c: { id: string }) => c.id === centroId),
    ).toMatchObject({ pagoHasta: null, registroPublico: true });
  });
});
