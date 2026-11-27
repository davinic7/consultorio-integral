-- Registro público de centros y fecha hasta la que está pago el servicio.
-- Los centros existentes quedan sin vencimiento (pago_hasta NULL), como hasta ahora.
ALTER TABLE "centros"
  ADD COLUMN "pago_hasta" DATE,
  ADD COLUMN "registro_publico" BOOLEAN NOT NULL DEFAULT false;
