import { sumarMes } from './plataforma';

describe('sumarMes', () => {
  it('suma un mes; si el mes siguiente es más corto, queda en su último día', () => {
    expect(sumarMes('2026-11-27')).toBe('2026-12-27');
    expect(sumarMes('2026-12-15')).toBe('2027-01-15');
    expect(sumarMes('2027-01-31')).toBe('2027-02-28');
    expect(sumarMes('2028-01-31')).toBe('2028-02-29');
  });
});
