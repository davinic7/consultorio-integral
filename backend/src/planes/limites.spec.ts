import type { PrismaService } from '../prisma/prisma.service.js';
import { LimitesPlan, type LimitesDelPlan } from './planes.js';

const PLAN: LimitesDelPlan = {
  nombre: 'Individual',
  maxProfesionales: 1,
  maxSalas: 0,
  maxUsuarios: 2,
};

function armar(miembrosActivos: number) {
  const centro = { findUnique: vi.fn().mockResolvedValue({ plan: PLAN }) };
  const prisma = { centro } as unknown as PrismaService;
  const tx = {
    profesional: { count: vi.fn() },
    sala: { count: vi.fn() },
    miembro: { count: vi.fn().mockResolvedValue(miembrosActivos) },
  };
  return { limites: new LimitesPlan(prisma), centro, tx };
}

describe('LimitesPlan.exigirLugar', () => {
  it('con el plan ya leído, dentro de una transacción no consulta afuera de ella', async () => {
    const { limites, centro, tx } = armar(1);
    await limites.exigirLugar('c1', 'usuarios', tx as never, PLAN);
    expect(centro.findUnique).not.toHaveBeenCalled();
    expect(tx.miembro.count).toHaveBeenCalledWith({ where: { activo: true } });
  });

  it('sin el plan, lo lee', async () => {
    const { limites, centro, tx } = armar(1);
    await limites.exigirLugar('c1', 'usuarios', tx as never);
    expect(centro.findUnique).toHaveBeenCalledTimes(1);
  });

  it('con el límite lleno, 403 con el nombre del plan', async () => {
    const { limites, tx } = armar(2);
    await expect(
      limites.exigirLugar('c1', 'usuarios', tx as never, PLAN),
    ).rejects.toThrow('El plan Individual permite hasta 2 personas con acceso');
  });

  it('un centro sin plan no tiene límites', async () => {
    const { limites, tx } = armar(99);
    await limites.exigirLugar('c1', 'usuarios', tx as never, null);
    expect(tx.miembro.count).not.toHaveBeenCalled();
  });
});
