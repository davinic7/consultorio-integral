/**
 * Reglas de Mi jornada que no dependen de la base: de dónde sale la cobertura de
 * un renglón, si se puede corregir ahí mismo y por qué no.
 */

/** Días hacia atrás que se revisan para avisar sesiones sin cargar. */
export const DIAS_PENDIENTES = 30;

/** Cuántos pendientes se listan como mucho (el total se informa igual). */
export const MAX_PENDIENTES = 100;

export interface FinanciadorBreve {
  id: string;
  nombre: string;
  tipo: string;
}

export interface CoberturaRenglon {
  /** De la sesión (ya registrada para cobrar) o, si todavía no hay, del paciente. */
  origen: 'sesion' | 'paciente';
  financiador: FinanciadorBreve | null;
  /** Sin cobertura en un centro que no atiende particulares: dato que falta cargar. */
  faltante: boolean;
  prestacionId: string | null;
  /** Se puede corregir desde Mi jornada (admin y recepción). */
  editable: boolean;
  /** Por qué no se puede corregir, si no se puede. */
  motivo: string | null;
}

export function coberturaRenglon(d: {
  puedeCorregir: boolean;
  atiendeParticulares: boolean;
  paciente: { financiador: FinanciadorBreve | null };
  prestacion: {
    id: string;
    financiador: FinanciadorBreve | null;
    conPagos: boolean;
    conFactura: boolean;
    liquidacionCerrada: boolean;
  } | null;
}): CoberturaRenglon {
  const p = d.prestacion;
  const financiador = p ? p.financiador : d.paciente.financiador;
  const faltante =
    !d.atiendeParticulares &&
    (!financiador || financiador.tipo === 'particular');
  let motivo: string | null = null;
  if (!d.puedeCorregir) motivo = 'La corrigen administración o recepción';
  else if (p?.conFactura) motivo = 'La sesión ya tiene factura electrónica';
  else if (p?.liquidacionCerrada) motivo = 'La liquidación de ese mes está cerrada';
  else if (p?.conPagos) motivo = 'La sesión tiene pagos registrados';
  return {
    origen: p ? 'sesion' : 'paciente',
    financiador,
    faltante,
    prestacionId: p?.id ?? null,
    editable: motivo === null,
    motivo,
  };
}
