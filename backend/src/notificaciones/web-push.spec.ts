import {
  createDecipheriv,
  createECDH,
  createPublicKey,
  hkdfSync,
  randomBytes,
  verify,
} from 'node:crypto';
import {
  cifrarParaNavegador,
  clavesVapid,
  encabezadoVapid,
  endpointPermitido,
} from './web-push.js';

const MAESTRA = 'una-clave-maestra-de-prueba-con-mas-de-32-caracteres';

/** Lo que hace el navegador al recibir el aviso (RFC 8291), para comprobar el cifrado. */
function descifrarComoNavegador(
  cuerpo: Buffer,
  privadaNavegador: Buffer,
  auth: Buffer,
): Buffer {
  const sal = cuerpo.subarray(0, 16);
  const largoClave = cuerpo[20];
  const publicaServidor = cuerpo.subarray(21, 21 + largoClave);
  const cifrado = cuerpo.subarray(21 + largoClave);
  const ecdh = createECDH('prime256v1');
  ecdh.setPrivateKey(privadaNavegador);
  const secreto = ecdh.computeSecret(publicaServidor);
  const info = Buffer.concat([
    Buffer.from('WebPush: info\0'),
    ecdh.getPublicKey(),
    publicaServidor,
  ]);
  const ikm = Buffer.from(hkdfSync('sha256', secreto, auth, info, 32));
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
    hkdfSync('sha256', ikm, sal, Buffer.from('Content-Encoding: nonce\0'), 12),
  );
  const d = createDecipheriv('aes-128-gcm', cek, nonce);
  d.setAuthTag(cifrado.subarray(cifrado.length - 16));
  const plano = Buffer.concat([
    d.update(cifrado.subarray(0, cifrado.length - 16)),
    d.final(),
  ]);
  expect(plano[plano.length - 1]).toBe(2);
  return plano.subarray(0, plano.length - 1);
}

describe('Web Push', () => {
  it('cifra igual que el ejemplo de RFC 8291 (apéndice A)', () => {
    const cuerpo = cifrarParaNavegador(
      Buffer.from('When I grow up, I want to be a watermelon'),
      'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
      'BTBZMqHH6r4Tts7J_aSIgg',
      {
        privadaEfimera: Buffer.from(
          'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
          'base64url',
        ),
        sal: Buffer.from('DGv6ra1nlYgDCS1FRnbzlw', 'base64url'),
      },
    );
    expect(cuerpo.toString('base64url')).toBe(
      'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
    );
  });

  it('el navegador que se suscribió puede leer el aviso', () => {
    const navegador = createECDH('prime256v1');
    navegador.generateKeys();
    const auth = randomBytes(16);
    const contenido = Buffer.from(
      JSON.stringify({ titulo: 'Consulta a las 10:30' }),
    );
    const cuerpo = cifrarParaNavegador(
      contenido,
      navegador.getPublicKey().toString('base64url'),
      auth.toString('base64url'),
    );
    expect(
      descifrarComoNavegador(cuerpo, navegador.getPrivateKey(), auth),
    ).toEqual(contenido);
    // Otro navegador no.
    const otro = createECDH('prime256v1');
    otro.generateKeys();
    expect(() =>
      descifrarComoNavegador(cuerpo, otro.getPrivateKey(), auth),
    ).toThrow();
  });

  it('rechaza claves del navegador inválidas', () => {
    expect(() =>
      cifrarParaNavegador(
        Buffer.from('x'),
        Buffer.alloc(10).toString('base64url'),
        randomBytes(16).toString('base64url'),
      ),
    ).toThrow();
  });

  it('las claves VAPID salen siempre iguales de la misma clave maestra', () => {
    const a = clavesVapid(MAESTRA);
    const b = clavesVapid(MAESTRA);
    expect(a.publica).toBe(b.publica);
    expect(Buffer.from(a.publica, 'base64url')).toHaveLength(65);
    expect(clavesVapid(`${MAESTRA}x`).publica).not.toBe(a.publica);
  });

  it('firma el JWT de VAPID con ES256 para el origen del servicio', () => {
    const claves = clavesVapid(MAESTRA);
    const ahora = new Date('2026-12-11T12:00:00Z');
    const enc = encabezadoVapid(
      'https://fcm.googleapis.com/fcm/send/abc',
      claves,
      'mailto:avisos@ejemplo.com',
      ahora,
    );
    const [, jwt, k] = /^vapid t=([^,]+), k=(.+)$/.exec(enc)!;
    expect(k).toBe(claves.publica);
    const [cab, cuerpo, firma] = jwt.split('.');
    expect(JSON.parse(Buffer.from(cuerpo, 'base64url').toString())).toEqual({
      aud: 'https://fcm.googleapis.com',
      exp: Math.floor(ahora.getTime() / 1000) + 12 * 3600,
      sub: 'mailto:avisos@ejemplo.com',
    });
    const pub = Buffer.from(claves.publica, 'base64url');
    const clavePublica = createPublicKey({
      key: {
        kty: 'EC',
        crv: 'P-256',
        x: pub.subarray(1, 33).toString('base64url'),
        y: pub.subarray(33).toString('base64url'),
      },
      format: 'jwk',
    });
    expect(
      verify(
        'sha256',
        Buffer.from(`${cab}.${cuerpo}`),
        { key: clavePublica, dsaEncoding: 'ieee-p1363' },
        Buffer.from(firma, 'base64url'),
      ),
    ).toBe(true);
  });

  it('acepta solo servicios de avisos conocidos y por https', () => {
    expect(endpointPermitido('https://fcm.googleapis.com/fcm/send/abc')).toBe(
      true,
    );
    expect(endpointPermitido('https://web.push.apple.com/QGx')).toBe(true);
    expect(
      endpointPermitido('https://updates.push.services.mozilla.com/wpush/v2/x'),
    ).toBe(true);
    expect(
      endpointPermitido('https://wns2-par02p.notify.windows.com/w/?token=x'),
    ).toBe(true);
    expect(endpointPermitido('http://fcm.googleapis.com/fcm/send/abc')).toBe(
      false,
    );
    expect(endpointPermitido('https://fcm.googleapis.com:8443/x')).toBe(false);
    expect(
      endpointPermitido('https://evilfcm.googleapis.com.example.com/x'),
    ).toBe(false);
    expect(endpointPermitido('https://127.0.0.1/x')).toBe(false);
    expect(endpointPermitido('https://user@fcm.googleapis.com/x')).toBe(false);
    expect(endpointPermitido('no es una url')).toBe(false);
  });
});
