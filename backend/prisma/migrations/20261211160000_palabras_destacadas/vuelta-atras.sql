-- Vuelta atrás de 20261211160000_palabras_destacadas. Prisma no la corre sola:
--   npx prisma db execute --file prisma/migrations/20261211160000_palabras_destacadas/vuelta-atras.sql
-- Se pierde solo la lista de palabras de cada centro.
ALTER TABLE "centros" DROP COLUMN "palabras_destacadas";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261211160000_palabras_destacadas';
