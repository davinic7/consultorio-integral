import { horaEnPosicion, PX_POR_HORA, ubicarBloques } from './bloques';

describe('ubicarBloques', () => {
  it('ubica por horario', () => {
    const [b] = ubicarBloques([{ hora: '08:00', horaFin: '08:45' }]);
    expect(b.top).toBe(PX_POR_HORA); // 1 h después de las 07:00
    expect(b.alto).toBe(PX_POR_HORA * 0.75);
    expect(b).toMatchObject({ izquierda: 0, ancho: 100 });
  });

  it('pone lado a lado los superpuestos y deja entero al que no choca', () => {
    const b = ubicarBloques([
      { hora: '10:00', horaFin: '11:00' },
      { hora: '10:30', horaFin: '11:30' },
      { hora: '12:00', horaFin: '12:30' },
    ]);
    expect(b.map((x) => [x.izquierda, x.ancho])).toEqual([
      [0, 50],
      [50, 50],
      [0, 100],
    ]);
  });

  it('los contiguos no se consideran superpuestos', () => {
    const b = ubicarBloques([
      { hora: '10:00', horaFin: '10:45' },
      { hora: '10:45', horaFin: '11:30' },
    ]);
    expect(b.every((x) => x.ancho === 100)).toBe(true);
  });
});

describe('horaEnPosicion', () => {
  it('redondea a 15 minutos dentro del horario visible', () => {
    expect(horaEnPosicion(0)).toBe('07:00');
    expect(horaEnPosicion(PX_POR_HORA * 3 + 20)).toBe('10:15');
    expect(horaEnPosicion(-50)).toBe('07:00');
  });
});

describe('horario visible del centro', () => {
  const rango = { inicio: 8, fin: 20 };

  it('ubica los turnos desde la hora de inicio del centro y corta lo que queda afuera', () => {
    const [b] = ubicarBloques([{ hora: '09:00', horaFin: '10:00' }], rango);
    expect(b.top).toBe(PX_POR_HORA);
    const [cortado] = ubicarBloques([{ hora: '19:30', horaFin: '21:00' }], rango);
    expect(cortado.alto).toBe(PX_POR_HORA / 2);
    expect(ubicarBloques([{ hora: '07:00', horaFin: '07:45' }], rango)).toEqual([]);
  });

  it('las horas al tocar o soltar quedan dentro del horario', () => {
    expect(horaEnPosicion(0, rango)).toBe('08:00');
    expect(horaEnPosicion(PX_POR_HORA * 50, rango)).toBe('19:45');
    expect(horaEnPosicion(PX_POR_HORA * 50, { inicio: 0, fin: 24 })).toBe('23:45');
  });
});
