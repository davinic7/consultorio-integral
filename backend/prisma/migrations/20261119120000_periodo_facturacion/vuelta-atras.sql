-- Vuelta atrás de 20261119120000_periodo_facturacion. Prisma no la corre sola:
--   npx prisma db execute --file prisma/migrations/20261119120000_periodo_facturacion/vuelta-atras.sql
-- Antes hay que correr la vuelta atrás de 20261119120001_modulo_conciliacion.
-- Se pierde solo el período de facturación de cada sesión (siguen facturadas).

ALTER TABLE "prestaciones" DROP CONSTRAINT "prestaciones_periodo_facturacion";
ALTER TABLE "prestaciones" DROP COLUMN "periodo_facturacion";

DELETE FROM "plan_modulos" WHERE "modulo" = 'conciliacion';
ALTER TYPE "modulo" RENAME TO "modulo_nuevo";
CREATE TYPE "modulo" AS ENUM ('agenda', 'asistencia', 'pacientes', 'cobros', 'liquidacion', 'reportes', 'obras_sociales', 'facturacion_arca', 'notas', 'salas', 'dictado', 'arca_por_profesional');
ALTER TABLE "plan_modulos"
  ALTER COLUMN "modulo" TYPE "modulo" USING ("modulo"::text::"modulo");
DROP TYPE "modulo_nuevo";

DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261119120000_periodo_facturacion';
