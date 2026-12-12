import { ultimoUso } from './avisos-celular';

describe('avisos en el celular', () => {
  const ahora = new Date('2030-03-04T12:00:00Z');

  it('dice hace cuánto llegó el último aviso a un equipo', () => {
    expect(ultimoUso(null, ahora)).toBe('Todavía no recibió avisos');
    expect(ultimoUso('2030-03-04T11:59:50Z', ahora)).toBe('Último aviso: recién');
    expect(ultimoUso('2030-03-04T11:45:00Z', ahora)).toBe('Último aviso: hace 15 min');
    expect(ultimoUso('2030-03-04T09:00:00Z', ahora)).toBe('Último aviso: hace 3 h');
    expect(ultimoUso('2030-03-03T12:00:00Z', ahora)).toBe('Último aviso: hace 1 día');
    expect(ultimoUso('2030-02-25T12:00:00Z', ahora)).toBe('Último aviso: hace 7 días');
  });
});
