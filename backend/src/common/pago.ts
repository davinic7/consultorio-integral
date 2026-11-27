import { aLocal } from './tiempo.js';

/**
 * El pago (o la prueba) cubre hasta `pagoHasta` inclusive, en la zona del centro.
 * Vencido, el centro queda en solo lectura (docs/decisiones.md §25).
 */
export function pagoVencido(
  pagoHasta: string | null,
  zona: string,
  ahora = new Date(),
): boolean {
  return pagoHasta !== null && aLocal(ahora, zona).fecha > pagoHasta;
}
