import 'dotenv/config';
import { TODOS_LOS_MODULOS } from './ayudas.js';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { hashPassword } from '../src/auth/password.js';
import { PrismaClient, Rol } from '../src/generated/prisma/client.js';
import { AvisosCudService } from '../src/pacientes/avisos-cud.js';
import { adaptadorPg } from '../src/prisma/adaptador.js';

const url = process.env.TEST_DATABASE_URL;
const CLAVE = 'clave-de-prueba-123';
const DETALLE = 'Diagnóstico de prueba certificado por la junta';

/** Fecha "aaaa-mm-dd" a tantos días de hoy (UTC; los tests no dependen de la hora). */
const enDias = (dias: number) =>
  new Date(Date.now() + dias * 86_400_000).toISOString().slice(0, 10);

describe.skipIf(!url)('CUD del paciente (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaClient;
  const tokens: Record<string, string> = {};
  const ids: Record<string, string> = {};

  const http = () => request(app.getHttpServer());
  const como = (quien: string) => ({
    Authorization: `Bearer ${tokens[quien]}`,
  });

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.LOGIN_LIMITE_POR_MIN = '1000';
    prisma = new PrismaClient({ adapter: adaptadorPg(url!) });
    await prisma.$executeRawUnsafe(
      'TRUNCATE centros, planes, usuarios RESTART IDENTITY CASCADE',
    );
    const plan = await prisma.plan.create({
      data: {
        codigo: 'full',
        nombre: 'Full',
        precioMensual: 0,
        modulos: TODOS_LOS_MODULOS,
      },
    });
    const a = await prisma.centro.create({
      data: { nombre: 'A', slug: 'a', planId: plan.id, zonaHoraria: 'UTC' },
    });
    const b = await prisma.centro.create({
      data: { nombre: 'B', slug: 'b', planId: plan.id },
    });
    ids.a = a.id;
    const passwordHash = await hashPassword(CLAVE);
    const usuarios: Record<string, string> = {};
    for (const [email, centroId, rol] of [
      ['admin@a.com', a.id, Rol.admin],
      ['recep@a.com', a.id, Rol.recepcion],
      ['prof@a.com', a.id, Rol.profesional],
      ['otro@a.com', a.id, Rol.profesional],
      ['admin@b.com', b.id, Rol.admin],
    ] as const) {
      const u = await prisma.usuario.create({
        data: { email, nombre: email, passwordHash },
      });
      usuarios[email] = u.id;
      await prisma.miembro.create({ data: { centroId, usuarioId: u.id, rol } });
    }
    const prof = await prisma.profesional.create({
      data: {
        centroId: a.id,
        nombre: 'Pablo',
        apellido: 'Pérez',
        disciplina: 'Psicología',
        usuarioId: usuarios['prof@a.com'],
      },
    });
    await prisma.profesional.create({
      data: {
        centroId: a.id,
        nombre: 'Laura',
        apellido: 'Fernández',
        disciplina: 'Fonoaudiología',
        usuarioId: usuarios['otro@a.com'],
      },
    });
    ids.prof = prof.id;
    ids.sala = (
      await prisma.sala.create({ data: { centroId: a.id, nombre: 'Sala 1' } })
    ).id;
    ids.osep = (
      await prisma.financiador.create({
        data: { centroId: a.id, nombre: 'OSEP', tipo: 'obra_social' },
      })
    ).id;
    ids.juana = (
      await prisma.paciente.create({
        data: { centroId: a.id, nombre: 'Juana', apellido: 'Gómez' },
      })
    ).id;
    await prisma.pacienteProfesional.create({
      data: { centroId: a.id, pacienteId: ids.juana, profesionalId: prof.id },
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
  });

  afterAll(async () => {
    await app?.close();
    await prisma?.$disconnect();
  });

  it('el CUD ya no es un tipo de obra social', async () => {
    await http()
      .post('/api/v1/financiadores')
      .set(como('admin@a.com'))
      .send({ nombre: 'CUD', tipo: 'cud' })
      .expect(400);
  });

  it('recepción carga tiene CUD, emisión y vencimiento, y valida las fechas', async () => {
    await http()
      .patch(`/api/v1/pacientes/${ids.juana}`)
      .set(como('recep@a.com'))
      .send({ tieneCud: true, cudEmision: '2026-06-01', cudVencimiento: '2026-01-01' })
      .expect(400);
    await http()
      .patch(`/api/v1/pacientes/${ids.juana}`)
      .set(como('recep@a.com'))
      .send({ tieneCud: false, cudEmision: '2026-01-01' })
      .expect(400);
    const res = await http()
      .patch(`/api/v1/pacientes/${ids.juana}`)
      .set(como('recep@a.com'))
      .send({ tieneCud: true, cudEmision: enDias(-300), cudVencimiento: enDias(400) })
      .expect(200);
    expect(res.body).toMatchObject({
      tieneCud: true,
      cudEmision: enDias(-300),
      estadoCud: 'vigente',
    });
  });

  it('recepción no puede cargar ni ver el detalle', async () => {
    await http()
      .put(`/api/v1/pacientes/${ids.juana}/cud-detalle`)
      .set(como('recep@a.com'))
      .send({ detalle: DETALLE })
      .expect(403);
  });

  it('el profesional asignado carga el detalle y se guarda cifrado', async () => {
    await http()
      .put(`/api/v1/pacientes/${ids.juana}/cud-detalle`)
      .set(como('prof@a.com'))
      .send({ detalle: DETALLE })
      .expect(200);
    const fila = await prisma.paciente.findUniqueOrThrow({
      where: { id: ids.juana },
    });
    expect(fila.cudDetalle).toMatch(/^v1:/);
    expect(fila.cudDetalle).not.toContain('Diagnóstico');
  });

  it('admin y el profesional asignado leen el detalle; recepción no lo recibe', async () => {
    for (const quien of ['admin@a.com', 'prof@a.com']) {
      const res = await http()
        .get(`/api/v1/pacientes/${ids.juana}`)
        .set(como(quien))
        .expect(200);
      expect(res.body).toMatchObject({ cudDetalle: DETALLE, puedeVerDetalleCud: true });
    }
    const recep = await http()
      .get(`/api/v1/pacientes/${ids.juana}`)
      .set(como('recep@a.com'))
      .expect(200);
    expect(recep.body.puedeVerDetalleCud).toBe(false);
    expect(recep.body).not.toHaveProperty('cudDetalle');
    expect(JSON.stringify(recep.body)).not.toContain('Diagnóstico');
    expect(recep.body).toMatchObject({ tieneCud: true, cudVencimiento: enDias(400) });
    // El listado no lleva el detalle para nadie.
    const lista = await http()
      .get('/api/v1/pacientes')
      .set(como('admin@a.com'))
      .expect(200);
    expect(JSON.stringify(lista.body)).not.toContain('Diagnóstico');
  });

  it('lee el detalle que venía de la versión de main (contexto anterior)', async () => {
    // La migración 20261117120000 pasó cud_discapacidad tal cual a cud_detalle.
    const { CifradoService } = await import('../src/notas/cifrado.js');
    const { contextoCudAnterior } = await import('../src/pacientes/cud.js');
    const cifrado = app.get(CifradoService);
    const anterior = await cifrado.cifrarDato(
      ids.a,
      'Hipoacusia',
      contextoCudAnterior(ids.juana),
    );
    await prisma.paciente.update({
      where: { id: ids.juana },
      data: { cudDetalle: anterior },
    });
    const res = await http()
      .get(`/api/v1/pacientes/${ids.juana}`)
      .set(como('prof@a.com'))
      .expect(200);
    expect(res.body.cudDetalle).toBe('Hipoacusia');
    // Al volver a guardarlo queda con el contexto nuevo.
    await http()
      .put(`/api/v1/pacientes/${ids.juana}/cud-detalle`)
      .set(como('prof@a.com'))
      .send({ detalle: DETALLE })
      .expect(200);
    const fila = await prisma.paciente.findUniqueOrThrow({
      where: { id: ids.juana },
    });
    expect(
      await cifrado.descifrarDato(ids.a, fila.cudDetalle!, `cud:${ids.juana}`),
    ).toBe(DETALLE);
  });

  it('un profesional no asignado ni otro centro llegan al detalle', async () => {
    await http()
      .put(`/api/v1/pacientes/${ids.juana}/cud-detalle`)
      .set(como('otro@a.com'))
      .send({ detalle: 'x' })
      .expect(404);
    await http()
      .get(`/api/v1/pacientes/${ids.juana}`)
      .set(como('admin@b.com'))
      .expect(404);
    await http()
      .put(`/api/v1/pacientes/${ids.juana}/cud-detalle`)
      .set(como('admin@b.com'))
      .send({ detalle: 'x' })
      .expect(404);
  });

  it('la ficha avisa sin vencimiento y sin cobertura', async () => {
    await http()
      .patch(`/api/v1/pacientes/${ids.juana}`)
      .set(como('recep@a.com'))
      .send({ cudEmision: null, cudVencimiento: null })
      .expect(200);
    const res = await http()
      .get(`/api/v1/pacientes/${ids.juana}`)
      .set(como('recep@a.com'))
      .expect(200);
    const casos = res.body.avisosCud.map((a: { caso: string }) => a.caso);
    expect(casos).toEqual(['sin_vencimiento', 'sin_cobertura']);
    expect(res.body.estadoCud).toBe('sin_vencimiento');
  });

  it('la ficha avisa por vencer, turnos después del vencimiento, y no sin cobertura con OSEP', async () => {
    await http()
      .patch(`/api/v1/pacientes/${ids.juana}`)
      .set(como('recep@a.com'))
      .send({ cudVencimiento: enDias(10), financiadorId: ids.osep })
      .expect(200);
    for (const dias of [20, 27]) {
      await prisma.turno.create({
        data: {
          centroId: ids.a,
          pacienteId: ids.juana,
          profesionalId: ids.prof,
          salaId: ids.sala,
          inicio: new Date(`${enDias(dias)}T12:00:00Z`),
          fin: new Date(`${enDias(dias)}T12:45:00Z`),
        },
      });
    }
    const res = await http()
      .get(`/api/v1/pacientes/${ids.juana}`)
      .set(como('recep@a.com'))
      .expect(200);
    expect(res.body.avisosCud.map((a: { caso: string }) => a.caso)).toEqual([
      'por_vencer',
      'turnos_despues',
    ]);
    expect(res.body.avisosCud[1].texto).toContain('2 turnos');
  });

  it('la campana avisa una sola vez por vencer y una vez vencido', async () => {
    const avisos = app.get(AvisosCudService);
    // Admin y recepción: un aviso cada uno.
    expect(await avisos.revisar()).toBe(2);
    expect(await avisos.revisar()).toBe(0);
    const lista = await http()
      .get('/api/v1/avisos')
      .set(como('recep@a.com'))
      .expect(200);
    expect(lista.body.items[0]).toMatchObject({
      tipo: 'cud_por_vencer',
      pacienteId: ids.juana,
    });
    // Pasado el vencimiento, avisa que venció.
    const despues = new Date(Date.now() + 12 * 86_400_000);
    expect(await avisos.revisar(despues)).toBe(2);
    expect(await avisos.revisar(despues)).toBe(0);
    // Un vencimiento nuevo vuelve a empezar.
    await http()
      .patch(`/api/v1/pacientes/${ids.juana}`)
      .set(como('recep@a.com'))
      .send({ cudVencimiento: enDias(5) })
      .expect(200);
    expect(await avisos.revisar()).toBe(2);
  });

  it('al destildar Tiene CUD se borran el detalle y las fechas', async () => {
    await http()
      .patch(`/api/v1/pacientes/${ids.juana}`)
      .set(como('recep@a.com'))
      .send({ tieneCud: false })
      .expect(200);
    const fila = await prisma.paciente.findUniqueOrThrow({
      where: { id: ids.juana },
    });
    expect(fila).toMatchObject({
      tieneCud: false,
      cudVencimiento: null,
      cudEmision: null,
      cudDetalle: null,
      cudAvisado: null,
    });
    await http()
      .put(`/api/v1/pacientes/${ids.juana}/cud-detalle`)
      .set(como('admin@a.com'))
      .send({ detalle: DETALLE })
      .expect(400);
  });
});
