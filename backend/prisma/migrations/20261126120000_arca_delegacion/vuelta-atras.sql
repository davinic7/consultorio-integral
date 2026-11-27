-- Vuelta atrás de 20261126120000_arca_delegacion. Prisma no la corre sola:
--   npx prisma db execute --file prisma/migrations/20261126120000_arca_delegacion/vuelta-atras.sql
-- Se pierden el certificado de la plataforma y las delegaciones aprobadas; los
-- emisores que facturaban por delegación tienen que cargar su propio certificado.
DROP TABLE "proveedor_arca";
ALTER TABLE "config_fiscal" DROP COLUMN "delegacion_cuit", DROP COLUMN "conexion";
DROP TYPE "conexion_arca";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261126120000_arca_delegacion';
