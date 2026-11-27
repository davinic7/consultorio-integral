import 'dotenv/config';
import { TODOS_LOS_MODULOS } from './ayudas.js';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import forge from 'node-forge';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { hashPassword } from '../src/auth/password.js';
import { etiqueta, type Transporte } from '../src/facturacion/arca.js';
import { PrismaClient, Rol } from '../src/generated/prisma/client.js';
import { adaptadorPg } from '../src/prisma/adaptador.js';

const url = process.env.TEST_DATABASE_URL;
const CLAVE = 'clave-de-prueba-123';
const CUIT_PLATAFORMA = '20111111112';
const CUIT_A = '20123456786';
const CUIT_A_OTRO = '30712345671';

/** Firma un pedido de certificado con una CA de prueba (lo que hace ARCA). */
function firmarCsr(csrPem: string): string {
  const ca = forge.pki.rsa.generateKeyPair(1024);
  const csr = forge.pki.certificationRequestFromPem(csrPem);
  const cert = forge.pki.createCertificate();
  cert.publicKey = csr.publicKey!;
  cert.serialNumber = '03';
  cert.validity.notBefore = new Date('2026-01-01T00:00:00Z');
  cert.validity.notAfter = new Date('2028-06-30T00:00:00Z');
  cert.setSubject(csr.subject.attributes);
  cert.setIssuer([{ name: 'commonName', value: 'CA de prueba' }]);
  cert.sign(ca.privateKey, forge.md.sha256.create());
  return forge.pki.certificateToPem(cert);
}

describe.skipIf(!url)('ARCA por delegación en la plataforma (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaClient;
  const tokens: Record<string, string> = {};
  const ids: Record<string, string> = {};
  /** Lo que se mandó a ARCA de mentira: acción y CUIT del pedido. */
  const pedidos: { accion: string; cuit: string | null }[] = [];

  const http = () => request(app.getHttpServer());
  const como = (quien: string) => ({
    Authorization: `Bearer ${tokens[quien]}`,
  });
  const sa = () => como('super@plataforma.com');
  const adminA = () => como('admin@a.com');
  const adminB = () => como('admin@b.com');

  const transporte: Transporte = async (u, xml, accion) => {
    pedidos.push({
      accion: u.includes('wsaa') ? 'wsaa' : accion.split('/').pop()!,
      cuit: etiqueta(xml, 'Cuit'),
    });
    if (u.includes('wsaa'))
      return (
        '<loginCmsReturn>&lt;loginTicketResponse&gt;&lt;expirationTime&gt;2099-01-01T00:00:00Z' +
        '&lt;/expirationTime&gt;&lt;token&gt;T&lt;/token&gt;&lt;sign&gt;S&lt;/sign&gt;&lt;/loginTicketResponse&gt;</loginCmsReturn>'
      );
    if (accion.endsWith('FEDummy'))
      return '<AppServer>OK</AppServer><DbServer>OK</DbServer><AuthServer>OK</AuthServer>';
    return '<CbteNro>7</CbteNro>';
  };

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.LOGIN_LIMITE_POR_MIN = '1000';
    prisma = new PrismaClient({ adapter: adaptadorPg(url!) });
    await prisma.$executeRawUnsafe(
      'TRUNCATE centros, planes, usuarios, proveedor_arca RESTART IDENTITY CASCADE',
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
    ids.a = a.id;
    ids.b = b.id;
    const passwordHash = await hashPassword(CLAVE);
    await prisma.usuario.create({
      data: {
        email: 'super@plataforma.com',
        nombre: 'Super',
        passwordHash,
        esSuperadmin: true,
      },
    });
    for (const [email, centroId] of [
      ['admin@a.com', a.id],
      ['admin@b.com', b.id],
    ] as const) {
      const u = await prisma.usuario.create({
        data: { email, nombre: email, passwordHash },
      });
      await prisma.miembro.create({
        data: { centroId, usuarioId: u.id, rol: Rol.admin },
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
    const { FacturacionService } =
      await import('../src/facturacion/facturacion.js');
    const { ProveedorArcaService } =
      await import('../src/facturacion/proveedor.js');
    app.get(FacturacionService).transporte = transporte;
    app.get(ProveedorArcaService).transporte = transporte;
    for (const quien of [
      'super@plataforma.com',
      'admin@a.com',
      'admin@b.com',
    ]) {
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

  it('solo el superadmin maneja el certificado de la plataforma', async () => {
    await http().get('/api/v1/plataforma/arca').set(adminA()).expect(403);
    await http()
      .post('/api/v1/plataforma/arca/homologacion/pedido-certificado')
      .set(adminA())
      .expect(403);
    const res = await http()
      .get('/api/v1/plataforma/arca')
      .set(sa())
      .expect(200);
    expect(res.body).toEqual([
      expect.objectContaining({
        modo: 'homologacion',
        tieneCertificado: false,
      }),
      expect.objectContaining({ modo: 'produccion', tieneCertificado: false }),
    ]);
  });

  it('genera la clave en el servidor (cifrada) y acepta solo su certificado', async () => {
    await http()
      .post('/api/v1/plataforma/arca/homologacion/pedido-certificado')
      .set(sa())
      .expect(400); // sin CUIT
    await http()
      .put('/api/v1/plataforma/arca/homologacion')
      .set(sa())
      .send({ cuit: '20-11111111-2', alias: 'centrointegral' })
      .expect(200);
    const pedido = await http()
      .post('/api/v1/plataforma/arca/homologacion/pedido-certificado')
      .set(sa())
      .expect(200);
    expect(pedido.body.csr).toContain('CERTIFICATE REQUEST');
    const fila = await prisma.proveedorArca.findUniqueOrThrow({
      where: { modo: 'homologacion' },
    });
    expect(fila.clavePrivada).toMatch(/^v1:/);
    expect(fila.clavePrivada).not.toContain('PRIVATE KEY');

    const ajeno = firmarCsr(
      forge.pki.certificationRequestToPem(
        (() => {
          const k = forge.pki.rsa.generateKeyPair(1024);
          const c = forge.pki.createCertificationRequest();
          c.publicKey = k.publicKey;
          c.setSubject([{ name: 'commonName', value: 'otro' }]);
          c.sign(k.privateKey);
          return c;
        })(),
      ),
    );
    await http()
      .put('/api/v1/plataforma/arca/homologacion/certificado')
      .set(sa())
      .send({ certificado: ajeno })
      .expect(400);
    const cert = await http()
      .put('/api/v1/plataforma/arca/homologacion/certificado')
      .set(sa())
      .send({ certificado: firmarCsr(pedido.body.csr) })
      .expect(200);
    expect(cert.body[0]).toMatchObject({
      cuit: CUIT_PLATAFORMA,
      alias: 'centrointegral',
      tieneCertificado: true,
      certificadoVence: '2028-06-30T00:00:00.000Z',
    });

    const prueba = await http()
      .post('/api/v1/plataforma/arca/homologacion/probar')
      .set(sa())
      .expect(200);
    expect(prueba.body.mensaje).toContain('Ticket de acceso obtenido');
    expect(pedidos.filter((p) => p.accion === 'wsaa')).toHaveLength(1);
  });

  it('el centro ve a quién delegar y no factura hasta que el superadmin aprueba', async () => {
    const cfg = await http()
      .put('/api/v1/facturacion/config')
      .set(adminA())
      .send({ cuit: CUIT_A, modo: 'homologacion', conexion: 'delegacion' })
      .expect(200);
    expect(cfg.body).toMatchObject({
      conexion: 'delegacion',
      delegacionAprobada: false,
      plataforma: {
        homologacion: {
          cuit: CUIT_PLATAFORMA,
          alias: 'centrointegral',
          listo: true,
        },
        produccion: { listo: false },
      },
    });
    const sinAprobar = await http()
      .post('/api/v1/facturacion/probar')
      .set(adminA())
      .expect(409);
    expect(sinAprobar.body.message).toContain('apruebe la delegación');

    const lista = await http()
      .get('/api/v1/plataforma/arca/delegaciones')
      .set(sa())
      .expect(200);
    expect(lista.body).toEqual([
      expect.objectContaining({
        centro: 'A',
        emisor: null,
        cuit: CUIT_A,
        aprobada: false,
      }),
    ]);
    ids.configA = lista.body[0].configId;
    await http()
      .put(`/api/v1/plataforma/arca/delegaciones/${ids.a}/${ids.configA}`)
      .set(adminA())
      .send({ aprobada: true })
      .expect(403);
    const aprobada = await http()
      .put(`/api/v1/plataforma/arca/delegaciones/${ids.a}/${ids.configA}`)
      .set(sa())
      .send({ aprobada: true })
      .expect(200);
    expect(aprobada.body[0].aprobada).toBe(true);
  });

  it('factura en nombre del CUIT del centro con el ticket de la plataforma', async () => {
    pedidos.length = 0;
    const res = await http()
      .post('/api/v1/facturacion/probar')
      .set(adminA())
      .expect(200);
    expect(res.body.mensaje).toContain(
      'Última Factura C del punto de venta 1: 7',
    );
    // El pedido va con el CUIT del centro, y reusa el ticket que ya tenía la plataforma.
    expect(
      pedidos.find((p) => p.accion === 'FECompUltimoAutorizado')?.cuit,
    ).toBe(CUIT_A);
    expect(pedidos.some((p) => p.accion === 'wsaa')).toBe(false);
    const cfg = await http().get('/api/v1/facturacion/config').set(adminA());
    expect(cfg.body.delegacionAprobada).toBe(true);
  });

  it('cambiar el CUIT deja la delegación sin aprobar', async () => {
    const cfg = await http()
      .put('/api/v1/facturacion/config')
      .set(adminA())
      .send({ cuit: CUIT_A_OTRO })
      .expect(200);
    expect(cfg.body.delegacionAprobada).toBe(false);
    await http().post('/api/v1/facturacion/probar').set(adminA()).expect(409);
    const lista = await http()
      .get('/api/v1/plataforma/arca/delegaciones')
      .set(sa());
    expect(lista.body[0]).toMatchObject({ cuit: CUIT_A_OTRO, aprobada: false });
    // Volver al CUIT anterior tampoco revive la aprobación vieja.
    await http()
      .put('/api/v1/facturacion/config')
      .set(adminA())
      .send({ cuit: CUIT_A })
      .expect(200);
    await http().post('/api/v1/facturacion/probar').set(adminA()).expect(409);
  });

  it('otro centro no puede usar un CUIT aprobado en otro lado ni aprobar cruzado', async () => {
    await http()
      .put(`/api/v1/plataforma/arca/delegaciones/${ids.a}/${ids.configA}`)
      .set(sa())
      .send({ aprobada: true })
      .expect(200);
    await http()
      .put('/api/v1/facturacion/config')
      .set(adminB())
      .send({ cuit: CUIT_A, modo: 'homologacion', conexion: 'delegacion' })
      .expect(200);
    await http().post('/api/v1/facturacion/probar').set(adminB()).expect(409);
    // El id de la config de A con el centro B no existe.
    await http()
      .put(`/api/v1/plataforma/arca/delegaciones/${ids.b}/${ids.configA}`)
      .set(sa())
      .send({ aprobada: true })
      .expect(404);
  });

  it('sin certificado de producción en la plataforma, lo avisa', async () => {
    await http()
      .put('/api/v1/facturacion/config')
      .set(adminA())
      .send({ modo: 'produccion' })
      .expect(200);
    const res = await http()
      .post('/api/v1/facturacion/probar')
      .set(adminA())
      .expect(409);
    expect(res.body.message).toContain('certificado de ARCA de producción');
  });
});
