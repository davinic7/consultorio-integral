-- Vuelta atrás de 20261211180000_obras_sociales_carga. Prisma no la corre sola:
--   npx prisma db execute --file prisma/migrations/20261211180000_obras_sociales_carga/vuelta-atras.sql
-- Se pierden las órdenes pedidas sin número, el estado de carga de las sesiones y las
-- reglas nuevas de cada obra social.
ALTER TABLE "ordenes" DROP CONSTRAINT IF EXISTS "ordenes_centro_id_profesional_id_fkey";
UPDATE "prestaciones" SET "orden_id" = NULL WHERE "orden_id" IN (SELECT "id" FROM "ordenes" WHERE "numero" IS NULL);
DELETE FROM "ordenes" WHERE "numero" IS NULL;
ALTER TABLE "ordenes" DROP COLUMN "profesional_id", ALTER COLUMN "numero" SET NOT NULL;
ALTER TABLE "prestaciones" DROP COLUMN "cargada_en", DROP COLUMN "estado_carga", DROP COLUMN "motivo_rechazo";
DROP TYPE "estado_carga";
ALTER TABLE "financiadores" DROP COLUMN "carga_asistida", DROP COLUMN "corte_autorizacion",
  DROP COLUMN "dias_gracia_carga", DROP COLUMN "edad_sin_token", DROP COLUMN "instrucciones_carga",
  DROP COLUMN "max_sesiones_mes", DROP COLUMN "sesiones_por_orden", DROP COLUMN "sesiones_semana_ideal";
