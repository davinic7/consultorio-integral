import { ConflictException } from '@nestjs/common';
import {
  esBloqueoMutuo,
  esSuperposicion,
  TurnosService,
} from './turnos.service.js';

/** Error como los que devuelve Prisma con el adaptador de PostgreSQL. */
const errorBase = (codigo: string, mensaje: string) =>
  Object.assign(new Error(mensaje), {
    meta: { driverAdapterError: { cause: { originalCode: codigo } } },
  });

describe('turnos: errores de la base al guardar', () => {
  const superpuesto = errorBase(
    '23P01',
    'conflicting key value violates exclusion constraint "turnos_sala_sin_superposicion"',
  );
  const bloqueo = errorBase('40P01', 'deadlock detected');

  it('reconoce la superposición y el bloqueo mutuo', () => {
    expect(esSuperposicion(superpuesto)).toBe(true);
    expect(esSuperposicion(bloqueo)).toBe(false);
    expect(esBloqueoMutuo(bloqueo)).toBe(true);
    expect(esBloqueoMutuo(new Error('otra cosa'))).toBe(false);
  });

  // `guardar` es privado: se prueba directo, sin el resto del servicio.
  const guardar = <T>(op: () => Promise<T>) =>
    (
      Object.create(TurnosService.prototype) as {
        guardar: (op: () => Promise<T>) => Promise<T>;
      }
    ).guardar(op);

  it('ante un bloqueo mutuo reintenta una vez; si choca, responde 409', async () => {
    const op = vi
      .fn()
      .mockRejectedValueOnce(bloqueo)
      .mockRejectedValueOnce(superpuesto);
    await expect(guardar(op)).rejects.toBeInstanceOf(ConflictException);
    expect(op).toHaveBeenCalledTimes(2);
  });

  it('si el reintento sale bien, guarda', async () => {
    const op = vi
      .fn()
      .mockRejectedValueOnce(bloqueo)
      .mockResolvedValueOnce('ok');
    await expect(guardar(op)).resolves.toBe('ok');
  });

  it('no reintenta más de una vez ni otros errores', async () => {
    const op = vi.fn().mockRejectedValue(bloqueo);
    await expect(guardar(op)).rejects.toBe(bloqueo);
    expect(op).toHaveBeenCalledTimes(2);
    const otro = vi.fn().mockRejectedValue(new Error('otra cosa'));
    await expect(guardar(otro)).rejects.toThrow('otra cosa');
    expect(otro).toHaveBeenCalledTimes(1);
  });
});
