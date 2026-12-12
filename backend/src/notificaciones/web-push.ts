import {
  createCipheriv,
  createECDH,
  createHash,
  createPrivateKey,
  hkdfSync,
  randomBytes,
  sign,
  type KeyObject,
} from 'node:crypto';

/**
 * Web Push sin librerías externas, solo con node:crypto (decisiones.md §31):
 *
 * - VAPID (RFC 8292): el servidor firma con ES256 un JWT corto para el servicio de
 *   avisos del navegador. La clave sale de DATOS_CLAVE_MAESTRA, así no hay otra
 *   variable que guardar ni que perder.
 * - Cifrado del contenido (RFC 8291, `aes128gcm` de RFC 8188): el servicio de avisos
 *   (Google, Apple, Mozilla, Microsoft) no puede leer lo que lleva el aviso; solo
 *   el navegador que se suscribió.
 */

/** Servicios de avisos de los navegadores. Cualquier otra dirección se rechaza. */
const SERVICIOS_PERMITIDOS = [
  'fcm.googleapis.com', // Chrome, Edge en Android, Samsung Internet, Opera
  'android.googleapis.com',
  'push.services.mozilla.com', // Firefox
  'push.apple.com', // Safari (iPhone desde iOS 16.4 con la app en la pantalla de inicio)
  'notify.windows.com', // Edge en Windows
];

/** La dirección es https y de un servicio de avisos conocido (evita que se use para llamar a otro lado). */
export function endpointPermitido(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (
    url.protocol !== 'https:' ||
    url.port !== '' ||
    url.username ||
    url.password
  ) {
    return false;
  }
  const host = url.hostname.toLowerCase();
  return SERVICIOS_PERMITIDOS.some((s) => host === s || host.endsWith(`.${s}`));
}

const b64u = (b: Buffer | Uint8Array) => Buffer.from(b).toString('base64url');

/** Orden del grupo de la curva P-256. */
const ORDEN_P256 = BigInt(
  '0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551',
);

export interface ClavesVapid {
  /** Pública sin comprimir (65 bytes) en base64url: la que se le da al navegador. */
  publica: string;
  privada: KeyObject;
}

/**
 * Claves VAPID derivadas de la clave maestra (HKDF con un contexto propio, así no
 * se parecen a ninguna otra clave del sistema). Siempre dan lo mismo para la misma
 * maestra: las suscripciones siguen andando después de reiniciar o volver a publicar.
 */
export function clavesVapid(maestra: string): ClavesVapid {
  let d = 0n;
  for (let intento = 0; d === 0n || d >= ORDEN_P256; intento++) {
    const bytes = Buffer.from(
      hkdfSync(
        'sha256',
        Buffer.from(maestra, 'utf8'),
        Buffer.from('centro-integral'),
        Buffer.from(`vapid-p256:${intento}`),
        32,
      ),
    );
    d = BigInt(`0x${bytes.toString('hex')}`);
  }
  const dBytes = Buffer.from(d.toString(16).padStart(64, '0'), 'hex');
  const ecdh = createECDH('prime256v1');
  ecdh.setPrivateKey(dBytes);
  const publica = ecdh.getPublicKey();
  const privada = createPrivateKey({
    key: {
      kty: 'EC',
      crv: 'P-256',
      d: b64u(dBytes),
      x: b64u(publica.subarray(1, 33)),
      y: b64u(publica.subarray(33, 65)),
    },
    format: 'jwk',
  });
  return { publica: b64u(publica), privada };
}

/** Encabezado Authorization de VAPID para un servicio de avisos. Vale 12 horas. */
export function encabezadoVapid(
  endpoint: string,
  claves: ClavesVapid,
  contacto: string,
  ahora = new Date(),
): string {
  const audiencia = new URL(endpoint).origin;
  const cabecera = b64u(
    Buffer.from(JSON.stringify({ typ: 'JWT', alg: 'ES256' })),
  );
  const cuerpo = b64u(
    Buffer.from(
      JSON.stringify({
        aud: audiencia,
        exp: Math.floor(ahora.getTime() / 1000) + 12 * 3600,
        sub: contacto,
      }),
    ),
  );
  const firma = sign('sha256', Buffer.from(`${cabecera}.${cuerpo}`), {
    key: claves.privada,
    dsaEncoding: 'ieee-p1363',
  });
  return `vapid t=${cabecera}.${cuerpo}.${b64u(firma)}, k=${claves.publica}`;
}

/** Tamaño de registro declarado (un solo registro; el contenido es chico). */
const TAMANO_REGISTRO = 4096;

/**
 * Cifra el contenido para un navegador (RFC 8291). `p256dh` y `auth` son los que dio
 * el navegador al suscribirse, en base64url. Devuelve el cuerpo listo para mandar con
 * `Content-Encoding: aes128gcm`.
 */
export function cifrarParaNavegador(
  contenido: Buffer,
  p256dh: string,
  auth: string,
  /** Solo para tests: el par efímero y la sal. */
  fijos?: { privadaEfimera: Buffer; sal: Buffer },
): Buffer {
  const publicaNavegador = Buffer.from(p256dh, 'base64url');
  const secretoAuth = Buffer.from(auth, 'base64url');
  if (publicaNavegador.length !== 65 || publicaNavegador[0] !== 4) {
    throw new Error('clave p256dh inválida');
  }
  if (secretoAuth.length !== 16) throw new Error('secreto auth inválido');
  if (contenido.length > TAMANO_REGISTRO - 17 - 86) {
    throw new Error('contenido demasiado largo');
  }

  const efimera = createECDH('prime256v1');
  if (fijos) efimera.setPrivateKey(fijos.privadaEfimera);
  else efimera.generateKeys();
  const publicaServidor = efimera.getPublicKey();
  const secretoEcdh = efimera.computeSecret(publicaNavegador);

  const infoClave = Buffer.concat([
    Buffer.from('WebPush: info\0'),
    publicaNavegador,
    publicaServidor,
  ]);
  const ikm = Buffer.from(
    hkdfSync('sha256', secretoEcdh, secretoAuth, infoClave, 32),
  );
  const sal = fijos?.sal ?? randomBytes(16);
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

  const cifrador = createCipheriv('aes-128-gcm', cek, nonce);
  // 0x02: delimitador del último (y único) registro.
  const cifrado = Buffer.concat([
    cifrador.update(Buffer.concat([contenido, Buffer.from([2])])),
    cifrador.final(),
    cifrador.getAuthTag(),
  ]);

  const rs = Buffer.alloc(4);
  rs.writeUInt32BE(TAMANO_REGISTRO);
  return Buffer.concat([
    sal,
    rs,
    Buffer.from([publicaServidor.length]),
    publicaServidor,
    cifrado,
  ]);
}

/** Resumen corto de una dirección, para los registros (nunca la dirección entera). */
export function idEndpoint(endpoint: string): string {
  return createHash('sha256').update(endpoint).digest('hex').slice(0, 10);
}
