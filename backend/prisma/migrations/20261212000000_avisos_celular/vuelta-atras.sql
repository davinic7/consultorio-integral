-- Vuelta atrás de 20261212000000_avisos_celular. Prisma no la corre sola:
--   npx prisma db execute --file prisma/migrations/20261212000000_avisos_celular/vuelta-atras.sql
-- Se pierden las suscripciones de los celulares (cada persona tendría que volver a
-- activar los avisos) y las preferencias de avisos. Los avisos de la campana quedan.
DROP TABLE IF EXISTS "avisos_push_enviados";
DROP TABLE IF EXISTS "preferencias_avisos";
DROP TABLE IF EXISTS "suscripciones_push";
DROP INDEX IF EXISTS "avisos_centro_id_push_revisado_en_idx";
ALTER TABLE "avisos" DROP COLUMN IF EXISTS "push_revisado_en";
