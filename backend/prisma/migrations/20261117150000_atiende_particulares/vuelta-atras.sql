-- Vuelta atrás de 20261117150000_atiende_particulares. Prisma no la corre sola:
--   npx prisma db execute --file prisma/migrations/20261117150000_atiende_particulares/vuelta-atras.sql
-- Se pierde solo la opción de cada centro (vuelven a atender particulares).
ALTER TABLE "centros" DROP COLUMN "atiende_particulares";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261117150000_atiende_particulares';
