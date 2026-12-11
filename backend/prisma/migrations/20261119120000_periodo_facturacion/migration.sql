-- Etapa 2 (conciliación): período de facturación por sesión y módulo nuevo.
-- Vuelta atrás: vuelta-atras.sql en esta carpeta.

-- Módulo nuevo. Se suma a los planes en la migración siguiente (un valor nuevo de
-- un enum no se puede usar en la misma migración que lo crea).
ALTER TYPE "modulo" ADD VALUE 'conciliacion';

-- Mes en que se facturó o presentó la sesión (primer día del mes).
ALTER TABLE "prestaciones" ADD COLUMN "periodo_facturacion" DATE;

-- Las que ya estaban facturadas toman el mes de la sesión.
UPDATE "prestaciones" SET "periodo_facturacion" = "periodo" WHERE "facturada";

ALTER TABLE "prestaciones" ADD CONSTRAINT "prestaciones_periodo_facturacion"
  CHECK ("facturada" = ("periodo_facturacion" IS NOT NULL)
    AND ("periodo_facturacion" IS NULL OR EXTRACT(DAY FROM "periodo_facturacion") = 1));
