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
const MES = '2026-10';

interface SesionCarga {
  prestacionId: string;
  fecha: string;
  paciente: { nombre: string; nroAfiliado: string | null; edad: number | null };
  orden: {
    numero: string | null;
    partes: string[];
    posicion: number | null;
  } | null;
  token: string | null;
  sinToken: boolean;
  estadoCarga: string;
  avisos: { nivel: string; texto: string }[];
}

describe.skipIf(!url)('Obras sociales: carga asistida (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaClient;
  const tokens: Record<string, string> = {};
  const ids: Record<string, string> = {};

  const http = () => request(app.getHttpServer());
  const como = (quien: string) => ({
    Authorization: `Bearer ${tokens[quien]}`,
  });
  const carga = async () =>
    (
      await http()
        .get(`/api/v1/obras-sociales/${ids.osep}/carga?mes=${MES}`)
        .set(como('recep@a.com'))
        .expect(200)
    ).body as {
      plazo: { estado: string; limite: string };
      resumen: Record<string, number>;
      sesiones: SesionCarga[];
    };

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
    ids.prof = (
      await prisma.profesional.create({
        data: {
          centroId: a.id,
          nombre: 'Pablo',
          apellido: 'Paz',
          disciplina: 'Psicología',
        },
      })
    ).id;
    ids.osep = (
      await prisma.financiador.create({
        data: {
          centroId: a.id,
          nombre: 'OSEP',
          tipo: 'obra_social',
          requiereOrden: true,
          requiereToken: true,
          maxSesionesSemana: 3,
          sesionesSemanaIdeal: 2,
          sesionesPorOrden: 8,
          edadSinToken: 70,
          diasGraciaCarga: 3,
          corteAutorizacion: 6,
          cargaAsistida: true,
        },
      })
    ).id;
    const paciente = async (
      nombre: string,
      nacimiento: string,
      afiliado: string,
    ) =>
      (
        await prisma.paciente.create({
          data: {
            centroId: a.id,
            nombre,
            apellido: 'Test',
            financiadorId: ids.osep,
            nroAfiliado: afiliado,
            fechaNacimiento: new Date(`${nacimiento}T00:00:00Z`),
          },
        })
      ).id;
    ids.juan = await paciente('Juan', '2015-04-10', '111');
    ids.rosa = await paciente('Rosa', '1950-02-01', '222');
    ids.luis = await paciente('Luis', '2010-01-01', '333');
    for (const p of [ids.juan, ids.rosa, ids.luis]) {
      await prisma.pacienteProfesional.create({
        data: { centroId: a.id, pacienteId: p, profesionalId: ids.prof },
      });
    }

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

    // Órdenes: Juan autorizada, Rosa autorizada, Luis solo pedida.
    const orden = async (pacienteId: string, numero: string | null) =>
      (
        await http()
          .post('/api/v1/ordenes')
          .set(como('recep@a.com'))
          .send({
            pacienteId,
            financiadorId: ids.osep,
            profesionalId: ids.prof,
            numero,
            fechaEmision: '2026-10-01',
          })
          .expect(201)
      ).body as { id: string; sesiones: number; estado: string };
    const oj = await orden(ids.juan, '129000111222');
    ids.ordenJuan = oj.id;
    expect(oj).toMatchObject({ sesiones: 8, estado: 'autorizada' });
    await orden(ids.rosa, '129000333444');
    const ol = await orden(ids.luis, null);
    expect(ol.estado).toBe('pedida');

    const presente = async (
      pacienteId: string,
      fecha: string,
      hora: string,
    ) => {
      const t = await http()
        .post('/api/v1/turnos')
        .set(como('admin@a.com'))
        .send({
          pacienteId,
          profesionalId: ids.prof,
          fecha,
          hora,
          duracionMin: 45,
        })
        .expect(201);
      await http()
        .post(`/api/v1/turnos/${t.body.id}/asistencia`)
        .set(como('recep@a.com'))
        .send({ estado: 'presente' })
        .expect(200);
    };
    // Juan: tres en la semana del 5/10 (lo habitual son 2).
    await presente(ids.juan, '2026-10-05', '09:00');
    await presente(ids.juan, '2026-10-06', '09:00');
    await presente(ids.juan, '2026-10-07', '09:00');
    await presente(ids.rosa, '2026-10-05', '11:00');
    await presente(ids.luis, '2026-10-06', '11:00');
  });

  afterAll(async () => {
    await app?.close();
    await prisma?.$disconnect();
  });

  it('el tablero muestra lo pendiente y el plazo del mes', async () => {
    const res = await http()
      .get(`/api/v1/obras-sociales?mes=${MES}`)
      .set(como('admin@a.com'))
      .expect(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0]).toMatchObject({
      nombre: 'OSEP',
      cargaAsistida: true,
      sesiones: { pendientes: 5, cargadas: 0, rechazadas: 0 },
      plazo: { limite: '2026-11-03', estado: 'vencido' },
    });
  });

  it('carga asistida: datos para copiar y lo que falta en cada sesión', async () => {
    const c = await carga();
    expect(c.sesiones).toHaveLength(5);
    const juan = c.sesiones.filter((s) => s.paciente.nombre === 'Juan');
    expect(juan[0]).toMatchObject({
      paciente: { nroAfiliado: '111', edad: 11 },
      orden: { partes: ['129000', '111222'], posicion: 1 },
      sinToken: false,
      estadoCarga: 'pendiente',
    });
    expect(juan[0]!.avisos.map((a) => a.texto)).toEqual([
      '3 sesiones en la semana (lo habitual es 2)',
      'Falta el token',
    ]);
    const rosa = c.sesiones.find((s) => s.paciente.nombre === 'Rosa')!;
    expect(rosa.sinToken).toBe(true);
    expect(rosa.avisos).toEqual([
      { nivel: 'aviso', texto: 'Sin token por edad: firma la planilla' },
    ]);
    const luis = c.sesiones.find((s) => s.paciente.nombre === 'Luis')!;
    expect(luis.avisos.map((a) => a.texto)).toContain(
      'Orden pedida, todavía sin número',
    );
    expect(c.resumen).toMatchObject({
      sesiones: 5,
      listas: 1,
      conFaltantes: 4,
    });
  });

  it('marcar cargada guarda el token y la cuenta como presentada', async () => {
    const juan = (await carga()).sesiones.find(
      (s) => s.paciente.nombre === 'Juan',
    )!;
    const r = await http()
      .patch(`/api/v1/obras-sociales/sesiones/${juan.prestacionId}`)
      .set(como('recep@a.com'))
      .send({ token: ' ab-12cd ', estadoCarga: 'cargada' })
      .expect(200);
    expect(r.body).toMatchObject({ token: 'AB12CD', estadoCarga: 'cargada' });
    const p = await prisma.prestacion.findUniqueOrThrow({
      where: { id: juan.prestacionId },
    });
    expect(p.facturada).toBe(true);
    expect(p.fechaDeclarada?.toISOString().slice(0, 10)).toBe('2026-10-05');

    const rech = await http()
      .patch(`/api/v1/obras-sociales/sesiones/${juan.prestacionId}`)
      .set(como('recep@a.com'))
      .send({ estadoCarga: 'rechazada', motivoRechazo: 'Token vencido' })
      .expect(200);
    expect(rech.body).toMatchObject({
      estadoCarga: 'rechazada',
      motivoRechazo: 'Token vencido',
    });
    const p2 = await prisma.prestacion.findUniqueOrThrow({
      where: { id: juan.prestacionId },
    });
    expect(p2.facturada).toBe(false);
    // La rechazada no cuenta: las otras dos de la semana ya no superan lo habitual.
    const otras = (await carga()).sesiones.filter(
      (s) => s.paciente.nombre === 'Juan' && s.estadoCarga === 'pendiente',
    );
    expect(otras[0]!.avisos.map((a) => a.texto)).toEqual(['Falta el token']);

    // Marcarla presentada desde la presentación del mes la deja cargada, y al revés.
    await http()
      .post('/api/v1/prestaciones/facturar')
      .set(como('recep@a.com'))
      .send({ ids: [otras[0]!.prestacionId], periodo: MES })
      .expect(200, { actualizadas: 1 });
    const presentada = (await carga()).sesiones.find(
      (s) => s.prestacionId === otras[0]!.prestacionId,
    )!;
    expect(presentada.estadoCarga).toBe('cargada');
    await http()
      .post('/api/v1/prestaciones/facturar')
      .set(como('recep@a.com'))
      .send({ ids: [otras[0]!.prestacionId], facturada: false })
      .expect(200, { actualizadas: 1 });
    expect(
      (await carga()).sesiones.find((s) => s.prestacionId === otras[0]!.prestacionId)!
        .estadoCarga,
    ).toBe('pendiente');
  });

  it('pedidos del mes: quién tiene orden y cuál espera autorización', async () => {
    const res = await http()
      .get(`/api/v1/obras-sociales/${ids.osep}/pedidos?mes=${MES}`)
      .set(como('recep@a.com'))
      .expect(200);
    const estado = Object.fromEntries(
      (res.body as { paciente: { nombre: string }; estado: string }[]).map(
        (p) => [p.paciente.nombre, p.estado],
      ),
    );
    expect(estado).toEqual({ Juan: 'lista', Luis: 'esperando', Rosa: 'lista' });

    const nov = await http()
      .get(`/api/v1/obras-sociales/${ids.osep}/pedidos?mes=2026-12`)
      .set(como('recep@a.com'))
      .expect(200);
    expect(nov.body).toEqual([]);
  });

  it('resumen por profesional', async () => {
    const res = await http()
      .get(`/api/v1/obras-sociales/${ids.osep}/resumen?mes=${MES}`)
      .set(como('admin@a.com'))
      .expect(200);
    expect(res.body).toEqual([
      {
        profesional: { id: ids.prof, nombre: 'Pablo', apellido: 'Paz' },
        ordenes: 3,
        sesiones: 5,
        cargadas: 0,
        pendientes: 4,
        conFaltantes: 3,
        rechazadas: 1,
      },
    ]);
  });

  it('planilla en PDF para quienes no usan token', async () => {
    const res = await http()
      .get(`/api/v1/obras-sociales/${ids.osep}/planilla?mes=${MES}`)
      .set(como('recep@a.com'))
      .buffer(true)
      .parse((r, cb) => {
        const partes: Buffer[] = [];
        r.on('data', (b: Buffer) => partes.push(b));
        r.on('end', () => cb(null, Buffer.concat(partes)));
      })
      .expect(200);
    expect(res.headers['content-type']).toContain('application/pdf');
    expect((res.body as Buffer).subarray(0, 4).toString()).toBe('%PDF');
  });

  it('fotos de órdenes y capturas de token: cifradas, una por orden y por sesión', async () => {
    const leer = (r: request.Test) =>
      r.buffer(true).parse((res, cb) => {
        const partes: Buffer[] = [];
        res.on('data', (b: Buffer) => partes.push(b));
        res.on('end', () => cb(null, Buffer.concat(partes)));
      });
    const jpeg = Buffer.concat([
      Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
      Buffer.from('foto de la orden de juan '.repeat(40)),
    ]);
    const subir = (ruta: string, cuerpo: Buffer, quien = 'recep@a.com') =>
      http()
        .put(`/api/v1/obras-sociales/${ruta}`)
        .set(como(quien))
        .set('Content-Type', 'application/octet-stream')
        .send(cuerpo);

    const f1 = await subir(`ordenes/${ids.ordenJuan}/foto`, jpeg).expect(200);
    expect(f1.body).toMatchObject({
      tipo: 'orden',
      ordenId: ids.ordenJuan,
      mime: 'image/jpeg',
      tamano: jpeg.length,
    });
    // Otra foto de la misma orden reemplaza la anterior.
    const f2 = await subir(`ordenes/${ids.ordenJuan}/foto`, jpeg).expect(200);
    expect(f2.body.id).not.toBe(f1.body.id);
    expect(
      await prisma.fotoCarga.count({ where: { ordenId: ids.ordenJuan } }),
    ).toBe(1);

    // En la base queda cifrada.
    const fila = await prisma.fotoCarga.findUniqueOrThrow({
      where: { id: f2.body.id as string },
    });
    expect(fila.datos.length).toBe(jpeg.length + 28);
    expect(Buffer.from(fila.datos).includes(jpeg.subarray(4, 40))).toBe(false);

    const ver = await leer(
      http()
        .get(`/api/v1/obras-sociales/fotos/${f2.body.id}`)
        .set(como('admin@a.com')),
    ).expect(200);
    expect(ver.headers['content-type']).toContain('image/jpeg');
    expect(ver.headers['cache-control']).toBe('private, no-store');
    expect((ver.body as Buffer).equals(jpeg)).toBe(true);

    const pedidos = await http()
      .get(`/api/v1/obras-sociales/${ids.osep}/pedidos?mes=${MES}`)
      .set(como('recep@a.com'))
      .expect(200);
    const dejuan = (
      pedidos.body as {
        paciente: { nombre: string; dni: string | null };
        orden: { foto: string | null };
      }[]
    ).find((p) => p.paciente.nombre === 'Juan')!;
    expect(dejuan.orden.foto).toBe(f2.body.id);
    expect(dejuan.paciente).toHaveProperty('dni');

    // Captura del token de una sesión.
    const sesion = (await carga()).sesiones[0];
    const png = Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      Buffer.from('captura del token'),
    ]);
    const c = await subir(
      `sesiones/${sesion.prestacionId}/captura`,
      png,
    ).expect(200);
    expect(c.body).toMatchObject({ tipo: 'token', mime: 'image/png' });
    const conCaptura = (await carga()).sesiones.find(
      (s) => s.prestacionId === sesion.prestacionId,
    ) as SesionCarga & { captura: string | null };
    expect(conCaptura.captura).toBe(c.body.id);

    // Solo imágenes, solas y de hasta 2 MB.
    await subir(
      `ordenes/${ids.ordenJuan}/foto`,
      Buffer.from('<svg onload="x()"></svg>'),
    ).expect(415);
    await http()
      .put(`/api/v1/obras-sociales/ordenes/${ids.ordenJuan}/foto`)
      .set(como('recep@a.com'))
      .set('Content-Type', 'image/jpeg')
      .send(jpeg)
      .expect(415);
    await subir(
      `ordenes/${ids.ordenJuan}/foto`,
      Buffer.concat([jpeg, Buffer.alloc(2_100_000)]),
    ).expect(413);

    // Profesionales no; otro centro no la ve ni la borra.
    await subir(`ordenes/${ids.ordenJuan}/foto`, jpeg, 'prof@a.com').expect(
      403,
    );
    await http()
      .get(`/api/v1/obras-sociales/fotos/${c.body.id}`)
      .set(como('admin@b.com'))
      .expect(404);
    await http()
      .delete(`/api/v1/obras-sociales/fotos/${c.body.id}`)
      .set(como('admin@b.com'))
      .expect(404);

    await http()
      .delete(`/api/v1/obras-sociales/fotos/${c.body.id}`)
      .set(como('recep@a.com'))
      .expect(204);
    await http()
      .get(`/api/v1/obras-sociales/fotos/${c.body.id}`)
      .set(como('recep@a.com'))
      .expect(404);
  });

  it('solo admin y recepción, y cada centro lo suyo', async () => {
    await http()
      .get(`/api/v1/obras-sociales?mes=${MES}`)
      .set(como('prof@a.com'))
      .expect(403);
    await http()
      .get(`/api/v1/obras-sociales/${ids.osep}/carga?mes=${MES}`)
      .set(como('admin@b.com'))
      .expect(404);
  });
});
