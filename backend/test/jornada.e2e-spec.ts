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
const NOTA = 'Evolución de prueba de la sesión';

/** Fecha "aaaa-mm-dd" a tantos días de hoy (los centros de prueba usan UTC). */
const enDias = (n: number) =>
  new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const DIA = enDias(-2);
const MES = DIA.slice(0, 7);

type Renglon = {
  id: string;
  paciente: { apellido: string };
  cobertura: {
    origen: string;
    financiador: { nombre: string } | null;
    faltante: boolean;
    prestacionId: string | null;
    editable: boolean;
    motivo: string | null;
  };
  nota: { tiene: boolean; puedeEscribir: boolean } | null;
};

describe.skipIf(!url)('Mi jornada (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaClient;
  const tokens: Record<string, string> = {};
  const ids: Record<string, string> = {};

  const http = () => request(app.getHttpServer());
  const como = (quien: string) => ({
    Authorization: `Bearer ${tokens[quien]}`,
  });
  const jornada = async (quien: string, fecha = DIA) =>
    (
      await http()
        .get(`/api/v1/jornada?fecha=${fecha}`)
        .set(como(quien))
        .expect(200)
    ).body as {
      atiendeParticulares: boolean;
      turnos: Renglon[];
      pendientes: {
        sinAsistencia: { turnoId: string }[];
        sinNota: { turnoId: string }[];
        total: number;
      };
    };
  const renglon = async (quien: string, apellido: string) =>
    (await jornada(quien)).turnos.find(
      (t) => t.paciente.apellido === apellido,
    )!;

  async function turno(
    centroId: string,
    pacienteId: string,
    profesionalId: string,
    fecha: string,
    hora: string,
  ) {
    return (
      await prisma.turno.create({
        data: {
          centroId,
          pacienteId,
          profesionalId,
          inicio: new Date(`${fecha}T${hora}:00Z`),
          fin: new Date(`${fecha}T${hora.slice(0, 2)}:45:00Z`),
        },
      })
    ).id;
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
    // Centro Básico: sin cobros (las sesiones no se registran para cobrar).
    const basico = await prisma.plan.create({
      data: {
        codigo: 'basico',
        nombre: 'Centro Básico',
        precioMensual: 0,
        modulos: {
          create: [
            Modulo.agenda,
            Modulo.asistencia,
            Modulo.pacientes,
            Modulo.notas,
          ].map((modulo) => ({ modulo })),
        },
      },
    });
    const a = await prisma.centro.create({
      data: { nombre: 'A', slug: 'a', planId: full.id, zonaHoraria: 'UTC' },
    });
    const b = await prisma.centro.create({
      data: { nombre: 'B', slug: 'b', planId: basico.id, zonaHoraria: 'UTC' },
    });
    ids.a = a.id;
    ids.b = b.id;
    const passwordHash = await hashPassword(CLAVE);
    const usuarios: Record<string, string> = {};
    for (const [email, centroId, rol] of [
      ['admin@a.com', a.id, Rol.admin],
      ['recep@a.com', a.id, Rol.recepcion],
      ['prof@a.com', a.id, Rol.profesional],
      ['otro@a.com', a.id, Rol.profesional],
      ['recep@b.com', b.id, Rol.recepcion],
    ] as const) {
      const u = await prisma.usuario.create({
        data: { email, nombre: email, passwordHash },
      });
      usuarios[email] = u.id;
      await prisma.miembro.create({ data: { centroId, usuarioId: u.id, rol } });
    }
    const prof = async (
      centroId: string,
      apellido: string,
      usuarioId?: string,
    ) =>
      (
        await prisma.profesional.create({
          data: {
            centroId,
            nombre: 'P',
            apellido,
            disciplina: 'Psicología',
            usuarioId,
          },
        })
      ).id;
    ids.p1 = await prof(a.id, 'Uno', usuarios['prof@a.com']);
    ids.p2 = await prof(a.id, 'Dos', usuarios['otro@a.com']);
    ids.pb = await prof(b.id, 'Tres');
    ids.osep = (
      await prisma.financiador.create({
        data: { centroId: a.id, nombre: 'OSEP', tipo: 'obra_social' },
      })
    ).id;
    ids.prepaga = (
      await prisma.financiador.create({
        data: { centroId: a.id, nombre: 'Prepaga', tipo: 'prepaga' },
      })
    ).id;
    const paciente = async (
      centroId: string,
      apellido: string,
      financiadorId?: string,
    ) =>
      (
        await prisma.paciente.create({
          data: { centroId, nombre: 'X', apellido, financiadorId },
        })
      ).id;
    ids.ana = await paciente(a.id, 'Ana', ids.osep);
    ids.juan = await paciente(a.id, 'Juan');
    ids.bea = await paciente(b.id, 'Bea');
    for (const [pacienteId, profesionalId] of [
      [ids.ana, ids.p1],
      [ids.juan, ids.p1],
      [ids.ana, ids.p2],
    ])
      await prisma.pacienteProfesional.create({
        data: { centroId: a.id, pacienteId, profesionalId },
      });
    for (const [financiadorId, monto] of [
      [null, 10000],
      [ids.osep, 8000],
      [ids.prepaga, 9000],
    ] as const)
      await prisma.precio.create({
        data: {
          centroId: a.id,
          financiadorId,
          monto,
          vigenteDesde: new Date('2026-01-01T00:00:00Z'),
        },
      });

    ids.tAna = await turno(a.id, ids.ana, ids.p1, DIA, '10:00');
    ids.tJuan = await turno(a.id, ids.juan, ids.p1, DIA, '11:00');
    ids.tOtro = await turno(a.id, ids.ana, ids.p2, DIA, '12:00');
    // Del otro profesional, días antes y sin asistencia marcada.
    ids.tViejo = await turno(a.id, ids.ana, ids.p2, enDias(-5), '09:00');
    ids.tB = await turno(b.id, ids.bea, ids.pb, DIA, '10:00');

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

  it('el profesional ve sus turnos; recepción, todos los del centro', async () => {
    const delProf = await jornada('prof@a.com');
    expect(delProf.turnos.map((t) => t.paciente.apellido)).toEqual([
      'Ana',
      'Juan',
    ]);
    const deRecep = await jornada('recep@a.com');
    expect(deRecep.turnos).toHaveLength(3);
    // Otro centro no aparece.
    expect(deRecep.turnos.map((t) => t.id)).not.toContain(ids.tB);
  });

  it('antes de marcar, la cobertura es la del paciente y se corrige en la ficha', async () => {
    const r = await renglon('recep@a.com', 'Ana');
    expect(r.cobertura).toMatchObject({
      origen: 'paciente',
      financiador: { nombre: 'OSEP' },
      prestacionId: null,
      editable: true,
    });
    const p = await renglon('prof@a.com', 'Ana');
    expect(p.cobertura).toMatchObject({
      editable: false,
      motivo: 'La corrigen administración o recepción',
    });
  });

  it('el profesional escribe la nota en su renglón; recepción ve solo que tiene', async () => {
    await http()
      .post(`/api/v1/turnos/${ids.tAna}/asistencia`)
      .set(como('recep@a.com'))
      .send({ estado: 'presente' })
      .expect(200);
    expect((await renglon('prof@a.com', 'Ana')).nota).toEqual({
      tiene: false,
      puedeEscribir: true,
    });
    await http()
      .post(`/api/v1/pacientes/${ids.ana}/notas`)
      .set(como('prof@a.com'))
      .send({ texto: NOTA, turnoId: ids.tAna })
      .expect(201);
    expect((await renglon('prof@a.com', 'Ana')).nota?.tiene).toBe(true);
    const deTurno = await http()
      .get(`/api/v1/notas/turno/${ids.tAna}`)
      .set(como('prof@a.com'))
      .expect(200);
    expect(deTurno.body.nota.texto).toBe(NOTA);

    const recep = await jornada('recep@a.com');
    expect(recep.turnos.find((t) => t.id === ids.tAna)!.nota).toEqual({
      tiene: true,
      puedeEscribir: false,
    });
    expect(JSON.stringify(recep)).not.toContain('Evolución');
    await http()
      .get(`/api/v1/notas/turno/${ids.tAna}`)
      .set(como('recep@a.com'))
      .expect(403);
    // El otro profesional no puede leer la nota de una sesión ajena.
    await http()
      .get(`/api/v1/notas/turno/${ids.tAna}`)
      .set(como('otro@a.com'))
      .expect(404);
  });

  it('marcada, la cobertura es la de la sesión; corregirla recalcula el monto', async () => {
    const r = await renglon('recep@a.com', 'Ana');
    expect(r.cobertura).toMatchObject({ origen: 'sesion', editable: true });
    const antes = await prisma.prestacion.findUniqueOrThrow({
      where: { id: r.cobertura.prestacionId! },
    });
    expect(Number(antes.monto)).toBe(8000);
    await http()
      .patch(`/api/v1/prestaciones/${r.cobertura.prestacionId}`)
      .set(como('recep@a.com'))
      .send({ financiadorId: ids.prepaga })
      .expect(200);
    const despues = await prisma.prestacion.findUniqueOrThrow({
      where: { id: r.cobertura.prestacionId! },
    });
    expect(Number(despues.monto)).toBe(9000);
    expect(
      (await renglon('recep@a.com', 'Ana')).cobertura.financiador?.nombre,
    ).toBe('Prepaga');
  });

  it('con un pago, la cobertura ya no se corrige', async () => {
    await http()
      .post(`/api/v1/turnos/${ids.tJuan}/asistencia`)
      .set(como('recep@a.com'))
      .send({ estado: 'presente' })
      .expect(200);
    const r = await renglon('recep@a.com', 'Juan');
    await http()
      .post(`/api/v1/prestaciones/${r.cobertura.prestacionId}/pagos`)
      .set(como('recep@a.com'))
      .send({ monto: 1000, fecha: DIA, medio: 'efectivo' })
      .expect(201);
    expect((await renglon('recep@a.com', 'Juan')).cobertura).toMatchObject({
      editable: false,
      motivo: 'La sesión tiene pagos registrados',
    });
  });

  it('las palabras destacadas las ve todo el centro y las cambia el admin', async () => {
    const inicial = await http()
      .get('/api/v1/centro/opciones')
      .set(como('recep@a.com'))
      .expect(200);
    expect(inicial.body.palabrasDestacadas).toContain('riesgo');
    await http()
      .patch('/api/v1/centro/opciones')
      .set(como('recep@a.com'))
      .send({ palabrasDestacadas: ['x'] })
      .expect(403);
    const r = await http()
      .patch('/api/v1/centro/opciones')
      .set(como('admin@a.com'))
      .send({ palabrasDestacadas: [' Lectura ', 'lectura', 'mucha angustia'] })
      .expect(200);
    expect(r.body).toMatchObject({
      palabrasDestacadas: ['Lectura', 'mucha angustia'],
      atiendeParticulares: true,
    });
    await http()
      .patch('/api/v1/centro/opciones')
      .set(como('admin@a.com'))
      .send({ palabrasDestacadas: [''] })
      .expect(400);
  });

  it('con la liquidación del mes cerrada, la cobertura no se corrige ni desde la API', async () => {
    await http()
      .post('/api/v1/liquidaciones')
      .set(como('admin@a.com'))
      .send({ profesionalId: ids.p1, mes: MES })
      .expect(201);
    const r = await renglon('recep@a.com', 'Ana');
    expect(r.cobertura).toMatchObject({
      editable: false,
      motivo: 'La liquidación de ese mes está cerrada',
    });
    await http()
      .patch(`/api/v1/prestaciones/${r.cobertura.prestacionId}`)
      .set(como('recep@a.com'))
      .send({ financiadorId: ids.osep })
      .expect(409);
  });

  it('si el centro no atiende particulares, sin cobertura es un dato faltante', async () => {
    expect((await renglon('recep@a.com', 'Juan')).cobertura.faltante).toBe(
      false,
    );
    await http()
      .patch('/api/v1/centro/opciones')
      .set(como('recep@a.com'))
      .send({ atiendeParticulares: false })
      .expect(403);
    await http()
      .patch('/api/v1/centro/opciones')
      .set(como('admin@a.com'))
      .send({ atiendeParticulares: false })
      .expect(200);
    const j = await jornada('recep@a.com');
    expect(j.atiendeParticulares).toBe(false);
    expect(
      j.turnos.find((t) => t.paciente.apellido === 'Juan')!.cobertura.faltante,
    ).toBe(true);
    expect(j.turnos.find((t) => t.id === ids.tAna)!.cobertura.faltante).toBe(
      false,
    );
  });

  it('avisa las sesiones sin cargar de días anteriores', async () => {
    const hoy = enDias(0);
    // Recepción: los turnos sin asistencia marcada (DIA y el de hace 5 días).
    const recep = await jornada('recep@a.com', hoy);
    expect(recep.pendientes.sinAsistencia.map((p) => p.turnoId)).toEqual([
      ids.tOtro,
      ids.tViejo,
    ]);
    expect(recep.pendientes.sinNota).toEqual([]);
    // El otro profesional: los suyos sin marcar.
    const otro = await jornada('otro@a.com', hoy);
    expect(otro.pendientes.sinAsistencia).toHaveLength(2);
    // El primero: sin asistencia nada; presente sin nota, la de Juan.
    const prof = await jornada('prof@a.com', hoy);
    expect(prof.pendientes.sinAsistencia).toEqual([]);
    expect(prof.pendientes.sinNota.map((p) => p.turnoId)).toEqual([ids.tJuan]);
    expect(prof.pendientes.total).toBe(1);
  });

  it('sin el módulo de cobros, la cobertura es la del paciente', async () => {
    const j = await jornada('recep@b.com');
    expect(j.turnos).toHaveLength(1);
    expect(j.turnos[0].cobertura).toMatchObject({
      origen: 'paciente',
      financiador: null,
      editable: true,
    });
    await http()
      .post(`/api/v1/turnos/${ids.tB}/asistencia`)
      .set(como('recep@b.com'))
      .send({ estado: 'presente' })
      .expect(200);
    expect((await jornada('recep@b.com')).turnos[0].cobertura.origen).toBe(
      'paciente',
    );
  });
});
