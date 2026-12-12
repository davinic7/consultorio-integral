import { describe, expect, it } from 'vitest';
import {
  periodoAnterior,
  periodoCerrado,
  periodoQueContiene,
} from './periodos.js';

describe('periodos de pago a un lugar', () => {
  it('semanal va de lunes a domingo', () => {
    // 2026-12-12 es sábado.
    expect(periodoQueContiene('2026-12-12', 'semanal')).toEqual({
      desde: '2026-12-07',
      hasta: '2026-12-13',
    });
    expect(periodoQueContiene('2026-12-07', 'semanal').desde).toBe(
      '2026-12-07',
    );
    expect(periodoQueContiene('2026-12-13', 'semanal').desde).toBe(
      '2026-12-07',
    );
  });

  it('quincenal parte el mes en el 15', () => {
    expect(periodoQueContiene('2026-02-15', 'quincenal')).toEqual({
      desde: '2026-02-01',
      hasta: '2026-02-15',
    });
    expect(periodoQueContiene('2026-02-16', 'quincenal')).toEqual({
      desde: '2026-02-16',
      hasta: '2026-02-28',
    });
  });

  it('mensual es el mes calendario', () => {
    expect(periodoQueContiene('2026-12-31', 'mensual')).toEqual({
      desde: '2026-12-01',
      hasta: '2026-12-31',
    });
  });

  it('el anterior cruza meses y años', () => {
    expect(
      periodoAnterior(
        { desde: '2027-01-01', hasta: '2027-01-15' },
        'quincenal',
      ),
    ).toEqual({ desde: '2026-12-16', hasta: '2026-12-31' });
    expect(
      periodoAnterior({ desde: '2027-01-01', hasta: '2027-01-31' }, 'mensual'),
    ).toEqual({ desde: '2026-12-01', hasta: '2026-12-31' });
    expect(
      periodoAnterior({ desde: '2026-12-07', hasta: '2026-12-13' }, 'semanal'),
    ).toEqual({ desde: '2026-11-30', hasta: '2026-12-06' });
  });

  it('cerrado solo cuando ya pasó el último día', () => {
    const p = { desde: '2026-12-07', hasta: '2026-12-13' };
    expect(periodoCerrado(p, '2026-12-13')).toBe(false);
    expect(periodoCerrado(p, '2026-12-14')).toBe(true);
  });
});
