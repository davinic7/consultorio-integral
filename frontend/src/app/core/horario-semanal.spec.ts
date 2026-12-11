import type { HorarioAtencion } from './api/modelos';
import { lugarSugerido } from './horario-semanal';

const franja = (
  diaSemana: number,
  desde: string,
  hasta: string,
  nombre: string,
  activa = true,
): HorarioAtencion => ({
  id: `${diaSemana}${desde}`,
  profesionalId: 'p1',
  diaSemana,
  desde,
  hasta,
  sala: { id: nombre, nombre, direccion: null, activa },
});

describe('lugarSugerido', () => {
  // 2026-12-14 es lunes; 2026-12-16, miércoles.
  const horario = [
    franja(1, '08:00', '12:00', 'Consultorio centro'),
    franja(1, '14:00', '18:00', 'Escuela'),
    franja(3, '09:00', '13:00', 'Clínica', false),
  ];

  it('elige la franja del día y la hora', () => {
    expect(lugarSugerido(horario, 'p1', '2026-12-14', '08:00')?.sala.nombre).toBe(
      'Consultorio centro',
    );
    expect(lugarSugerido(horario, 'p1', '2026-12-14', '15:30')?.sala.nombre).toBe('Escuela');
  });

  it('la hora de fin ya queda afuera, igual que otro día u otro profesional', () => {
    expect(lugarSugerido(horario, 'p1', '2026-12-14', '12:00')).toBeNull();
    expect(lugarSugerido(horario, 'p1', '2026-12-15', '09:00')).toBeNull();
    expect(lugarSugerido(horario, 'p2', '2026-12-14', '09:00')).toBeNull();
  });

  it('no sugiere un lugar dado de baja', () => {
    expect(lugarSugerido(horario, 'p1', '2026-12-16', '10:00')).toBeNull();
  });
});
