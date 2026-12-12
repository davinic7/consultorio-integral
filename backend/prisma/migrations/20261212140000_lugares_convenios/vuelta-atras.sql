-- Vuelta atrás de 20261212140000_lugares_convenios. Prisma no la corre sola:
--   npx prisma db execute --file prisma/migrations/20261212140000_lugares_convenios/vuelta-atras.sql
-- Se pierden los convenios con los lugares, las marcas de pagado, el lugar habitual
-- de cada paciente y el tipo y enlace de los lugares.
DROP TABLE "pagos_lugar";
DROP TABLE "convenios_lugar";
ALTER TABLE "pacientes" DROP COLUMN "lugar_id";
ALTER TABLE "salas" DROP COLUMN "enlace", DROP COLUMN "tipo";
DROP TYPE "frecuencia_pago";
DROP TYPE "tipo_lugar";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261212140000_lugares_convenios';
