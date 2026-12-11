-- Vuelta atrás de 20261211200000_cruce_pagos. Prisma no la corre sola:
--   npx prisma db execute --file prisma/migrations/20261211200000_cruce_pagos/vuelta-atras.sql
-- Se pierden los pagos de obras sociales registrados y los cobros de sesiones
-- que se dieron por cobrados con ellos.
DELETE FROM "pagos" WHERE "pago_financiador_id" IS NOT NULL;
ALTER TABLE "pagos" DROP CONSTRAINT IF EXISTS "pagos_centro_id_pago_financiador_id_fkey";
ALTER TABLE "pagos" DROP COLUMN IF EXISTS "pago_financiador_id";
DROP TABLE IF EXISTS "pagos_financiador";
ALTER TABLE "financiadores" DROP CONSTRAINT IF EXISTS "financiadores_descuento_pago_check";
ALTER TABLE "financiadores" DROP COLUMN IF EXISTS "paga_por",
  DROP COLUMN IF EXISTS "descuento_pago",
  DROP COLUMN IF EXISTS "dias_espera_pago";
