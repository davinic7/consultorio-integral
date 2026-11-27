import { NotFoundException } from '@nestjs/common';
import { pagoVencido } from '../common/pago.js';
import { RegistroService, slugDe } from './registro.js';

describe('registro público', () => {
  it('arma el identificador del centro desde el nombre', () => {
    expect(slugDe('Consultorio Ñandú & Cía.')).toBe('consultorio-nandu-cia');
    expect(slugDe('  Centro   Integral Norte ')).toBe('centro-integral-norte');
    expect(slugDe('¡¡!!')).toBe('centro');
    expect(slugDe('a'.repeat(80))).toHaveLength(50);
  });

  it('cerrado: no muestra planes ni registra', async () => {
    const config = { get: () => false };
    const prisma = { plan: { findMany: vi.fn() } };
    const s = new RegistroService(
      prisma as never,
      {} as never,
      config as never,
    );
    expect(await s.planes()).toEqual({
      abierto: false,
      diasPrueba: 0,
      planes: [],
    });
    expect(prisma.plan.findMany).not.toHaveBeenCalled();
    await expect(s.registrar({} as never)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('el pago cubre hasta el día indicado inclusive, en la zona del centro', () => {
    const zona = 'America/Argentina/Catamarca';
    // 23:30 del 26/11 en Argentina = 02:30 del 27/11 en UTC.
    const ahora = new Date('2026-11-27T02:30:00Z');
    expect(pagoVencido('2026-11-26', zona, ahora)).toBe(false);
    expect(pagoVencido('2026-11-25', zona, ahora)).toBe(true);
    expect(pagoVencido(null, zona, ahora)).toBe(false);
  });
});
