import type { DatosSesion } from '../../core/auth/auth.models';
import { MAS_TALITA, MENU_TALITA, visibles } from './menu';

const sesion = (rol: string, modulos?: string[]) =>
  ({
    rol,
    centro: { id: 'c1', modulos, plan: { codigo: 'individual' } },
  }) as unknown as DatosSesion;

describe('Menú de Talita Note', () => {
  it('arriba quedan solo Hoy, Agenda, Pacientes, Lugares y Recordatorios', () => {
    const textos = visibles(MENU_TALITA, sesion('admin', ['salas', 'cobros'])).map((m) => m.texto);
    expect(textos).toEqual(['Hoy', 'Agenda', 'Pacientes', 'Lugares', 'Recordatorios']);
  });

  it('en «Más» solo aparece lo que el plan trae', () => {
    const textos = visibles(MAS_TALITA, sesion('admin', ['salas', 'cobros'])).map((m) => m.texto);
    expect(textos).toContain('Cobros');
    expect(textos).toContain('Pagos a lugares');
    expect(textos).not.toContain('Obras sociales');
    expect(textos).not.toContain('Facturas');
  });

  it('sin rol no muestra nada', () => {
    expect(visibles(MENU_TALITA, null)).toEqual([]);
  });
});
