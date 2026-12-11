import { claveABytes, esIphone, estadoDelEquipo, mismaClave } from './app-celular.service';

describe('app en el celular', () => {
  it('convierte la clave pública base64url a bytes', () => {
    // "hola?" en base64url, sin relleno y con el carácter "_" (que en base64 es "/").
    expect(Array.from(claveABytes('aG9sYT8'))).toEqual([104, 111, 108, 97, 63]);
    expect(Array.from(claveABytes('_-8'))).toEqual([255, 239]);
  });

  it('compara la clave de una suscripción existente', () => {
    const clave = new Uint8Array([1, 2, 3]);
    expect(mismaClave(new Uint8Array([1, 2, 3]).buffer, clave)).toBe(true);
    expect(mismaClave(new Uint8Array([1, 2, 4]).buffer, clave)).toBe(false);
    expect(mismaClave(new Uint8Array([1, 2]).buffer, clave)).toBe(false);
    expect(mismaClave(null, clave)).toBe(false);
  });

  it('reconoce iPhone y iPad (también el iPad que se presenta como Mac)', () => {
    expect(esIphone('Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X)')).toBe(true);
    expect(esIphone('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 'MacIntel', 5)).toBe(true);
    expect(esIphone('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 'MacIntel', 0)).toBe(false);
    expect(esIphone('Mozilla/5.0 (Linux; Android 14; Pixel 8)', 'Linux armv8l', 5)).toBe(false);
  });

  describe('estado de los avisos', () => {
    const base = {
      soportaPush: true,
      iphone: false,
      instalada: false,
      permiso: 'default' as NotificationPermission | 'sin-soporte',
      suscriptoParaEstaCuenta: false,
    };

    it('en iPhone sin instalar pide agregar la app a la pantalla de inicio', () => {
      expect(estadoDelEquipo({ ...base, soportaPush: false, iphone: true })).toBe(
        'iphone-sin-instalar',
      );
      expect(estadoDelEquipo({ ...base, soportaPush: false, iphone: true, instalada: true })).toBe(
        'sin-soporte',
      );
    });

    it('sin soporte, bloqueado, inactivo o activo', () => {
      expect(estadoDelEquipo({ ...base, soportaPush: false })).toBe('sin-soporte');
      expect(estadoDelEquipo({ ...base, permiso: 'denied' })).toBe('bloqueado');
      expect(estadoDelEquipo(base)).toBe('inactivo');
      // Permiso dado pero suscripción de otra cuenta: para esta cuenta está inactivo.
      expect(estadoDelEquipo({ ...base, permiso: 'granted' })).toBe('inactivo');
      expect(estadoDelEquipo({ ...base, permiso: 'granted', suscriptoParaEstaCuenta: true })).toBe(
        'activo',
      );
    });
  });
});
