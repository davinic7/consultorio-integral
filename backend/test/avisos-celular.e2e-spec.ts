import 'dotenv/config';
import { TODOS_LOS_MODULOS } from './ayudas.js';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  createDecipheriv,
  createECDH,
  hkdfSync,
  randomBytes,
} from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { hashPassword } from '../src/auth/password.js';
import {
  EstadoAsistencia,
  PrismaClient,
  Rol,
  TipoAviso,
} from '../src/generated/prisma/client.js';
import { TransportePush } from '../src/notificaciones/envio.js';
import type { AvisoCelular } from '../src/notificaciones/mensajes.js';
import { AvisosProgramadosService } from '../src/notificaciones/programados.js';
import { adaptadorPg } from '../src/prisma/adaptador.js';

const url = process.env.TEST_DATABASE_URL;
const CLAVE = 'clave-de-prueba-123';
const UA_ANDROID =
  'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36';

/** Un navegador de mentira: guarda sus claves y lee lo que le llega. */
class Navegador {
  private ecdh = createECDH('prime256v1');
  readonly auth = randomBytes(16);
  readonly endpoint: string;
  constructor(id: string) {
    this.ecdh.generateKeys();
    this.endpoint = `https://fcm.googleapis.com/fcm/send/${id}`;
  }
  suscripcion() {
    return {
      endpoint: this.endpoint,
      keys: {
        p256dh: this.ecdh.getPublicKey().toString('base64url'),
        auth: this.auth.toString('base64url'),
      },
    };
  }
  leer(cuerpo: Buffer): AvisoCelular {
    const sal = cuerpo.subarray(0, 16);
    const n = cuerpo[20];
    const pubServidor = cuerpo.subarray(21, 21 + n);
    const cifrado = cuerpo.subarray(21 + n);
    const secreto = this.ecdh.computeSecret(pubServidor);
    const info = Buffer.concat([
      Buffer.from('WebPush: info\0'),
      this.ecdh.getPublicKey(),
      pubServidor,
    ]);
    const ikm = Buffer.from(hkdfSync('sha256', secreto, this.auth, info, 32));
    const cek = Buffer.from(
      hkdfSync(
        'sha256',
        ikm,
        sal,
        Buffer.from('Content-Encoding: aes128gcm\0'),
        16,
      ),
    );
    const nonce = Buffer.from(
      hkdfSync(
        'sha256',
        ikm,
        sal,
        Buffer.from('Content-Encoding: nonce\0'),
        12,
      ),
    );
    const d = createDecipheriv('aes-128-gcm', cek, nonce);
    d.setAuthTag(cifrado.subarray(cifrado.length - 16));
    const plano = Buffer.concat([
      d.update(cifrado.subarray(0, cifrado.length - 16)),
      d.final(),
    ]);
    return JSON.parse(plano.subarray(0, plano.length - 1).toString());
  }
}

class TransporteDePrueba extends TransportePush {
  enviados: {
    endpoint: string;
    encabezados: Record<string, string>;
    cuerpo: Buffer;
  }[] = [];
  respuesta = 201;
  async enviar(
    endpoint: string,
    encabezados: Record<string, string>,
    cuerpo: Buffer,
  ) {
    this.enviados.push({ endpoint, encabezados, cuerpo });
    return this.respuesta;
  }
}

describe.skipIf(!url)('Avisos al celular (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaClient;
  let programados: AvisosProgramadosService;
  const transporte = new TransporteDePrueba();
  const tokens: Record<string, string> = {};
  const usuarios: Record<string, string> = {};
  const ids: Record<string, string> = {};
  const celProf = new Navegador('prof');
  const celRecep = new Navegador('recep');

  // Fijo y en el futuro, así los turnos de prueba no dependen del día en que corre.
  const AHORA = new Date('2030-03-04T08:00:00Z');
  const enMin = (m: number) => new Date(AHORA.getTime() + m * 60_000);

  const http = () => request(app.getHttpServer());
  const como = (quien: string) => ({
    Authorization: `Bearer ${tokens[quien]}`,
  });
  const recibidos = (nav: Navegador) =>
    transporte.enviados
      .filter((e) => e.endpoint === nav.endpoint)
      .map((e) => nav.leer(e.cuerpo));

  async function turno(
    pacienteId: string,
    inicio: Date,
    estadoAsistencia: EstadoAsistencia = EstadoAsistencia.pendiente,
  ) {
    return (
      await prisma.turno.create({
        data: {
          centroId: ids.a,
          pacienteId,
          profesionalId: ids.prof,
          salaId: ids.sala,
          inicio,
          fin: new Date(inicio.getTime() + 5 * 60_000),
          estadoAsistencia,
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
      data: { nombre: 'B', slug: 'b', planId: plan.id, zonaHoraria: 'UTC' },
    });
    ids.a = a.id;
    ids.b = b.id;
    const passwordHash = await hashPassword(CLAVE);
    for (const [email, centroId, rol] of [
      ['prof@a.com', a.id, Rol.profesional],
      ['recep@a.com', a.id, Rol.recepcion],
      ['admin@b.com', b.id, Rol.admin],
    ] as const) {
      const u = await prisma.usuario.create({
        data: { email, nombre: email, passwordHash },
      });
      usuarios[email] = u.id;
      await prisma.miembro.create({ data: { centroId, usuarioId: u.id, rol } });
    }
    ids.prof = (
      await prisma.profesional.create({
        data: {
          centroId: a.id,
          nombre: 'Pablo',
          apellido: 'Prof',
          disciplina: 'Psicología',
          usuarioId: usuarios['prof@a.com'],
        },
      })
    ).id;
    ids.sala = (
      await prisma.sala.create({
        data: { centroId: a.id, nombre: 'Consultorio 2' },
      })
    ).id;
    ids.ana = (
      await prisma.paciente.create({
        data: { centroId: a.id, nombre: 'Ana María', apellido: 'Gómez' },
      })
    ).id;

    const { AppModule } = await import('../src/app.module.js');
    const { setupApp } = await import('../src/setup-app.js');
    const modulo = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(TransportePush)
      .useValue(transporte)
      .compile();
    app = modulo.createNestApplication();
    setupApp(app);
    await app.init();
    programados = app.get(AvisosProgramadosService);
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

  beforeEach(() => {
    transporte.enviados = [];
    transporte.respuesta = 201;
  });

  it('da la clave pública para suscribirse y arranca sin equipos', async () => {
    const r = await http()
      .get('/api/v1/notificaciones')
      .set(como('prof@a.com'))
      .expect(200);
    expect(Buffer.from(r.body.clavePublica, 'base64url')).toHaveLength(65);
    expect(r.body.equipos).toEqual([]);
    await http().get('/api/v1/notificaciones').expect(401);
  });

  it('registra el equipo solo con un servicio de avisos conocido', async () => {
    await http()
      .post('/api/v1/notificaciones/suscripciones')
      .set(como('prof@a.com'))
      .send({ ...celProf.suscripcion(), endpoint: 'https://127.0.0.1/robar' })
      .expect(400);
    await http()
      .post('/api/v1/notificaciones/suscripciones')
      .set(como('prof@a.com'))
      .send({ ...celProf.suscripcion(), keys: { p256dh: 'corta', auth: 'x' } })
      .expect(400);
    for (const [quien, cel] of [
      ['prof@a.com', celProf],
      ['recep@a.com', celRecep],
    ] as const) {
      await http()
        .post('/api/v1/notificaciones/suscripciones')
        .set(como(quien))
        .set('User-Agent', UA_ANDROID)
        .send(cel.suscripcion())
        .expect(201);
    }
    // Registrar dos veces el mismo equipo no lo duplica.
    await http()
      .post('/api/v1/notificaciones/suscripciones')
      .set(como('prof@a.com'))
      .send(celProf.suscripcion())
      .expect(201);
    const r = await http()
      .get('/api/v1/notificaciones')
      .set(como('prof@a.com'))
      .expect(200);
    expect(r.body.equipos).toHaveLength(1);
  });

  it('preferencias: valores por defecto, validación y guardado por centro', async () => {
    const def = await http()
      .get('/api/v1/notificaciones/preferencias')
      .set(como('prof@a.com'))
      .expect(200);
    expect(def.body).toEqual({
      proximaConsulta: true,
      minutosAntes: 15,
      resumenDelDia: true,
      horaResumen: '07:30',
      avisosCampana: true,
      mostrarNombre: false,
      atiende: true,
    });
    const recep = await http()
      .get('/api/v1/notificaciones/preferencias')
      .set(como('recep@a.com'))
      .expect(200);
    expect(recep.body.atiende).toBe(false);

    const valido = { ...def.body, atiende: undefined };
    await http()
      .put('/api/v1/notificaciones/preferencias')
      .set(como('prof@a.com'))
      .send({ ...valido, minutosAntes: 2 })
      .expect(400);
    await http()
      .put('/api/v1/notificaciones/preferencias')
      .set(como('prof@a.com'))
      .send({ ...valido, horaResumen: '25:00' })
      .expect(400);
    const g = await http()
      .put('/api/v1/notificaciones/preferencias')
      .set(como('prof@a.com'))
      .send({ ...valido, minutosAntes: 30 })
      .expect(200);
    expect(g.body.minutosAntes).toBe(30);
  });

  it('avisa la próxima consulta una sola vez, sin el nombre del paciente', async () => {
    const t = await turno(ids.ana, enMin(20));
    await turno(ids.ana, enMin(90)); // todavía falta: no se avisa
    await turno(ids.ana, enMin(10), EstadoAsistencia.cancelado_profesional);

    const r = await programados.revisar(AHORA);
    expect(r.consultas).toBe(1);
    const [aviso] = recibidos(celProf);
    expect(aviso).toEqual({
      titulo: 'Consulta a las 08:20',
      cuerpo: 'En 20 minutos · Consultorio 2',
      url: '/asistencia',
      etiqueta: `consulta-${t}`,
    });
    expect(JSON.stringify(aviso)).not.toContain('Ana');
    const enc = transporte.enviados[0].encabezados;
    expect(enc['Content-Encoding']).toBe('aes128gcm');
    expect(enc.Urgency).toBe('high');
    expect(Number(enc.TTL)).toBe(20 * 60);
    expect(enc.Authorization).toMatch(/^vapid t=.+, k=.+$/);

    // Otra vuelta (o un reinicio): no se repite.
    transporte.enviados = [];
    const otra = await programados.revisar(new Date(AHORA.getTime() + 60_000));
    expect(otra.consultas).toBe(0);
    expect(recibidos(celProf)).toEqual([]);
  });

  it('con "mostrar nombre", el aviso lleva el nombre abreviado', async () => {
    const pref = (
      await http()
        .get('/api/v1/notificaciones/preferencias')
        .set(como('prof@a.com'))
    ).body;
    await http()
      .put('/api/v1/notificaciones/preferencias')
      .set(como('prof@a.com'))
      .send({ ...pref, atiende: undefined, mostrarNombre: true })
      .expect(200);
    const ahora = enMin(100);
    await turno(ids.ana, new Date(ahora.getTime() + 25 * 60_000));
    await programados.revisar(ahora);
    expect(recibidos(celProf).map((a) => a.cuerpo)).toContain(
      'En 25 minutos con Ana G. · Consultorio 2',
    );
    await http()
      .put('/api/v1/notificaciones/preferencias')
      .set(como('prof@a.com'))
      .send({ ...pref, atiende: undefined, mostrarNombre: false })
      .expect(200);
  });

  it('manda el resumen del día a la hora elegida, una vez por día', async () => {
    // Antes de la hora (07:30 por defecto): nada.
    const temprano = new Date('2030-03-05T07:00:00Z');
    await turno(ids.ana, new Date('2030-03-05T10:00:00Z'));
    await turno(ids.ana, new Date('2030-03-05T15:00:00Z'));
    expect((await programados.revisar(temprano)).resumenes).toBe(0);

    const hora = new Date('2030-03-05T07:31:00Z');
    expect((await programados.revisar(hora)).resumenes).toBe(1);
    const resumen = recibidos(celProf).find((a) =>
      a.etiqueta.startsWith('resumen'),
    )!;
    expect(resumen).toMatchObject({
      titulo: 'Hoy tenés 2 consultas',
      cuerpo: 'La primera a las 10:00 y la última a las 15:00.',
    });
    expect(
      (await programados.revisar(new Date('2030-03-05T09:00:00Z'))).resumenes,
    ).toBe(0);
    // Recepción no atiende: no recibe resumen.
    expect(
      recibidos(celRecep).filter((a) => a.etiqueta.startsWith('resumen')),
    ).toEqual([]);
  });

  it('manda los avisos nuevos de la campana sin el detalle, y no los viejos', async () => {
    const ahora = new Date('2030-03-06T12:00:00Z');
    await prisma.aviso.create({
      data: {
        centroId: ids.a,
        destinatarioId: usuarios['recep@a.com'],
        tipo: TipoAviso.turno_movido,
        mensaje: 'Pablo movió el turno de Gómez, Ana María al jueves',
        creadoEn: new Date(ahora.getTime() - 60_000),
      },
    });
    await prisma.aviso.create({
      data: {
        centroId: ids.a,
        destinatarioId: usuarios['recep@a.com'],
        tipo: TipoAviso.turno_cancelado,
        mensaje: 'viejo',
        creadoEn: new Date(ahora.getTime() - 3 * 3600_000),
      },
    });
    const r = await programados.revisar(ahora);
    expect(r.campana).toBe(1);
    expect(recibidos(celRecep)).toEqual([
      expect.objectContaining({
        titulo: 'Cambio en tu agenda',
        cuerpo: 'Abrí Avisos para ver el detalle.',
        url: '/avisos',
      }),
    ]);
    expect(
      await prisma.aviso.count({
        where: { centroId: ids.a, pushRevisadoEn: null },
      }),
    ).toBe(0);
    transporte.enviados = [];
    expect((await programados.revisar(ahora)).campana).toBe(0);
  });

  it('el aviso de prueba llega a los equipos de la persona', async () => {
    const r = await http()
      .post('/api/v1/notificaciones/prueba')
      .set(como('prof@a.com'))
      .expect(200);
    expect(r.body).toEqual({ enviados: 1 });
    expect(recibidos(celProf)[0].titulo).toBe('Avisos activados');
    await http()
      .post('/api/v1/notificaciones/prueba')
      .set(como('admin@b.com'))
      .expect(400);
  });

  it('si el servicio responde 410, se quita la suscripción', async () => {
    transporte.respuesta = 410;
    await http()
      .post('/api/v1/notificaciones/prueba')
      .set(como('recep@a.com'))
      .expect(200);
    expect(
      await prisma.suscripcionPush.count({
        where: { usuarioId: usuarios['recep@a.com'] },
      }),
    ).toBe(0);
  });

  it('cada persona quita solo sus equipos', async () => {
    const { body } = await http()
      .get('/api/v1/notificaciones')
      .set(como('prof@a.com'));
    const id = body.equipos[0].id;
    expect(body.equipos[0].dispositivo).toBe('Android · Chrome');
    await http()
      .delete(`/api/v1/notificaciones/suscripciones/${id}`)
      .set(como('admin@b.com'))
      .expect(404);
    await http()
      .post('/api/v1/notificaciones/suscripciones/baja')
      .set(como('prof@a.com'))
      .send({ endpoint: celProf.endpoint })
      .expect(204);
    const despues = await http()
      .get('/api/v1/notificaciones')
      .set(como('prof@a.com'));
    expect(despues.body.equipos).toEqual([]);
  });

  it('las preferencias de un centro no se ven desde otro', async () => {
    const enB = await http()
      .get('/api/v1/notificaciones/preferencias')
      .set(como('admin@b.com'))
      .expect(200);
    expect(enB.body.minutosAntes).toBe(15);
    expect(enB.body.atiende).toBe(false);
  });

  it('borra el registro de avisos enviados después de 3 días', async () => {
    expect(
      await prisma.avisoPushEnviado.count({ where: { centroId: ids.a } }),
    ).toBeGreaterThan(0);
    await programados.revisar(new Date('2030-03-20T12:00:00Z'));
    expect(
      await prisma.avisoPushEnviado.count({
        where: {
          centroId: ids.a,
          enviadoEn: { lt: new Date('2030-03-17T12:00:00Z') },
        },
      }),
    ).toBe(0);
  });
});
